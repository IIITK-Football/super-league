// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ManageRules from '../ManageRules';
import { ConfirmProvider } from '../kit';
import { pick } from '../../ui/__tests__/pick';

const api = vi.hoisted(() => ({ state: null, calls: [] }));
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path, options = {}) => {
    api.calls.push([options.method || 'GET', path, options.body ? JSON.parse(options.body) : undefined]);
    const { state } = api;
    if (state.fail) throw new Error(state.fail);
    if (options.method === 'PUT') { state.draft = { blocks: JSON.parse(options.body).blocks }; return { data: null }; }
    if (options.method === 'POST') {
      const version = state.versions.length + 1;
      state.versions.unshift({ id: `v${version}`, version, published_at: '2026-11-27T10:00:00Z', blocks: state.draft.blocks.filter((b) => !b.hidden) });
      return { data: { version } };
    }
    const found = path.match(/versions\/(\d+)$/);
    if (found) return { data: state.versions.find((v) => v.version === Number(found[1])) };
    return { data: { draft: state.draft, versions: state.versions } };
  },
}));

const notice = (id, body) => ({ id, type: 'notice', hidden: false, tone: 'info', body });
const season = { id: 's1', name: 'Winter' };

beforeEach(() => {
  api.calls = [];
  api.state = { draft: null, versions: [] };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const edit = (name) => fireEvent.click(screen.getByRole('button', { name }));
const done = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));

it('adds, reorders and hides blocks, previews without publishing, then saves and publishes', async () => {
  api.state.draft = { blocks: [notice('a', 'Alpha'), notice('b', 'Beta')] };
  render(<ConfirmProvider><ManageRules season={season} /></ConfirmProvider>);
  expect(await screen.findByText(/Draft saved, not published/)).toBeTruthy();

  edit('Edit block 2, Notice');
  fireEvent.click(screen.getByRole('button', { name: 'Move block 2 up' }));
  fireEvent.click(screen.getByRole('button', { name: 'Hide block 1' })); // the moved block is first now
  done();
  edit('Add a block');
  pick('Block type', 'Numbered steps');
  fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
  fireEvent.change(screen.getByLabelText('Steps (one per line)'), { target: { value: 'Arrive\n\nWarm up' } });
  done();
  expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Publish' }).getAttribute('aria-disabled')).toBe('true'); // publish waits for a saved draft
  expect(api.calls.filter(([method]) => method !== 'GET')).toEqual([]);

  edit('Preview');
  const preview = await screen.findByRole('dialog', { name: /Preview — not published/ });
  expect(within(preview).getByText('Warm up')).toBeTruthy();
  expect(api.calls.every(([method]) => method === 'GET')).toBe(true);
  fireEvent.keyDown(document, { key: 'Escape' });

  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText(/Draft saved\. Visitors/);
  const [, , body] = api.calls.find(([method]) => method === 'PUT');
  expect(body.blocks.map((b) => b.type)).toEqual(['notice', 'notice', 'steps']);
  expect(body.blocks.filter((b) => b.hidden)).toHaveLength(1);
  expect(body.blocks[2]).toMatchObject({ items: ['Arrive', 'Warm up'] });
  expect(body.blocks[2]).not.toHaveProperty('title');

  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publish' }));
  expect(await screen.findByText(/Matches version 1/)).toBeTruthy();
  edit('View version 1');
  const version = await screen.findByRole('dialog', { name: 'Version 1' });
  expect(within(version).queryByText('Hidden for now')).toBeNull();
});

it('names the unfinished block instead of saving it', async () => {
  render(<ConfirmProvider><ManageRules season={season} /></ConfirmProvider>);
  expect(await screen.findByText(/No rules yet/)).toBeTruthy();
  edit('Add a block');
  pick('Block type', 'Eligibility callout');
  fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
  done();
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Block 1 (Eligibility callout) needs a title.');
  expect(api.calls.some(([method]) => method === 'PUT')).toBe(false);
});

it('edits a table cell by cell', async () => {
  render(<ConfirmProvider><ManageRules season={season} /></ConfirmProvider>);
  await screen.findByText(/No rules yet/);
  edit('Add a block');
  pick('Block type', 'Table');
  fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add a column' }));
  fireEvent.change(screen.getByLabelText('Row 1, column 3'), { target: { value: '3 points' } });
  done();
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(api.calls.some(([method]) => method === 'PUT')).toBe(true));
  const [, , body] = api.calls.find(([method]) => method === 'PUT');
  expect(body.blocks[0].rows).toEqual([['', '', '3 points']]);
});

it('deletes a block only after asking', async () => {
  api.state.draft = { blocks: [notice('a', 'Alpha')] };
  render(<ConfirmProvider><ManageRules season={season} /></ConfirmProvider>);
  await screen.findByText(/Draft saved/);
  edit('Edit block 1, Notice');
  fireEvent.click(screen.getByRole('button', { name: 'Delete block 1' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Edit block 1, Notice' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Delete block 1' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText(/No blocks yet/)).toBeTruthy();
});

it('shows a load failure with a retry', async () => {
  api.state.fail = 'Only a dictator can manage rules.';
  render(<ConfirmProvider><ManageRules season={season} /></ConfirmProvider>);
  expect(await screen.findByText('Only a dictator can manage rules.')).toBeTruthy();
  api.state.fail = null;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/No rules yet/)).toBeTruthy();
});
