// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Group: frontend-components. The standings page draws whatever the season's stages are: a knockout from its slots (no
// club named before it is known, an unscheduled tie that is not a control, penalties beside the score, the final's
// winner crowned), a league as its table, and a stage switch only when there is more than one stage.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const live = { current: null };
vi.mock('../../hooks/useApi', () => ({ useLiveApi: () => live.current, useApi: () => ({ data: null }) }));
vi.mock('../../components/site/PageHead', () => ({ PageHead: ({ title }) => <h1>{title}</h1> }));
vi.mock('../../components/celebrate/Champion', () => ({ Champion: ({ name }) => <p>Champions {name}</p> }));
vi.mock('../../context/LeagueContext', () => ({
  useLeague: () => ({ setDivision: () => {}, division: 'cup', seasonScope: { ready: true, division: 'cup', season: { id: 's1', slug: '2026', status: 'active' } } }),
  scopeQuery: () => 'division=cup&season=2026',
}));

import { Standings, StageBracket, openingStage } from '../Standings';

const teams = [['A', 'Kites'], ['B', 'Owls'], ['C', 'Rams'], ['D', 'Hawks']].map(([id, name]) => ({ id, name, logo_url: null }));
const side = (teamId, label) => ({ teamId, label, expected: teamId, source: null });
const match = (id, status, hs, as, extra = {}) => ({ id, status, home_score: hs, away_score: as, home_penalties: null, away_penalties: null, ...extra });
const slot = (code, roundOrder, position, roundLabel, home, away, m = null, winnerTo = null) =>
  ({ id: `slot-${code}`, code, roundOrder, position, roundLabel, home, away, match: m, matchId: m?.id ?? null, winnerTo, state: m ? m.status : 'unscheduled' });
const bracket = (sf1Match, sf2Match, finalMatch) => [
  slot('SF1', 1, 1, 'Semi-finals', side('A', 'Seed 1'), side('B', 'Seed 4'), sf1Match, 'F'),
  slot('SF2', 1, 2, 'Semi-finals', side('C', 'Seed 2'), side('D', 'Seed 3'), sf2Match, 'F'),
  slot('F', 2, 1, 'Final', side(finalMatch ? 'A' : null, 'Winner of SF1'), side(finalMatch ? 'C' : null, 'Winner of SF2'), finalMatch),
];
const tie = (name) => screen.getByRole('heading', { name }).parentElement;
const knockout = (slots, extra = {}) => ({ id: 'ko', kind: 'knockout', name: 'Knockout', complete: false, slots, ...extra });
const league = (extra = {}) => ({ id: 'lg', kind: 'league', name: 'League', complete: false, advanceTopN: 2,
  table: teams.map((t, i) => ({ rank: i + 1, teamId: t.id, teamName: t.name, logoUrl: null, stats: { matchesPlayed: 3, won: 3 - i, drawn: 0, lost: i, goalsFor: 6 - i, goalsAgainst: i, goalDifference: 6 - 2 * i, points: 9 - 3 * i }, form: [] })),
  ...extra });
const serve = (stages, championId = null) => { live.current = { data: { data: { competition: { stages, championId, teams } } }, loading: false, refreshing: false }; };

beforeEach(() => { live.current = { data: null, loading: true }; });
afterEach(cleanup);

describe('a knockout drawn from its slots', () => {
  it('names no club before it is known and opens nothing that is not scheduled', () => {
    render(<MemoryRouter><StageBracket slots={bracket(match('m1', 'scheduled', 0, 0), null, null)} teams={new Map(teams.map((t) => [t.id, t]))} /></MemoryRouter>);
    expect(within(tie('F')).getByText('Winner of SF1')).toBeTruthy();
    expect(within(tie('SF1')).getByText('Owls')).toBeTruthy();
    expect(tie('SF1').tagName).toBe('BUTTON');
    expect(tie('SF2').tagName).toBe('DIV');
    expect(tie('F').tagName).toBe('DIV');
    expect(within(tie('SF1')).getByText('Winner → F')).toBeTruthy();
  });

  it('shows penalties beside a level score and the winner on penalties', () => {
    const sf1 = match('m1', 'completed', 1, 1, { home_penalties: 3, away_penalties: 4 });
    render(<MemoryRouter><StageBracket slots={bracket(sf1, null, null)} teams={new Map(teams.map((t) => [t.id, t]))} /></MemoryRouter>);
    expect(within(tie('SF1')).getByText('1 (3)')).toBeTruthy();
    expect(within(tie('SF1')).getByText('1 (4)').className).toMatch(/text-accent/);
  });

  it('opens on a live round, and keeps the chosen round when results refresh', () => {
    const slots = bracket(match('m1', 'completed', 2, 0), match('m2', 'completed', 1, 0), match('m3', 'live', 0, 0));
    const view = render(<MemoryRouter><StageBracket slots={slots} teams={new Map(teams.map((t) => [t.id, t]))} /></MemoryRouter>);
    const shown = () => view.container.querySelector('[data-current-round]');
    expect(within(shown()).getByRole('heading', { name: 'Final' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous round' }));
    expect(within(shown()).getByRole('heading', { name: 'Semi-finals' })).toBeTruthy();
    view.rerender(<MemoryRouter><StageBracket slots={bracket(match('m1', 'completed', 2, 0), match('m2', 'completed', 1, 0), match('m3', 'completed', 1, 0))} teams={new Map(teams.map((t) => [t.id, t]))} /></MemoryRouter>);
    expect(within(shown()).getByRole('heading', { name: 'Semi-finals' })).toBeTruthy();
  });

  it('keeps ties in their places however the matches were scheduled', () => {
    const slots = bracket(match('m1', 'scheduled', 0, 0, { date: '2026-12-30' }), match('m2', 'scheduled', 0, 0, { date: '2026-12-01' }), null);
    render(<MemoryRouter><StageBracket slots={[...slots].reverse()} teams={new Map(teams.map((t) => [t.id, t]))} /></MemoryRouter>);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['SF1', 'SF2', 'F']);
  });

  it('says so when the bracket has not been drawn', () => {
    render(<MemoryRouter><StageBracket slots={[]} /></MemoryRouter>);
    expect(screen.getByText('The bracket has not been drawn yet.')).toBeTruthy();
  });
});

describe('the standings page', () => {
  it('shows a knockout-only season with no stage switch, and crowns the final\'s winner', () => {
    serve([knockout(bracket(match('m1', 'completed', 2, 0), match('m2', 'completed', 0, 1), match('m3', 'completed', 1, 0)), { complete: true })], 'A');
    render(<MemoryRouter><Standings /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Road to Final');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText('Champions Kites')).toBeTruthy();
  });

  it('shows a league-only season as its table, without a switch', () => {
    serve([league()]);
    render(<MemoryRouter><Standings /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('League Standings');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('table')).toBeTruthy();
  });

  it('switches between the league and the knockout, opening on the stage being played', () => {
    serve([league({ complete: true }), knockout(bracket(match('m1', 'scheduled', 0, 0), null, null))]);
    render(<MemoryRouter><Standings /></MemoryRouter>);
    expect(screen.getByRole('tab', { name: 'Knockout' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'SF1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'League' }));
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'SF1' })).toBeNull();
  });

  it('shows loading and a retry when the standings fail', () => {
    const { rerender } = render(<MemoryRouter><Standings /></MemoryRouter>);
    expect(screen.getByRole('status', { name: 'Loading the standings' })).toBeTruthy();
    const refetch = vi.fn();
    live.current = { data: null, failure: new Error('down'), refetch };
    rerender(<MemoryRouter><Standings /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it('opens on the first unfinished stage', () => {
    expect(openingStage([{ complete: true }, { complete: false }])).toBe(1);
    expect(openingStage([{ complete: false }, { complete: false }])).toBe(0);
    expect(openingStage([{ complete: true }, { complete: true }])).toBe(1);
    const pools = { kind: 'groups', complete: false };
    const knockout = { kind: 'knockout', complete: false, slots: [{ match: { status: 'scheduled' } }] };
    expect(openingStage([pools, knockout])).toBe(0);
    expect(openingStage([pools, { ...knockout, slots: [{ match: { status: 'live' } }] }])).toBe(1);
  });
});
