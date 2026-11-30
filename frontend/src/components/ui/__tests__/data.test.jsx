// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('LeagueTable', () => {
  it('marks the last qualifying row and links each club', () => {
    show(<LeagueTable rows={rows} cut={2} href={(r) => `/teams/${r.teamId}`} />);
    expect(screen.getByRole('link', { name: /Club 2/ }).closest('tr').dataset.cut).toBe('true');
    expect(screen.getByRole('link', { name: /Club 3/ }).getAttribute('href')).toBe('/teams/t3');
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
    expect(screen.getAllByText('+4')).toHaveLength(3);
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

describe('colour cues', () => {
  it('writes the form as letters and signs the goal difference', () => {
    const view = show(<LeagueTable rows={[{ ...rows[0], form: ['L', 'W', 'D', 'W', 'W', 'L'] }, { ...rows[1], stats: { ...stats, goalDifference: -2 } }]} />);
    expect(screen.getByRole('columnheader', { name: 'Form' })).toBeTruthy();
    expect([...view.container.querySelectorAll('tbody tr:first-child td:last-child abbr')].map((a) => a.textContent)).toEqual(['W', 'D', 'W', 'W', 'L']);
    expect(screen.getByText('-2').className).toContain('text-danger');
    expect(screen.getByText('+4').className).toContain('text-success');
  });

  it('colours a highlight board apart from a pitch board, and marks only the leader', () => {
    show(<Leaderboard title="Fantasy" statLabel="points" tone="highlight" rows={[{ key: 'a', title: 'Ada', stat: 9 }, { key: 'b', title: 'Bo', stat: 4 }]} />);
    expect(screen.getByText('9').className).toContain('text-highlight');
    expect(screen.getByText('1').className).toContain('bg-highlight-fill');
    expect(screen.getByText('2').className).not.toContain('bg-highlight-fill');
  });
});

describe('ResultCard', () => {
  const match = { home: { name: 'Reds' }, away: { name: 'Blues' }, homeScore: 2, awayScore: 1, date: '2026-11-01T12:00:00Z' };

  it('reads out a live, a scheduled and a finished match', () => {
    show(<>
      <ResultCard match={{ ...match, status: 'live', minute: "67'" }} />
      <ResultCard match={{ ...match, status: 'scheduled' }} />
      <ResultCard match={{ ...match, status: 'completed' }} />
    </>);
    const [live, scheduled, done] = screen.getAllByRole('link').map((a) => a.getAttribute('aria-label'));
    expect(live).toBe('Reds 2–1 Blues, live, 67′');
    expect(scheduled).toMatch(/^Reds v Blues, /);
    expect(done).toMatch(/^Reds 2–1 Blues, full time, /);
    expect(screen.getAllByTestId('live-dot')).toHaveLength(1);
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
  const entries = [{ key: 'a', title: 'Ada', sub: 'Reds', stat: 6, href: '/p/a' }, { key: 'b', title: 'Bo', stat: 4 }];

  it('ranks the rows, links only those with an address, and says when empty', () => {
    const view = show(<Leaderboard title="Goals" rows={entries} statLabel="goals" more={{ href: '/stats' }} />);
    expect(screen.getByRole('link', { name: 'Rank 1, Ada, Reds, 6 goals' })).toBeTruthy();
    expect(screen.getByText('Rank 2, Bo, 4 goals')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Show more' }).getAttribute('href')).toBe('/stats');
    view.rerender(<MemoryRouter><Leaderboard title="Goals" rows={[]} empty="No goals recorded yet." /></MemoryRouter>);
    expect(screen.getByText('No goals recorded yet.')).toBeTruthy();
  });

  it('puts the leader on a player card and the rest in rows from rank 2', () => {
    const player = { first_name: 'Ada', attributes: {} };
    const view = show(<Spotlight title="Goals" statLabel="goals" rows={[{ ...entries[0], player, color: '#a00' }, entries[1]]} />);
    expect(screen.getByRole('link', { name: 'Rank 1, Ada, Reds, 6 goals' }).style.getPropertyValue('--club')).toBe('#a00');
    expect(view.container.querySelector('figure')).toBeTruthy();
    expect(screen.getByText('Rank 2, Bo, 4 goals')).toBeTruthy();
    view.rerender(<MemoryRouter><Spotlight title="Goals" statLabel="goals" rows={[entries[0]]} /></MemoryRouter>);
    expect(screen.getByTestId('skeleton-box')).toBeTruthy();
    view.rerender(<MemoryRouter><Spotlight title="Goals" rows={[]} empty="No goals recorded yet." /></MemoryRouter>);
    expect(screen.getByText('No goals recorded yet.')).toBeTruthy();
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
