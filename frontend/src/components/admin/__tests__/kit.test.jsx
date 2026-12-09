// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. The dashboard's parts: an address names the division, season, page and sub-page; the
// panel asks before throwing away changes; the confirm dialog takes focus on the safe choice and Escape answers no.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { Collapsible, ConfirmProvider, EditPanel, Row, ShortList, TaskRow, useConfirm } from '../kit';
import { landingSeason, parseDashboardPath } from '../kit/scope';

// No Supabase client in these tests (CI has no Supabase environment values).
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, from: () => ({ select: () => ({ eq: () => ({ data: [], error: null }) }) }) } }));

afterEach(cleanup);

describe('dashboard addresses', () => {
  it('reads season work and club work', () => {
    expect(parseDashboardPath('/dictator')).toEqual({ club: false, division: null, season: null, page: null, sub: null });
    expect(parseDashboardPath('/dictator/harbor-league/2026/registration/review')).toEqual({ club: false, division: 'harbor-league', season: '2026', page: 'registration', sub: 'review' });
    expect(parseDashboardPath('/dictator/club/audit')).toEqual({ club: true, page: 'audit', sub: null });
  });
  it('opens a division on its current season, else its first', () => {
    expect(landingSeason([{ slug: 'a' }, { slug: 'b', is_current: true }]).slug).toBe('b');
    expect(landingSeason([{ slug: 'a' }]).slug).toBe('a');
    expect(landingSeason([])).toBeNull();
  });
});

function Harness({ onClosed }) {
  const [open, setOpen] = useState(true);
  const [text, setText] = useState('');
  return (
    <EditPanel open={open} title="Edit thing" dirty={Boolean(text)} onClose={() => { setOpen(false); onClosed(); }}>
      <label>Name<input value={text} onChange={(e) => setText(e.target.value)} /></label>
    </EditPanel>
  );
}

describe('the edit panel', () => {
  it('closes at once without changes, and asks before discarding changes', async () => {
    const closed = vi.fn();
    render(<ConfirmProvider><Harness onClosed={closed} /></ConfirmProvider>);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    expect(document.activeElement.textContent).toBe('Cancel'); // focus rests on the safe choice
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(closed).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(closed).toHaveBeenCalled());
    expect(ask.isConnected).toBe(false);
  });
});

describe('the edit panel on a phone', () => {
  it('says what happened beside its actions, and keeps the page behind out of reach', () => {
    render(<><main><button type="button">Behind</button></main>
      <ConfirmProvider><EditPanel open title="Edit thing" onClose={() => {}} notice="Saved." footer={<button type="button">Save</button>}><p>body</p></EditPanel></ConfirmProvider></>);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.closest('.sticky').contains(screen.getByRole('status'))).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Saved.');
    expect(screen.getByText('Behind', { selector: 'button' }).closest('body > div').inert).toBe(true);
  });

  it('can be dragged down by its title to close', () => {
    window.matchMedia = (query) => ({ matches: query.includes('max-width'), addEventListener() {}, removeEventListener() {} });
    const closed = vi.fn();
    render(<ConfirmProvider><EditPanel open title="Edit thing" onClose={closed}><p>body</p></EditPanel></ConfirmProvider>);
    const title = screen.getByRole('heading', { name: 'Edit thing' });
    fireEvent.pointerDown(title, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(title, { clientY: 140, pointerId: 1 });
    fireEvent.pointerUp(title, { clientY: 140, pointerId: 1, timeStamp: 10 });
    expect(closed).toHaveBeenCalled();
    delete window.matchMedia;
  });
});

describe('confirm', () => {
  function Ask({ onAnswer }) {
    const confirm = useConfirm();
    return <button type="button" onClick={async () => onAnswer(await confirm({ title: 'Publish?', body: 'Applicants see it.', confirmLabel: 'Publish' }))}>Go</button>;
  }
  it('answers yes and no', async () => {
    const answer = vi.fn();
    render(<ConfirmProvider><Ask onAnswer={answer} /></ConfirmProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect((await screen.findByRole('alertdialog', { name: 'Publish?' })).textContent).toContain('Applicants see it.');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(answer).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(answer).toHaveBeenLastCalledWith(false));
  });

  it('puts the answer above Cancel on a phone, each the full width, with focus on Cancel', async () => {
    render(<ConfirmProvider><Ask onAnswer={() => {}} /></ConfirmProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancel);
    expect(cancel.parentElement.className).toContain('flex-col-reverse');
    expect(cancel.className).toContain('w-full');
  });
});

describe('short lists', () => {
  const names = Array.from({ length: 25 }, (_, i) => `Player ${String(i + 1).padStart(2, '0')}`);
  const renderList = (items) => render(<ShortList label="Players" items={items} limit={8} searchFrom={20} searchLabel="Find a player"
    matches={(name, text) => name.toLowerCase().includes(text)} render={(name) => <Row key={name} title={name} />} empty="No players yet." />);

  it('shows the first rows, then all of them on request', () => {
    renderList(names.slice(0, 12));
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
  });

  it('offers a search on a long list, and says when nothing matches or the list is empty', () => {
    renderList(names);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a player' }), { target: { value: 'player 2' } });
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Player 20', 'Player 21', 'Player 22', 'Player 23', 'Player 24', 'Player 25']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nobody' } });
    expect(screen.getByText('Nothing matches.')).toBeTruthy();
    cleanup();
    renderList([]);
    expect(screen.getByText('No players yet.')).toBeTruthy();
  });
});

describe('collapsible parts and tasks', () => {
  it('starts closed with its count, and opens', () => {
    render(<Collapsible title="Archived" count={3}><button type="button">Old item</button></Collapsible>);
    const toggle = screen.getByRole('button', { name: 'Archived (3)' });
    const content = document.getElementById(toggle.getAttribute('aria-controls'));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(content.inert || content.hasAttribute('inert')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Old item' })).toBeNull();
    fireEvent.click(toggle);
    const item = screen.getByRole('button', { name: 'Old item' });
    fireEvent.click(toggle);
    expect(content.hasAttribute('inert')).toBe(true);
    expect(content.contains(item)).toBe(true);
  });

  it('names a task with its count and leads to its place', () => {
    render(<MemoryRouter><ul><TaskRow count={3} label="applicants to review" to="/dictator/x/y/registration#review" /></ul></MemoryRouter>);
    expect(screen.getByRole('link', { name: '3 applicants to review' }).getAttribute('href')).toBe('/dictator/x/y/registration#review');
  });
});
