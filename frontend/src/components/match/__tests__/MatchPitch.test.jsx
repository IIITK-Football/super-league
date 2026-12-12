// @vitest-environment jsdom
// Group: frontend-components. The match on the pitch (SL-124): both XIs as FUT chips with goals, cards and substitutions
// pinned on the right players, each side's rating, a chip opening its player, and the head-to-head record.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchPitch } from '../MatchPitch';
import { badgesByPlayer } from '../badges';
import { record } from '../headToHeadData';

vi.mock('../../../lib/supabase', () => ({ supabase: {} }));
afterEach(cleanup);

const formation = { key: '1-2-1', lines: [2, 1] };
const slot = (n, id, name, rating, extra = {}) => ({ slot: n, player_id: id, name, overall_rating: rating, position: 'Striker', jersey_number: n, image_url: null, ...extra });
const sides = {
  home: { team: { name: 'Reds', short: 'RED' }, formation, slots: [slot(1, 'h1', 'Ann Keeper', 70), slot(2, 'h2', 'Bea Back', 80), slot(3, 'h3', 'Cy Back', null), slot(4, 'h4', 'Di Striker', 90)] },
  away: { team: { name: 'Blues', short: 'BLU' }, formation, slots: [slot(1, 'a1', 'Ed Keeper', 60), slot(4, 'a4', 'Flo Forward', 62)] },
};

describe('the match on the pitch', () => {
  it('shows both XIs with the badges pinned on the players who scored, were booked or came off', () => {
    const badges = badgesByPlayer([
      { kind: 'goal', player_id: 'h4', minute: 12 }, { kind: 'goal', player_id: 'h4', minute: 40 },
      { kind: 'yellow', player_id: 'a4', minute: 30 }, { kind: 'sub', player_id: 'h2', assist_player_id: 'x', minute: 60 },
    ]);
    render(<MatchPitch sides={sides} badges={badges} onOpen={() => {}} />);
    const home = screen.getByRole('group', { name: 'Reds, 1-2-1' });
    const away = screen.getByRole('group', { name: 'Blues, 1-2-1' });
    expect(within(home).getByRole('button', { name: /^4, Di Striker, rated 90, scored 12′ and 40′/ })).toBeTruthy();
    expect(within(home).getByRole('button', { name: /^2, Bea Back, rated 80, came off 60′/ })).toBeTruthy();
    expect(within(away).getByRole('button', { name: /Flo Forward, rated 62, yellow card 30′/ })).toBeTruthy();
    // Each side's rating is its XI's average among rated players.
    expect(screen.getByLabelText('Reds rating 80')).toBeTruthy();
    expect(screen.getByLabelText('Blues rating 61')).toBeTruthy();
  });

  it('opens a player from their chip', () => {
    const onOpen = vi.fn();
    render(<MatchPitch sides={sides} badges={new Map()} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /Ann Keeper/ }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'h1', name: 'Ann Keeper', overall_rating: 70 }));
  });
});

it('pins a missed penalty and an own goal, and draws an unrated player as a plain card', () => {
  const badges = badgesByPlayer([{ kind: 'penalty_miss', player_id: 'h3', minute: 70 }, { kind: 'own_goal', player_id: 'a1', minute: 5 }]);
  render(<MatchPitch sides={sides} badges={badges} onOpen={() => {}} />);
  expect(screen.getByRole('button', { name: /^3, Cy Back, missed a penalty 70′\. Open the card$/ }).textContent).toContain('–');
  expect(screen.getByRole('button', { name: /^1, Ed Keeper, rated 60, own goal 5′/ })).toBeTruthy();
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
