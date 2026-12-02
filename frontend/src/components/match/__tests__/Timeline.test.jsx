// @vitest-environment jsdom
// The match timeline: home on the left, away on the right, and a named player opens in place into their card.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Timeline } from '../Timeline';
import { winnerOf } from '../../../pages/Standings';

vi.mock('../../../lib/supabase', () => ({ supabase: {} }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('lists the events and opens a player in place', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: { first_name: 'Ada', attributes: {} } }) })));
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }} events={[
    { id: '1', team_id: 'h', kind: 'goal', player_id: 'p', playerName: 'Ada Lane', playerNumber: 9, assistName: 'Bo', minute: 4, runningHome: 1, runningAway: 0 },
    { id: '2', team_id: 'a', kind: 'red', isCard: true, playerName: 'Unknown scorer', playerNumber: '-', minute: 9, runningHome: 1, runningAway: 0 },
  ]} />);
  const [goal, card] = screen.getAllByRole('listitem');
  expect(goal.textContent).toContain('Goal · Reds');
  expect(goal.textContent).toContain('1 - 0');
  expect(card.textContent).toContain('Red card');
  expect(within(card).queryByRole('button')).toBeNull();
  fireEvent.click(within(goal).getByRole('button'));
  expect(await screen.findByRole('figure', { name: 'FUT card: Ada', hidden: true })).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith('/api/players/p?season_id=s');
  fireEvent.click(screen.getByRole('button', { name: 'Close Ada Lane' }));
  expect(screen.queryByRole('figure', { hidden: true })).toBeNull();
});

it('names the winner of a tie from its score and penalties', () => {
  expect([winnerOf(2, 1), winnerOf('1 (3)', '1 (4)'), winnerOf(1, 1), winnerOf('', ''), winnerOf('3rd', '')]).toEqual([0, 1, null, null, null]);
});
