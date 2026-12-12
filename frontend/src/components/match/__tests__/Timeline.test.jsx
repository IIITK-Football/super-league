// @vitest-environment jsdom
// Group: frontend-components. The Timeline tab (owner's pick, 2026-12-12): the match bar, one chapter per half headed
// with the score it ended on, each moment on its side of the minute line with every name linking to its player and
// the players in it as full-size FUT cards carrying the pitch's badges, the newest first while live, and the shoot-out
// kick by kick.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Timeline } from '../Timeline';

vi.mock('../../../lib/supabase', () => ({ supabase: {} }));
afterEach(cleanup);

const home = { id: 'h', name: 'Reds United', short: 'RED' };
const away = { id: 'a', name: 'Blues City', short: 'BLU' };
const scope = { division: 'harbor', season: 'now' };
const ev = (id, team, kind, minute, extra = {}) => ({ id, team_id: team, kind, minute, ...extra });
const events = [
  ev('e1', 'h', 'goal', 9, { player_id: 'p1', playerName: 'Ada Lane', assist_player_id: 'p2', assistName: 'Bo Vale', runningHome: 1, runningAway: 0 }),
  ev('e2', 'a', 'yellow', 21, { player_id: 'p5', playerName: 'Ivo Grey', runningHome: 1, runningAway: 0 }),
  ev('e3', null, 'half_time', 45, { runningHome: 1, runningAway: 0 }),
  ev('e4', 'a', 'goal', 67, { player_id: 'p6', playerName: 'Kit Moss', detail: 'penalty', runningHome: 1, runningAway: 1 }),
  ev('e5', 'h', 'sub', 70, { player_id: 'p2', playerName: 'Bo Vale', assist_player_id: 'p3', assistName: 'Cy Rowe', runningHome: 1, runningAway: 1 }),
  ev('e6', 'a', 'red', 80, { player_id: 'p5', playerName: 'Ivo Grey', runningHome: 1, runningAway: 1 }),
  ev('e7', 'h', 'penalty_miss', 85, { player_id: 'p1', playerName: 'Ada Lane', runningHome: 1, runningAway: 1 }),
];
const cards = { p1: { id: 'p1', overall_rating: 88 }, p2: { id: 'p2', overall_rating: 71 } };
const done = { status: 'completed', half_minutes: 45 };
const show = (props) => render(<MemoryRouter><Timeline events={events} home={home} away={away} match={done} scope={scope} cards={cards} {...props} /></MemoryRouter>);

describe('the timeline', () => {
  it('reads in halves, each headed with the score it ended on', () => {
    show();
    const first = screen.getByRole('region', { name: 'First half' });
    const second = screen.getByRole('region', { name: 'Second half' });
    expect(within(first).getByRole('heading').textContent).toBe('First half1 - 0');
    expect(within(second).getByRole('heading').textContent).toBe('Second half1 - 1');
    expect(within(first).getAllByRole('listitem')).toHaveLength(2);
    expect(within(second).getAllByRole('listitem')).toHaveLength(4);
  });

  it('names every player as a link to their card in the club squad', () => {
    show();
    const goal = screen.getAllByTestId('timeline-goal')[0];
    expect(within(goal).getByRole('link', { name: 'Ada Lane' }).getAttribute('href')).toBe('/harbor/now/teams/h/p1');
    expect(within(goal).getByRole('link', { name: 'Bo Vale' }).getAttribute('href')).toBe('/harbor/now/teams/h/p2');
    expect(goal.textContent).toContain('Opener');
    const sub = screen.getAllByTestId('timeline-event').find((li) => li.textContent.includes('Substitution'));
    expect(within(sub).getByText('On:', { exact: false })).toBeTruthy();
    expect(within(sub).getByRole('link', { name: 'Cy Rowe' })).toBeTruthy();
    expect(within(sub).getByRole('link', { name: 'Bo Vale' })).toBeTruthy();
    expect(screen.getAllByTestId('timeline-card')).toHaveLength(2);
    expect(screen.getByText('Goal · pen')).toBeTruthy();
    expect(screen.getByText('Missed penalty')).toBeTruthy();
  });

  it('shows the players in each moment as full-size cards with the badge for what they did, each linking to them', () => {
    show();
    const goal = screen.getAllByTestId('timeline-goal')[0];
    const [scorer, assist] = within(goal).getAllByTestId('card-chip');
    expect(scorer.getAttribute('aria-label')).toBe('Ada Lane, rated 88, scored 9′');
    expect(scorer.getAttribute('href')).toBe('/harbor/now/teams/h/p1');
    expect(assist.getAttribute('aria-label')).toBe('Bo Vale, rated 71');
    const sub = screen.getAllByTestId('timeline-event').find((li) => li.textContent.includes('Substitution'));
    expect(within(sub).getAllByTestId('card-chip').map((c) => c.getAttribute('aria-label'))).toEqual(['Cy Rowe, came on 70′', 'Bo Vale, rated 71, came off 70′']);
    const red = screen.getAllByTestId('timeline-card')[1];
    expect(within(red).getByTestId('card-chip').getAttribute('aria-label')).toBe('Ivo Grey, red card 80′');
    expect(screen.getAllByTestId('card-chip')).toHaveLength(8);
  });

  it.each(['paired', 'stacked'])('shows each participant once with an assist badge in the %s preview', (previewLayout) => {
    show({ previewLayout });
    const goal = screen.getAllByTestId('timeline-goal')[0];
    const links = within(goal).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Ada Lane, rated 88, scored 9′',
      'Bo Vale, rated 71, assist',
    ]);
    expect(within(goal).getAllByText('Bo Vale')).toHaveLength(1);
  });

  it('marks every moment on the match bar, and a mark lights its moment', () => {
    show();
    const bar = screen.getByRole('group', { name: 'The match at a glance' });
    expect(within(bar).getAllByRole('button')).toHaveLength(6);
    fireEvent.click(within(bar).getByRole('button', { name: '80′, Red card, Ivo Grey' }));
    expect(screen.getAllByTestId('timeline-card')[1].className).toContain('bg-accent/10');
  });

  it('puts the current half and its newest moment first while live', () => {
    show({ match: { status: 'live', period: 'second_half', half_minutes: 45, period_started_at: new Date().toISOString(), period_elapsed_seconds: 0 } });
    const sections = screen.getAllByRole('region');
    expect(sections[0].getAttribute('aria-label')).toBe('Second half');
    expect(within(sections[0]).getByRole('heading').textContent).toMatch(/^Live · /);
    expect(within(sections[0]).getAllByRole('listitem')[0].textContent).toContain('85′');
  });

  it('wraps a long name at word ends without hyphens', () => {
    show({ events: [ev('x', 'h', 'yellow', 3, { player_id: 'p9', playerName: 'Bartholomew Featherstonehaugh' })] });
    const name = screen.getByRole('link', { name: 'Bartholomew Featherstonehaugh' }).parentElement;
    expect(name.className).toContain('[overflow-wrap:anywhere]');
    expect(name.className).not.toContain('hyphens');
  });

  it('lays out a shoot-out kick by kick, with the count and each taker linked', () => {
    const kicks = [
      { id: 'k1', team_id: 'h', player_id: 'p1', playerName: 'Ada Lane', kick_order: 1, kick_scored: true },
      { id: 'k2', team_id: 'a', player_id: 'p6', playerName: 'Kit Moss', kick_order: 1, kick_scored: false },
      { id: 'k3', team_id: 'h', player_id: 'p3', playerName: 'Cy Rowe', kick_order: 2, kick_scored: true },
    ];
    show({ kicks });
    const shootout = screen.getByTestId('timeline-shootout');
    expect(within(shootout).getByRole('heading').textContent).toBe('Shoot-out2 - 0');
    expect(within(shootout).getAllByRole('listitem')).toHaveLength(2);
    expect(within(shootout).getByRole('link', { name: 'Kit Moss' }).getAttribute('href')).toBe('/harbor/now/teams/a/p6');
    expect(within(shootout).getByText(', missed')).toBeTruthy();
  });

  it('writes names as plain text when the season is unknown, never a made-up address', () => {
    show({ scope: {} });
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getAllByText('Ada Lane').length).toBeGreaterThan(0);
  });
});
