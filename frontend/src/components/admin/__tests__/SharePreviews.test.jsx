// @vitest-environment jsdom
// The dictator's link previews: each page Automated or Custom; the automated preview comes from the resolver, a custom
// one shows the draft with character counts, saving sends the page scope, switching back keeps the text, and a failed
// save or upload says why.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SharePreviews } from '../SharePreviews';
import { ConfirmProvider } from '../kit';
import { ToastProvider } from '../../ui/Toast';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
const base = '/admin/seasons/s1/share';
const data = (content = []) => ({ division: 'harbor', season: '2026', content, sections: [{ key: 'standings', label: 'Standings' }, { key: 'registration', label: 'Registration' }] });
const META = { title: 'Standings · Harbor 2026', description: 'The table', image: { url: '/share/cover.jpg', alt: 'Crest' }, url: '/harbor/2026/standings' };
let onSaved;
const show = (content) => render(<ToastProvider><ConfirmProvider>
  <SharePreviews data={data(content)} season={{ id: 's1', name: '2026' }} divisionName="Harbor League" base={base} onSaved={onSaved} />
</ConfirmProvider></ToastProvider>);
beforeEach(() => {
  onSaved = vi.fn().mockResolvedValue();
  fetchApi.mockReset();
  fetchApi.mockImplementation(async (endpoint) => (endpoint.startsWith('/share/meta') ? { data: META } : { data: {} }));
});
afterEach(cleanup);

it('lists every page with its mode and shows the automated preview from the resolver', async () => {
  show([{ kind: 'page', scope: 'home', custom: true, title: 'Matchday' }]);
  expect(screen.getByRole('button', { name: /Home page/ }).textContent).toContain('Custom');
  for (const name of ['Harbor League', 'Season page', 'Standings', 'Registration', 'News articles']) expect(screen.getByRole('button', { name: new RegExp(name) })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Standings/ }));
  const panel = within(await screen.findByRole('dialog'));
  expect(await panel.findByText('Standings · Harbor 2026')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith(`/share/meta?${new URLSearchParams({ scope: 'section', params: JSON.stringify({ division: 'harbor', season: '2026', section: 'standings' }) })}`);
  expect(panel.getByRole('button', { name: 'Check link' })).toBeTruthy();
});

it('copies the registration page as a short link', async () => {
  const writeText = vi.fn().mockResolvedValue();
  vi.stubGlobal('ClipboardItem', undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  fetchApi.mockImplementation(async (endpoint) => endpoint === '/share/link' ? { data: { url: '/s/Ab3dE5f' } } : { data: META });
  try {
    show();
    fireEvent.click(screen.getByRole('button', { name: /Registration/ }));
    const panel = within(await screen.findByRole('dialog'));
    fireEvent.click(panel.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/Ab3dE5f`));
    expect(fetchApi).toHaveBeenCalledWith('/share/link', {
      method: 'POST',
      body: JSON.stringify({ scope: 'registration', params: { division: 'harbor', season: '2026' }, version: '' }),
    });
  } finally {
    delete navigator.clipboard;
    vi.unstubAllGlobals();
  }
});

it('sets a page to Custom with counts and a live preview, and saves the page scope', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: /Standings/ }));
  const panel = within(await screen.findByRole('dialog'));
  fireEvent.click(panel.getByRole('radio', { name: 'Custom' }));
  fireEvent.change(panel.getByRole('textbox', { name: /Title/ }), { target: { value: 'Who is top?' } });
  fireEvent.change(panel.getByRole('textbox', { name: /Description/ }), { target: { value: 'x'.repeat(160) } });
  expect(panel.getByText('11/60')).toBeTruthy();
  expect(panel.getByText(/160\/150 · WhatsApp cuts the rest/)).toBeTruthy();
  expect(within(panel.getByRole('figure', { name: 'Link preview' })).getByText('Who is top?')).toBeTruthy();
  fireEvent.click(panel.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(fetchApi).toHaveBeenCalledWith(base, { method: 'PUT', body: JSON.stringify({ kind: 'page', scope: 'standings',
    fields: { custom: true, title: 'Who is top?', description: 'x'.repeat(160), image_url: '' } }) }));
  expect(onSaved).toHaveBeenCalled();
});

it('switches back to Automated without losing the text, and says why a save or upload failed', async () => {
  show([{ kind: 'page', scope: 'standings', custom: true, title: 'The table', description: 'Top?' }]);
  fireEvent.click(screen.getByRole('button', { name: /Standings/ }));
  const panel = within(await screen.findByRole('dialog'));
  fetchApi.mockImplementation(async (endpoint, options) => {
    if (endpoint.startsWith('/share/meta')) return { data: META };
    if (endpoint.endsWith('/image')) throw new Error('A cover must be exactly 1200×630 pixels; this one is 800×600.');
    if (options?.method === 'PUT') throw new Error('Only a dictator can change share settings.');
    return { data: {} };
  });
  const file = new File(['x'], 'cover.png', { type: 'image/png' });
  fireEvent.change(panel.getByLabelText('Choose a cover'), { target: { files: [file] } });
  expect(await panel.findByText(/exactly 1200×630 pixels; this one is 800×600/)).toBeTruthy();
  fireEvent.click(panel.getByRole('radio', { name: 'Automated' }));
  fireEvent.click(panel.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(fetchApi).toHaveBeenCalledWith(base, { method: 'PUT', body: JSON.stringify({ kind: 'page', scope: 'standings', fields: { custom: false } }) }));
  expect(await panel.findByText('Only a dictator can change share settings.')).toBeTruthy();
});
