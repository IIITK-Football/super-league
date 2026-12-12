// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkScope, MatchLink, PlayerLink, TeamLink } from '../EntityLink';
import { Crest } from '../Crest';
import { LeagueTable } from '../LeagueTable';
import { Leaderboard } from '../Leaderboard';
import { ResultCard } from '../ResultCard';
import { SectionHead } from '../SectionHead';
import { Spotlight } from '../Spotlight';

afterEach(cleanup);
const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const stats = { matchesPlayed: 3, won: 2, drawn: 1, lost: 0, goalDifference: 4, points: 7 };
const rows = [1, 2, 3].map((rank) => ({ rank, teamId: `t${rank}`, teamName: `Club ${rank}`, shortName: `C${rank}`, stats }));

describe('Entity links', () => {
  const scope = { division: 'ridge-cup', season: '2027' };

  it('uses the season of the mention and encodes each identifier', () => {
    show(<>
      <PlayerLink scope={scope} team="club/id" player="player id">Ada</PlayerLink>
      <TeamLink scope={scope} team="club/id">Reds</TeamLink>
      <MatchLink match="match/id">Fixture</MatchLink>
    </>);
    expect(screen.getByRole('link', { name: 'Ada' }).getAttribute('href')).toBe('/ridge-cup/2027/teams/club%2Fid/player%20id');
    expect(screen.getByRole('link', { name: 'Reds' }).getAttribute('href')).toBe('/ridge-cup/2027/teams/club%2Fid');
    expect(screen.getByRole('link', { name: 'Fixture' }).getAttribute('href')).toBe('/matches/match%2Fid');
  });

  it('keeps names visible when the route is incomplete or would nest links', () => {
    show(<>
      <PlayerLink scope={scope} player="p">Free agent</PlayerLink>
      <MatchLink match="m"><TeamLink scope={scope} team="t">Inside match</TeamLink></MatchLink>
      <LinkScope><MatchLink match="n">Inside existing control</MatchLink></LinkScope>
    </>);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByText('Free agent').closest('a')).toBeNull();
    expect(screen.getByText('Inside existing control').closest('a')).toBeNull();
    expect(screen.getByRole('link').querySelector('a')).toBeNull();
  });
});

describe('LeagueTable', () => {
  it('cuts a long club name short rather than running into the figures or scrolling sideways', () => {
    const view = show(<LeagueTable rows={rows} cut={2} href={(r) => `/teams/${r.teamId}`} />);
    const name = screen.getByRole('link', { name: /Club 1/ });
    expect(name.closest('td').className).toContain('max-w-0');
    expect(name.querySelector('.truncate')).toBeTruthy();
    expect(view.container.firstChild.className).not.toContain('overflow-x');
  });

  it('marks the last qualifying row and links each club', () => {
    show(<LeagueTable rows={rows} cut={2} href={(r) => `/teams/${r.teamId}`} />);
    expect(screen.getByRole('link', { name: /Club 2/ }).closest('tr').dataset.cut).toBe('true');
    expect(screen.getByRole('link', { name: /Club 3/ }).getAttribute('href')).toBe('/teams/t3');
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
    expect(screen.getAllByText('+4')).toHaveLength(3);
  });

  it('draws its rules and accent lines as borders, which every browser paints on a row', () => {
    show(<LeagueTable rows={rows} cut={2} />);
    const [, first, cut] = screen.getAllByRole('row');
    expect(first.className).toContain('hover:border-accent');
    expect(cut.className).toContain('border-b-2');
    expect(`${first.className} ${cut.className}`).not.toContain('shadow-[');
    expect(screen.getByText('The blue line marks the top 2.')).toBeTruthy();
  });

  it('draws no qualifying line when the season does not say how many qualify', () => {
    const view = show(<LeagueTable rows={rows} />);
    expect(view.container.querySelector('[data-cut]')).toBeNull();
    expect(screen.queryByText(/blue line/)).toBeNull();
  });

  it("marks the viewer's club instead of the cut, drops columns when compact, and says when empty", () => {
    const view = show(<LeagueTable rows={rows} cut={2} mine="t3" compact />);
    expect(view.container.querySelector('[data-cut]')).toBeNull();
    expect(view.container.querySelector('tr[aria-current="true"]').textContent).toContain('Club 3');
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    view.rerender(<MemoryRouter><LeagueTable rows={[]} /></MemoryRouter>);
    expect(screen.getByText('No completed matches yet.')).toBeTruthy();
  });
});

describe('form and leaders', () => {
  it('writes the latest five results as letters and signs the goal difference', () => {
    const view = show(<LeagueTable rows={[{ ...rows[0], form: ['L', 'W', 'D', 'W', 'W', 'L'] }, { ...rows[1], stats: { ...stats, goalDifference: -2 } }]} />);
    expect(screen.getByRole('columnheader', { name: 'Form' })).toBeTruthy();
    expect([...view.container.querySelectorAll('tbody tr:first-child td:last-child abbr')].map((a) => a.textContent)).toEqual(['W', 'D', 'W', 'W', 'L']);
    expect(screen.getByText('-2')).toBeTruthy();
    expect(screen.getByText('+4')).toBeTruthy();
  });

  it("gives the leader's number the larger size", () => {
    show(<Leaderboard title="Points" statLabel="points" rows={[{ key: 'a', title: 'Ada', stat: 9 }, { key: 'b', title: 'Bo', stat: 4 }]} />);
    expect(screen.getByText('9').className).toContain('text-score');
    expect(screen.getByText('4').className).not.toContain('text-score');
  });
});

describe('ResultCard', () => {
  const match = { id: 'r-b', home: { name: 'Reds' }, away: { name: 'Blues' }, homeScore: 2, awayScore: 1, date: '2026-11-01T12:00:00Z' };

  it('reads out a live, a scheduled and a finished match', () => {
    show(<>
      <ResultCard match={{ ...match, status: 'live', minute: "67'" }} />
      <ResultCard match={{ ...match, status: 'scheduled' }} />
      <ResultCard match={{ ...match, status: 'completed' }} />
    </>);
    // The one spoken sentence is text inside the link; the figures drawn in the grid are hidden from readers.
    const [live, scheduled, done] = screen.getAllByRole('link').map((a) => a.querySelector(':scope > .sr-only').textContent);
    expect(live).toBe('Reds 2–1 Blues, live, 67′');
    expect(screen.getByRole('link', { name: live }).getAttribute('href')).toBe('/matches/r-b');
    expect(scheduled).toMatch(/^Reds v Blues, /);
    expect(done).toMatch(/^Reds 2–1 Blues, full time, .*Reds won$/);
    expect(screen.getAllByTestId('live-dot')).toHaveLength(1);
  });

  it('emphasizes a shootout winner and leaves a draw level', () => {
    const draw = { ...match, homeScore: 1, status: 'completed' };
    show(<><ResultCard match={{ ...draw, homePenalties: 3, awayPenalties: 4 }} /><ResultCard match={draw} /></>);
    const [shootout, level] = screen.getAllByRole('link');
    expect(shootout.querySelector(':scope > .sr-only').textContent).toMatch(/Blues won$/);
    expect(shootout.querySelector('.font-black').textContent).toContain('Blues');
    expect(level.querySelector(':scope > .sr-only').textContent).not.toMatch(/won/);
    expect(level.querySelector('.font-black')).toBeNull();
  });

  it('announces a live increase once, restores the minute after 60 seconds, and clears a correction', () => {
    vi.useFakeTimers();
    try {
      const live = { ...match, status: 'live', minute: 63 };
      const view = show(<ResultCard match={live} />);
      const update = (homeScore, awayScore, minute) => view.rerender(<MemoryRouter>
        <ResultCard match={{ ...live, homeScore, awayScore, minute }} />
      </MemoryRouter>);
      const status = screen.getByRole('status');
      expect(status.textContent).toBe('');
      update(3, 1, 63);
      expect(status.textContent).toBe('Goal, Reds 3–1 Blues, 63′');
      const goal = within(screen.getByRole('link')).getByText('Goal');
      expect(goal.parentElement.textContent).toContain('Reds');
      act(() => vi.advanceTimersByTime(40_000));
      update(3, 1, 64);
      expect(status.textContent).toBe('Goal, Reds 3–1 Blues, 63′');
      act(() => vi.advanceTimersByTime(20_000));
      expect(status.textContent).toBe('');
      expect(screen.getByText('Live 64′')).toBeTruthy();
      update(3, 2, 65);
      expect(status.textContent).toBe('Goal, Reds 3–2 Blues, 65′');
      update(2, 3, 65);
      expect(status.textContent).toBe('');
      expect(screen.queryByText('Goal')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('is a toggle when it is picked from', () => {
    const onSelect = vi.fn();
    show(<ResultCard match={{ ...match, status: 'scheduled' }} onSelect={onSelect} selected />);
    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledOnce();
  });
});

describe('Leaderboard and Spotlight', () => {
  it("shows the open player's figure at broadcast size, with what it counts", () => {
    show(<Spotlight title="Goals" statLabel="goals" rows={[{ key: 'a', title: 'Ada', stat: 9, player: null }, { key: 'b', title: 'Bo', stat: 4 }]} />);
    expect(screen.getByText('9').className).toContain('text-giant');
    expect(screen.getByText('goals')).toBeTruthy();
    expect(screen.getByText('4').className).not.toContain('text-giant');
  });

  const entries = [{ key: 'a', title: 'Ada', sub: 'Reds', stat: 6, href: '/p/a' }, { key: 'b', title: 'Bo', stat: 4 }];

  it('ranks the rows, links only those with an address, and says when empty', () => {
    const view = show(<Leaderboard title="Goals" rows={entries} statLabel="goals" more={{ href: '/stats' }} />);
    expect(screen.getByRole('link', { name: 'Rank 1, Ada, Reds, 6 goals' })).toBeTruthy();
    expect(screen.getByText('Rank 2, Bo, 4 goals')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Show more' }).getAttribute('href')).toBe('/stats');
    view.rerender(<MemoryRouter><Leaderboard title="Goals" rows={[]} empty="No goals recorded yet." /></MemoryRouter>);
    expect(screen.getByText('No goals recorded yet.')).toBeTruthy();
  });

  it('starts with the leader open on a neutral stage, and opens any other row in place, one at a time', async () => {
    const player = { first_name: 'Ada', attributes: {} };
    const loadPlayer = vi.fn(async () => ({ first_name: 'Bo', attributes: {} }));
    const view = show(<Spotlight title="Goals" statLabel="goals" loadPlayer={loadPlayer} rows={[{ ...entries[0], href: undefined, player, color: '#a00' }, entries[1]]} />);
    const lead = screen.getByRole('button', { name: 'Rank 1, Ada, Reds, 6 goals' });
    expect(lead.getAttribute('aria-expanded')).toBe('true');
    expect(lead.getAttribute('style')).toBeNull(); // the club's colour does not colour the card
    expect(view.container.querySelectorAll('figure')).toHaveLength(1);
    expect(loadPlayer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rank 2, Bo, 4 goals' }));
    // The card sits inside the row's button, which carries the row's one spoken label.
    expect(await screen.findByRole('figure', { name: 'FUT card: Bo', hidden: true })).toBeTruthy();
    expect(loadPlayer).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('figure', { name: 'FUT card: Ada', hidden: true })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Rank 2, Bo, 4 goals' }));
    expect(view.container.querySelector('figure')).toBeNull();
    view.rerender(<MemoryRouter><Spotlight title="Goals" rows={[]} empty="No goals recorded yet." /></MemoryRouter>);
    expect(screen.getByText('No goals recorded yet.')).toBeTruthy();
  });

  it("links a closed player's name while preserving a separate card preview", () => {
    const href = '/ridge-cup/2027/teams/reds/b';
    show(<Spotlight title="Goals" statLabel="goals" rows={[entries[0], { ...entries[1], href, player: null }]} />);
    const link = screen.getByRole('link', { name: 'Bo' });
    expect(link.getAttribute('href')).toBe(href);
    expect(link.closest('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview Rank 2, Bo, 4 goals' }));
    expect(screen.getByRole('link', { name: 'Rank 2, Bo, 4 goals' }).getAttribute('href')).toBe(href);
  });

  it('goes to the open player from the card, name or figure, with no second link beside them', () => {
    show(<Spotlight title="Goals" statLabel="goals" rows={[{ key: 'a', title: 'Ada', sub: 'Reds', stat: 6, player: { first_name: 'Ada', attributes: {} }, href: '/teams?team=r&player=a' }]} />);
    // Readers meet one link; the name and figure beside the card lead to the same place for the mouse and are hidden.
    expect(screen.getAllByRole('link')).toHaveLength(1);
    const links = screen.getAllByRole('link', { hidden: true });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/teams?team=r&player=a', '/teams?team=r&player=a']);
    expect(links[0].querySelector(':scope > .sr-only').textContent).toMatch(/^Rank 1, Ada/);
    expect(links[0].querySelector('figure')).toBeTruthy();
    expect(links[1].textContent).toContain('Ada');
    expect(links[1].getAttribute('aria-hidden')).toBe('true');
    expect(links[1].getAttribute('tabindex')).toBe('-1'); // one stop for the keyboard
    expect(screen.queryByText('Club')).toBeNull();
  });
});

describe('SectionHead and Crest', () => {
  it('uses the asked heading level and keeps the action', () => {
    render(<SectionHead title="News" as="h3" action={<span>All news</span>} />);
    expect(screen.getByRole('heading', { level: 3, name: 'News' })).toBeTruthy();
    expect(screen.getByText('All news')).toBeTruthy();
  });

  it('shows the logo, or initials without one', () => {
    const view = render(<><Crest name="Gotham City Police" /><Crest name="Reds" logoUrl="/r.png" /></>);
    expect(view.container.textContent).toBe('GCP');
    expect(view.container.querySelector('img').getAttribute('alt')).toBe('');
  });
});

describe('ranks on a board', () => {
  it('gives players level on the number a shared rank, and the next one skips', () => {
    const board = [['a', 'Asha', 9], ['b', 'Ben', 7], ['c', 'Cal', 7], ['d', 'Dev', 5]].map(([key, title, stat]) => ({ key, title, stat }));
    show(<Leaderboard title="Goals" rows={board} statLabel="goals" />);
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('Rank 1, Asha, 9 goals');
    expect(rows[1]).toContain('Joint rank 2, Ben, 7 goals');
    expect(rows[1]).toContain('2=');
    expect(rows[1]).not.toContain('=2');
    expect(rows[2]).toContain('Joint rank 2, Cal, 7 goals');
    expect(rows[3]).toContain('Rank 4, Dev, 5 goals');
    cleanup();
    show(<Spotlight title="Assists" rows={board} statLabel="assists" />);
    expect(screen.getByRole('button', { name: 'Joint rank 2, Cal, 7 assists' })).toBeTruthy();
  });
});
