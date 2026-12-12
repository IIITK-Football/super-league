// @vitest-environment jsdom
// Group: frontend-components. The match on the pitch (SL-124): both XIs as FUT chips with goals, cards and substitutions
// pinned on the right players, each side's rating, a chip linking to its player, and the head-to-head record.
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Substitutions } from '../Substitutions';
import { MatchPitch } from '../MatchPitch';
import { badgesByPlayer } from '../badges';
import { record } from '../headToHeadData';

vi.mock('../../../lib/supabase', () => ({ supabase: {} }));
afterEach(cleanup);

const formation = { key: '1-2-1', lines: [2, 1] };
const slot = (n, id, name, rating, extra = {}) => ({ slot: n, player_id: id, name, overall_rating: rating, position: 'Striker', jersey_number: n, image_url: null, ...extra });
const sides = {
  home: { team: { id: 'r', name: 'Reds', short: 'RED' }, formation, slots: [slot(1, 'h1', 'Ann Keeper', 70), slot(2, 'h2', 'Bea Back', 80), slot(3, 'h3', 'Cy Back', null), slot(4, 'h4', 'Di Striker', 90)] },
  away: { team: { id: 'b', name: 'Blues', short: 'BLU' }, formation, slots: [slot(1, 'a1', 'Ed Keeper', 60), slot(4, 'a4', 'Flo Forward', 62)] },
};
const href = (team, player) => `/harbor/now/teams/${team}/${player}`;
const pitch = (badges) => render(<MemoryRouter><MatchPitch sides={sides} badges={badges} href={href} /></MemoryRouter>);

describe('the match on the pitch', () => {
  it('shows both XIs with the badges pinned on the players who scored, were booked or came off', () => {
    const badges = badgesByPlayer([
      { kind: 'goal', player_id: 'h4', minute: 12 }, { kind: 'goal', player_id: 'h4', minute: 40 },
      { kind: 'yellow', player_id: 'a4', minute: 30 }, { kind: 'sub', player_id: 'h2', assist_player_id: 'x', minute: 60 },
    ]);
    pitch(badges);
    const home = screen.getByRole('group', { name: 'Reds, 1-2-1' });
    const away = screen.getByRole('group', { name: 'Blues, 1-2-1' });
    expect(within(home).getByRole('link', { name: /^4, Di Striker, rated 90, scored 12′ and 40′/ })).toBeTruthy();
    expect(within(home).getByRole('link', { name: /^2, Bea Back, rated 80, came off 60′/ })).toBeTruthy();
    expect(within(away).getByRole('link', { name: /Flo Forward, rated 62, yellow card 30′/ })).toBeTruthy();
    // Each side's rating is its XI's average among rated players.
    expect(screen.getByLabelText('Reds rating 80')).toBeTruthy();
    expect(screen.getByLabelText('Blues rating 61')).toBeTruthy();
  });

  it('links each chip to that player in their club squad', () => {
    pitch(new Map());
    expect(screen.getByRole('link', { name: /Ann Keeper/ }).getAttribute('href')).toBe('/harbor/now/teams/r/h1');
    expect(screen.getByRole('link', { name: /Flo Forward/ }).getAttribute('href')).toBe('/harbor/now/teams/b/a4');
  });
});

it('pins a missed penalty and an own goal, and shows an empty rating on the shared FUT card', () => {
  const badges = badgesByPlayer([{ kind: 'penalty_miss', player_id: 'h3', minute: 70 }, { kind: 'own_goal', player_id: 'a1', minute: 5 }]);
  pitch(badges);
  expect(screen.getByRole('link', { name: /^3, Cy Back, missed a penalty 70′$/ }).textContent).toContain('—');
  expect(screen.getByRole('link', { name: /^1, Ed Keeper, rated 60, own goal 5′/ })).toBeTruthy();
});

it('lists each side\'s players who came on as full-size cards with the minute, and who they came on for, linked', () => {
  const events = [
    { id: 's1', kind: 'sub', team_id: 'r', minute: 60, player_id: 'h2', playerName: 'Bea Back', assist_player_id: 'h9', assistName: 'Gus New' },
    { id: 'g1', kind: 'goal', team_id: 'r', minute: 12, player_id: 'h4', playerName: 'Di Striker' },
  ];
  render(<MemoryRouter><Substitutions events={events} home={sides.home.team} away={sides.away.team} scope={{ division: 'harbor', season: 'now' }} cards={{ h9: { overall_rating: 77 } }} /></MemoryRouter>);
  const list = screen.getByRole('region', { name: 'Substitutions' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  expect(within(list).getByText('Reds')).toBeTruthy();
  expect(within(list).queryByText('Blues')).toBeNull();
  const item = within(list).getByRole('listitem');
  const card = within(item).getByTestId('card-chip');
  expect(card.getAttribute('aria-label')).toBe('Gus New, rated 77, came on 60′');
  expect(card.getAttribute('href')).toBe('/harbor/now/teams/r/h9');
  expect(within(card).getByTestId('card-rating').textContent).toBe('77');
  expect(within(card).getByText('PAC')).toBeTruthy();
  expect(item.textContent).toContain('for Bea Back');
  expect(within(item).getByRole('link', { name: 'Bea Back' }).getAttribute('href')).toBe('/harbor/now/teams/r/h2');
});

it('shows no substitutions block when nobody was changed', () => {
  const { container } = render(<MemoryRouter><Substitutions events={[]} home={sides.home.team} away={sides.away.team} scope={{}} cards={{}} /></MemoryRouter>);
  expect(container.textContent).toBe('');
});

describe('head to head record', () => {
  it('counts wins, draws and shoot-outs from the home side of this match', () => {
    const r = record([
      { home_team_id: 'r', away_team_id: 'b', home_score: 2, away_score: 1 },
      { home_team_id: 'b', away_team_id: 'r', home_score: 3, away_score: 0 },
      { home_team_id: 'b', away_team_id: 'r', home_score: 1, away_score: 1, home_penalties: 3, away_penalties: 4 },
      { home_team_id: 'r', away_team_id: 'b', home_score: 0, away_score: 0 },
    ], 'r');
    expect(r).toEqual({ wins: 2, losses: 1, draws: 1 });
  });
});
