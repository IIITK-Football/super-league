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

it('reads in chapters from kick-off to full time and the shoot-out, with each goal\u2019s meaning', () => {
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }}
    match={{ status: 'completed', home_score: 1, away_score: 1, home_penalties: 4, away_penalties: 3 }} events={[
      { id: '1', team_id: 'h', kind: 'goal', playerName: 'Ada Lane', playerNumber: 9, minute: 4, runningHome: 1, runningAway: 0 },
      { id: '2', team_id: 'a', kind: 'goal', playerName: 'Bo Dee', playerNumber: 7, minute: 50, added_minute: 1, runningHome: 1, runningAway: 1 },
    ]} />);
  const list = screen.getByRole('list', { name: 'Match events' });
  const text = list.textContent;
  expect(text.indexOf('Kick-off')).toBeLessThan(text.indexOf('Ada Lane'));
  expect(text.indexOf('Bo Dee')).toBeLessThan(text.indexOf('Full time · 1 - 1'));
  expect(text).toContain('Penalties · 4 - 3');
  expect(text).toContain('50+1\u2032');
  const [first, second] = screen.getAllByRole('listitem');
  expect(first.textContent).toContain('Opener');
  expect(second.textContent).toContain('Equaliser');
});

it('puts the newest event first while live, under the live minute', () => {
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }}
    match={{ status: 'live', minute: "63'", home_score: 2, away_score: 0 }} events={[
      { id: '1', team_id: 'h', kind: 'goal', playerName: 'Ada Lane', playerNumber: 9, minute: 4, runningHome: 1, runningAway: 0 },
      { id: '2', team_id: 'h', kind: 'goal', playerName: 'Cy Moe', playerNumber: 8, minute: 60, runningHome: 2, runningAway: 0 },
    ]} />);
  const text = screen.getByRole('list', { name: 'Match events' }).textContent;
  expect(text.startsWith('Live 63\u2032')).toBe(true);
  expect(text.indexOf('Cy Moe')).toBeLessThan(text.indexOf('Ada Lane'));
  expect(text.endsWith('Kick-off')).toBe(true);
  expect(text).not.toContain('Full time');
});

it('shows a penalty goal, a substitution, a missed penalty and half time with the score at the break', () => {
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }}
    match={{ status: 'completed', home_score: 1, away_score: 0 }} events={[
      { id: '1', team_id: 'h', kind: 'goal', detail: 'penalty', playerName: 'Ada Lane', playerNumber: 9, minute: 10, runningHome: 1, runningAway: 0 },
      { id: '2', team_id: null, kind: 'half_time', minute: 45, runningHome: 1, runningAway: 0 },
      { id: '3', team_id: 'a', kind: 'sub', player_id: 'p2', playerName: 'Bo Dee', playerNumber: 7, assistName: 'Cy Moe', minute: 60, runningHome: 1, runningAway: 0 },
      { id: '4', team_id: 'a', kind: 'penalty_miss', player_id: 'p3', playerName: 'Di Fox', playerNumber: 4, minute: 70, runningHome: 1, runningAway: 0 },
    ]} />);
  const text = screen.getByRole('list', { name: 'Match events' }).textContent;
  expect(text).toContain('Goal · Penalty');
  expect(text.indexOf('Ada Lane')).toBeLessThan(text.indexOf('Half time · 1 - 0'));
  expect(text.indexOf('Half time · 1 - 0')).toBeLessThan(text.indexOf('Substitution'));
  const [, sub, miss] = screen.getAllByRole('listitem');
  expect(sub.textContent).toMatch(/On: .*Cy Moe.*Off: .*Bo Dee/);
  expect(sub.textContent).not.toMatch(/\d - \d/);
  expect(miss.textContent).toContain('Missed penalty');
  expect(miss.textContent).not.toMatch(/\d - \d/);
});

it('wraps a long name and its label at word ends, breaking only a word too long for the row', () => {
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }} match={{ status: 'live' }} events={[
    { id: '1', team_id: 'a', kind: 'penalty_miss', player_id: 'p3', playerName: 'Averyveryverylongname Away', minute: 70, runningHome: 0, runningAway: 0 },
  ]} />);
  const name = screen.getByText('Averyveryverylongname Away');
  expect(name.className).toMatch(/\[overflow-wrap:break-word\]/);
  expect(name.className).not.toMatch(/hyphens-auto|overflow-wrap:anywhere/);
  expect(screen.getByText('Missed penalty').closest('span[class*="flex"]').className).toMatch(/max-w-full.*\[overflow-wrap:break-word\]/);
});

it('names the winner of a tie from its score and penalties', () => {
  expect([winnerOf(2, 1), winnerOf('1 (3)', '1 (4)'), winnerOf(1, 1), winnerOf('', ''), winnerOf('3rd', '')]).toEqual([0, 1, null, null, null]);
});

it('shows a shoot-out recorded kick by kick: the count from the kicks and a row of scored and missed marks per team', () => {
  const kick = (id, team, name, scored) => ({ id, team_id: team, kind: 'shootout_kick', playerName: name, kick_scored: scored });
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }} events={[]}
    match={{ status: 'completed', home_score: 0, away_score: 0, home_penalties: 2, away_penalties: 1 }}
    kicks={[kick('k1', 'h', 'Ada Lane', true), kick('k2', 'a', 'Bo Dee', false), kick('k3', 'h', 'Cy Fox', true), kick('k4', 'a', 'Di Ray', true)]} />);
  const all = screen.getByRole('list', { name: 'Match events' }).textContent;
  expect(all).toContain('Penalties · 2 - 1');
  const reds = screen.getByRole('list', { name: 'Reds kicks' });
  expect(within(reds).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Kick 1, Ada Lane, scored', 'Kick 2, Cy Fox, scored']);
  const blues = screen.getByRole('list', { name: 'Blues kicks' });
  expect(within(blues).getAllByRole('listitem')[0].textContent).toContain('Kick 1, Bo Dee, missed');
  expect(screen.queryAllByTestId('timeline-goal')).toHaveLength(0); // a kick is never a goal
});

it('counts a shoot-out still level from the kicks, with no stored totals', () => {
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }} events={[]}
    match={{ status: 'completed', home_score: 1, away_score: 1, home_penalties: null, away_penalties: null }}
    kicks={[{ id: 'k1', team_id: 'h', kind: 'shootout_kick', playerName: 'Ada', kick_scored: true }, { id: 'k2', team_id: 'a', kind: 'shootout_kick', playerName: 'Bo', kick_scored: true }]} />);
  expect(screen.getByRole('list', { name: 'Match events' }).textContent).toContain('Penalties · 1 - 1');
});

it('opens a shoot-out taker’s card from their mark, from the one cards read', async () => {
  vi.stubGlobal('fetch', vi.fn());
  const cards = { p1: { id: 'p1', name: 'Ada Lane', overall_rating: 81, attributes: {}, position: 'ST' } };
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }} events={[]} cards={cards}
    match={{ status: 'completed', home_score: 0, away_score: 0, home_penalties: 1, away_penalties: 0 }}
    kicks={[{ id: 'k1', team_id: 'h', player_id: 'p1', kind: 'shootout_kick', playerName: 'Ada Lane', kick_scored: true }]} />);
  fireEvent.click(within(screen.getByRole('list', { name: 'Reds kicks' })).getByRole('button', { name: 'Kick 1, Ada Lane, scored' }));
  expect(await screen.findByRole('figure', { name: 'FUT card: Ada Lane', hidden: true })).toBeTruthy();
  expect(screen.getByText(/Shoot-out · Scored · Reds/)).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close Ada Lane' }));
  expect(screen.queryByRole('figure', { hidden: true })).toBeNull();
});

it('carries each player’s chip on their row, and names the period at the top while live', () => {
  const cards = { p1: { id: 'p1', name: 'Ada Lane', overall_rating: 88, attributes: {} } };
  render(<Timeline seasonId="s" home={{ id: 'h', name: 'Reds' }} away={{ id: 'a', name: 'Blues' }} cards={cards}
    match={{ status: 'live', period: 'second_half', half_minutes: 45, period_started_at: new Date().toISOString(), period_elapsed_seconds: 0, minute: "50'" }} events={[
      { id: '1', team_id: 'h', kind: 'goal', player_id: 'p1', playerName: 'Ada Lane', playerNumber: 9, minute: 4, runningHome: 1, runningAway: 0 },
      { id: '2', team_id: 'a', kind: 'yellow', isCard: true, player_id: 'p2', playerName: 'Bo Dee', minute: 9, runningHome: 1, runningAway: 0 },
      { id: '3', team_id: null, kind: 'half_time', minute: 45, runningHome: 1, runningAway: 0 },
    ]} />);
  const chips = screen.getAllByTestId('card-chip');
  expect(chips).toHaveLength(2);
  expect(chips[0].textContent).toContain('BD'); // no card read for Bo: the initials stand in
  expect(chips[1].textContent).toContain('88');
  expect(screen.getByRole('list', { name: 'Match events' }).textContent).toMatch(/^Live · 2nd half/i);
});
