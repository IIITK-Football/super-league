// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. The dashboard's parts: an address names the division, season, page and sub-page; the
// panel asks before throwing away changes; the confirm dialog takes focus on the safe choice and Escape answers no.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ConfirmProvider, EditPanel, useConfirm } from '../kit';
import { landingSeason, parseDashboardPath } from '../kit/scope';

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
});
