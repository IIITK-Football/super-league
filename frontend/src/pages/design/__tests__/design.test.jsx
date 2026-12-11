// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pick } from '../../../components/ui/__tests__/pick';
import { DesignFoundations } from '../DesignFoundations';
import { fairPlay, shapeMatches, teamIndex } from '../../home/divisionData';
import { HomePage } from '../../home/HomePage';
import { applyScorerAction, initialScorer, scoreOf } from '../scorerState';

const api = vi.hoisted(() => ({ answers: {}, loading: false, paths: [], seasons: [], fantasy: false }));
vi.mock('../../../hooks/useApi', () => {
  const read = (path) => { if (path) api.paths.push(path); return { loading: false, failure: null, refetch: () => {}, data: path ? { data: api.answers[path.split('?')[0]] } : null }; };
  return { useApi: read, useLiveApi: read };
});
vi.mock('../../../hooks/useDivisions', () => ({ useDivisions: () => ({ divisions: [{ slug: 'one', name: 'Division one' }] }) }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../../context/LeagueContext', () => {
  const section = (key, label, enabled = true) => ({ key, label, enabled, navVisible: true, order: 0 });
  const seasonScope = {
    ready: true, division: 'one', divisionRecord: { name: 'Division one' }, season: { id: 's', slug: '2026', name: 'Season 2026' },
    get seasons() { return api.seasons; },
    get sections() {
      return [section('news', 'Stories'), section('standings', 'The table'), section('fixtures', 'Games'), section('stats', 'Leaders'), section('fantasy', 'Fantasy', api.fantasy), section('video', 'Video', false)];
    },
  };
  const waiting = { ready: false, division: 'two', divisionRecord: null, season: null, seasons: [], sections: [] };
  return { useLeague: () => ({ seasonScope: api.loading ? waiting : seasonScope, setDivision: () => {}, setSeasonSlug: () => {} }), LeagueProvider: ({ children }) => children };
});
vi.mock('../../../lib/supabase', () => {
  const query = { select: () => query, eq: () => query, is: () => query, in: () => Promise.resolve({ data: [], error: null }) };
  return { supabase: { from: () => query, rpc: () => Promise.resolve({ data: null }) } };
});

vi.mock('../../home/useHomeSettings', () => ({ useHomeSettings: () => null }));
vi.mock('hls.js', () => ({ default: class { static isSupported = () => false; } }));

const stats = { matchesPlayed: 1, won: 1, drawn: 0, lost: 0, goalsFor: 2, goalsAgainst: 0, goalDifference: 2, points: 3 };
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  api.answers = {
    '/standings': {
      standings: [{ rank: 1, teamId: 'h', teamName: 'Reds', stats }],
      bracketMatches: [{ id: 'm', date: '2026-11-30T12:00:00Z', status: 'scheduled', home_team_id: 'h', away_team_id: 'a', away: { name: 'Blues' } }],
    },
    '/teams': [{ id: 'h', name: 'Reds' }, { id: 'a', name: 'Blues' }],
    '/schedule': [{ id: 'm', status: 'live', home_team: 'Reds', away_team: 'Blues', home_team_id: 'h', away_team_id: 'a', home_score: 0, away_score: 0 }],
    '/players': [{ id: 'p', name: 'Ada', team_id: 'h' }],
    '/leaderboard': { topScorers: [], topAssists: [] }, '/news': [], '/home/dashboard': {},
  };
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); api.paths = []; api.seasons = []; api.fantasy = false; });
const open = (query = '') => render(<MemoryRouter initialEntries={[`/design${query}`]}><DesignFoundations /></MemoryRouter>);

describe('review page', () => {
  it('opens on the division page, asks not to be indexed, and cleans up', () => {
    const view = open();
    expect(screen.getByRole('tab', { name: 'Division page' }).getAttribute('aria-selected')).toBe('true');
    expect(document.head.querySelector('meta[name="robots"]').getAttribute('content')).toBe('noindex');
    view.unmount();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it('shows every primitive on the parts page, including the sheets, footer and home opening', () => {
    open('?view=parts');
    for (const name of ['Controls', 'Sheets', 'Home opening', 'Footer']) expect(screen.getByRole('heading', { name })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the home opening' }).getAttribute('href')).toBe('/design?view=division&embed=1');
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the division page on the video, with the review controls after it, in black browser chrome', () => {
    const view = open();
    const video = screen.getByLabelText('League match footage');
    expect(video.compareDocumentPosition(screen.getByRole('heading', { name: 'Design review' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('meta[name="theme-color"]')?.content).toBe('#000000');
    view.unmount();
    expect(document.querySelector('meta[name="theme-color"]')).toBeNull();
  });

  it('draws every page edge to edge from the first paint', () => {
    // The page itself sets it, so a phone never lays out once without the notch and again with it.
    expect(readFileSync(`${globalThis.process.cwd()}/index.html`, 'utf8')).toMatch(/name="viewport"[^>]*viewport-fit=cover/);
  });

  it('keeps the same opening while another division loads', () => {
    const view = open('?view=division');
    const video = screen.getByLabelText('League match footage');
    api.loading = true;
    view.rerender(<MemoryRouter initialEntries={['/design?view=division']}><DesignFoundations /></MemoryRouter>);
    expect(screen.getByRole('status', { name: 'Loading the division' })).toBeTruthy();
    expect(screen.getByLabelText('League match footage')).toBe(video);
    api.loading = false;
  });

  it('shows team boards from the table while its clubs are still arriving', async () => {
    api.answers['/teams'] = [];
    open('?view=division');
    fireEvent.click(screen.getByRole('tab', { name: 'Team stats' }));
    expect((await screen.findAllByRole('link', { name: /Rank 1, Reds/ })).length).toBeGreaterThan(0);
  });

  it('previews a chosen width in a frame of that width', () => {
    open('?view=scorer');
    fireEvent.change(screen.getByLabelText(/Width/), { target: { value: '768' } });
    const frame = screen.getByTitle('Preview at 768 pixels wide');
    expect(frame.style.width).toBe('768px');
    const query = new URL(frame.getAttribute('src'), 'http://x').searchParams;
    expect(Object.fromEntries(query)).toEqual({ view: 'scorer', embed: '1' });
  });

  it('shows only the sections the season enables, with their configured names', () => {
    open('?view=division');
    expect(screen.getByLabelText('League match footage').tagName).toBe('VIDEO'); // on every division, whatever its sections
    expect(screen.getByRole('heading', { name: 'Stories' })).toBeTruthy();
    expect(screen.getByText('No news yet.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'The table' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Fantasy' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Player stats' })).toBeTruthy();
    expect(screen.queryByText(/marks the top|Predict every score/)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Games' }));
    expect(within(screen.getByRole('tabpanel', { name: 'Games' })).getByRole('link', { name: /^Reds v Blues/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('link', { name: 'Leaders' })).toBeTruthy();
  });

  it('gives the Stats centre and Fantasy each their own season picker under the heading, changing only that section', () => {
    api.seasons = [{ id: 's', slug: '2026', name: 'Season 2026', is_current: true }, { id: 's0', slug: '2025', name: 'Season 2025' }];
    api.fantasy = true;
    open('?view=division');
    const pickers = screen.getAllByRole('button', { name: 'Season: Season 2026' });
    expect(pickers).toHaveLength(2); // one under each heading, none for the whole page
    const [stats, fantasy] = pickers;
    expect(screen.getByRole('heading', { name: 'Stats centre' }).compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Fantasy' }).compareDocumentPosition(fantasy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    api.paths = [];
    fireEvent.click(stats);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Season 2025/ }));
    expect(api.paths).toContain('/leaderboard?division=one&season=2025');
    expect(api.paths).toContain('/standings?division=one&season=2025');
    expect(api.paths.some((p) => p.startsWith('/home/dashboard?'))).toBe(false); // Fantasy stays on its season
    expect(screen.getAllByRole('button', { name: /^Season: / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Season: Season 2025', 'Season: Season 2026']);
    api.paths = [];
    fireEvent.click(screen.getByRole('button', { name: 'Season: Season 2026' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Season 2025/ }));
    expect(api.paths).toContain('/home/dashboard?division=one&season=2025');
  });

  it('records, then removes with a reason, an event in the scorer example without sending it', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    open('?view=scorer');
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Reds' }));
    pick('Player', 'Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Record' }));
    fireEvent.click(screen.getByRole('button', { name: /Ada/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = screen.getByRole('button', { name: 'Remove event' });
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(screen.getByLabelText('Reason for removing'), { target: { value: 'Wrong player' } });
    fireEvent.click(confirm);
    expect(screen.getByText('Goals and cards you record appear here.')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([['none', 'No live or scheduled match is assigned to you.'], ['denied', "You don't have scorer access to this match."], ['offline', /Offline · last updated/], ['success', 'Goal saved.']])(
    'shows the scorer %s state', (state, text) => {
      open(`?view=scorer&state=${state}`);
      expect(screen.getByText(text)).toBeTruthy();
    });
});

describe('example data', () => {
  it('counts a red card as three and ranks the fewest points first', () => {
    const ranked = fairPlay(['x', 'y'], [{ team_id: 'x', kind: 'red' }, { team_id: 'y', kind: 'yellow' }]);
    expect(ranked.map((r) => [r.teamId, r.points])).toEqual([['y', 1], ['x', 3]]);
  });

  it('gives the live minute only to the match the dashboard reports', () => {
    const clubs = teamIndex([{ id: 'h', name: 'Reds' }]);
    const [match] = shapeMatches([{ id: 'm', status: 'live', home_team_id: 'h', away: { name: 'Blues' } }], clubs, { status: 'live', homeTeam: 'Reds', awayTeam: 'Blues', minute: "9'" });
    expect(match).toMatchObject({ minute: "9'", home: { name: 'Reds' }, away: { name: 'Blues' } });
  });

  it('derives the score from the events', () => {
    let state = initialScorer({ id: 'm', home_score: 1 });
    state = applyScorerAction(state, { type: 'add', event: { kind: 'own_goal', side: 'away' } });
    state = applyScorerAction(state, { type: 'add', event: { kind: 'yellow', side: 'home' } });
    expect(scoreOf(state)).toEqual({ home: 1, away: 1 });
    state = applyScorerAction(state, { type: 'remove', id: 1 });
    expect(scoreOf(state)).toEqual({ home: 1, away: 0 });
  });
});

describe('home page', () => {
  it('opens on the footage with the configured sections, stays indexable and cleans up', () => {
    const view = render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1, name: 'Super League' })).toBeTruthy();
    expect(screen.getByLabelText('League match footage')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Stories' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Fantasy' })).toBeNull();
    expect(document.head.querySelector('meta[name="theme-color"]')).toBeTruthy();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    view.unmount();
    expect(document.head.querySelector('meta[name="theme-color"]')).toBeNull();
  });

  it('names no media host in the home page or the shared parts', () => {
    const sources = import.meta.glob(['../../home/*.{js,jsx}', '../../../components/ui/*.{js,jsx}'], { query: '?raw', import: 'default', eager: true });
    expect(Object.keys(sources).length).toBeGreaterThan(10);
    for (const [file, text] of Object.entries(sources)) expect(text, file).not.toMatch(/r2\.dev|https:\/\/pub-/);
  });
});
