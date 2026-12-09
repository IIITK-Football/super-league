// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Footer, NowBar, RegionBar, Sheet, nowMatches, orderDivisions, sectionLinks, twoLines } from '..';

afterEach(cleanup);
const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const divisions = [
  { slug: 'wsl', name: 'Women', short_name: 'WSL', sort_order: 1, is_current: true },
  { slug: 'super-league', name: 'Super League', short_name: 'SL', sort_order: 2, primary_color: '#123456' },
];

describe('RegionBar', () => {
  it('orders the divisions with the current one last and names the short codes', () => {
    expect(orderDivisions(divisions).map((d) => d.slug)).toEqual(['super-league', 'wsl']);
    show(<RegionBar divisions={divisions} currentSlug="super-league" account={null} open={null} onOpen={() => {}} />);
    expect(screen.getByRole('link', { name: 'Super League' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Women' }).textContent).toBe('WSL');
  });

  it('shows the selected division\'s logo when it has one, and its name alone, with no image, when it has none', () => {
    const { container, rerender } = show(<RegionBar divisions={[{ slug: 'a', name: 'Alpha Cup', logo_url: 'https://logos.example.test/a.png' }]} currentSlug="a" account={null} open={null} onOpen={() => {}} />);
    expect(container.querySelector('nav img').getAttribute('src')).toBe('https://logos.example.test/a.png');
    rerender(<MemoryRouter><RegionBar divisions={[{ slug: 'a', name: 'Alpha Cup', logo_url: null }]} currentSlug="a" account={null} open={null} onOpen={() => {}} /></MemoryRouter>);
    expect(container.querySelector('nav img')).toBeNull();
    expect(screen.getByRole('link', { name: 'Alpha Cup' })).toBeTruthy();
  });

  it("stacks the selected division's name on phones, balancing the two lines", () => {
    expect(twoLines('Super League')).toEqual(['Super', 'League']);
    expect(twoLines('Inter Hostel Cup')).toEqual(['Inter', 'Hostel Cup']);
    expect(twoLines('Freshers')).toEqual(['Freshers']);
    show(<RegionBar divisions={[{ slug: 'sl', name: 'Super League' }]} currentSlug="sl" account={null} open={null} onOpen={() => {}} />);
    const link = screen.getByRole('link', { name: 'Super League' });
    expect([...link.querySelectorAll('span > span')].map((s) => s.className)).toEqual(['block leading-tight sm:inline', 'block leading-tight sm:inline']);
  });

  it('never scrolls sideways: divisions shrink, cut their code short, then wrap', () => {
    show(<RegionBar divisions={[...divisions, { slug: 'a-very-long-division', name: 'Long' }]} currentSlug="super-league" account={null} open={null} onOpen={() => {}} />);
    const nav = screen.getByRole('navigation', { name: 'Divisions' });
    expect(nav.className).toContain('flex-wrap');
    expect(nav.className).not.toMatch(/overflow-x|overflow-auto/);
    const other = screen.getByRole('link', { name: 'Long' });
    expect(other.className).toContain('basis-11');
    expect(other.querySelector('span').className).toContain('truncate');
  });

  it('goes straight to sign-in from the account cell when signed out, with no sheet in between', () => {
    show(<RegionBar divisions={divisions} currentSlug="wsl" account={null} open={null} onOpen={() => {}} />);
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
    expect(screen.queryByRole('button', { name: /Account|player card/ })).toBeNull();
  });

  it('toggles the menu sheet, and sends a signed-in account to its card, or its profile without one', () => {
    const onOpen = vi.fn();
    const view = show(<RegionBar divisions={divisions} currentSlug="wsl" account={{}} open="menu" onOpen={onOpen} />);
    expect(view.container.querySelector('figure')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(onOpen).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('link', { name: 'Account' }).getAttribute('href')).toBe('/profile');
    view.rerender(<MemoryRouter><RegionBar divisions={divisions} currentSlug="wsl" account={{ player: { first_name: 'Ada', attributes: {} } }} open={null} onOpen={onOpen} /></MemoryRouter>);
    const card = screen.getByRole('link', { name: 'Your player card' });
    expect(card.getAttribute('href')).toBe('/profile#player-card');
    expect(card.querySelector('figure')).toBeTruthy();
  });
});

describe('Sheet', () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return <><button type="button" onClick={() => setOpen(true)}>Open</button><Sheet label="Menu" open={open} onClose={() => setOpen(false)}><a href="#one">One</a><a href="#two">Two</a></Sheet></>;
  }

  it('takes the focus, keeps it, and gives it back on Escape', () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement.textContent).toBe('One');
    expect(document.documentElement.style.overflow).toBe('hidden');
    screen.getByText('Two').focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement.getAttribute('aria-label')).toBe('Close');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('closes from the backdrop', () => {
    const onClose = vi.fn();
    render(<Sheet label="Menu" open onClose={onClose}>x</Sheet>);
    fireEvent.click(screen.getByTestId('sheet-backdrop'));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('NowBar', () => {
  const match = (id, status, date) => ({ id, status, date, minute: 12, home: { name: 'Reds' }, away: { name: 'Blues' }, homeScore: 1, awayScore: 0 });
  const done = match('d', 'completed', '2026-11-01T12:00:00Z');
  const next = match('n', 'scheduled', '2026-11-05T12:00:00Z');
  const live = match('l', 'live', '2026-11-03T12:00:00Z');

  it('prefers live, then next, then the latest result', () => {
    expect(nowMatches([done, next, live])).toMatchObject({ kind: 'live', matches: [live] });
    expect(nowMatches([done, next])).toMatchObject({ kind: 'next', matches: [next] });
    expect(nowMatches([done])).toMatchObject({ kind: 'latest', matches: [done] });
    expect(nowMatches([]).kind).toBeNull();
  });

  it('stacks matches instead of scrolling them sideways, showing two', () => {
    const view = show(<NowBar kind="live" matches={[live, { ...live, id: 'l2' }, { ...live, id: 'l3' }]} allHref="/matches" />);
    expect(view.container.querySelector('ul').className).not.toMatch(/overflow|snap/);
    expect(view.container.querySelectorAll('li')).toHaveLength(2);
  });

  it('shows a dot only when live, greys it when stale, and hides without matches', () => {
    const view = show(<NowBar kind="live" matches={[live]} allHref="/matches" staleSince="20s ago" />);
    expect(screen.getByRole('link', { name: 'Reds 1–0 Blues, live, 12′' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All fixtures' }).querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('live-dot').className).toContain('bg-fg-secondary');
    view.rerender(<MemoryRouter><NowBar kind="next" matches={[next]} allHref="/matches" /></MemoryRouter>);
    expect(screen.queryByTestId('live-dot')).toBeNull();
    expect(screen.getByRole('heading').textContent).toMatch(/^Up next · /);
    view.rerender(<MemoryRouter><NowBar kind={null} matches={[]} allHref="/matches" /></MemoryRouter>);
    expect(view.container.innerHTML).toBe('');
  });
});

describe('Footer and section links', () => {
  const sections = [
    { key: 'news', label: 'Stories', enabled: true, navVisible: true, order: 2 },
    { key: 'standings', label: 'Table', enabled: true, navVisible: true, order: 1 },
    { key: 'fantasy', label: 'Fantasy', enabled: false, navVisible: true, order: 0 },
  ];

  it('links only the enabled sections, with their configured labels and order, and each club', () => {
    const links = sectionLinks(sections, { division: 'wsl', season: '2026' });
    expect(links.map((l) => l.label)).toEqual(['Table', 'Stories']);
    expect(links[0].href).toBe('/wsl/2026/standings');
    show(<Footer teams={[{ id: '1', name: 'Reds', href: '/teams/1' }]} divisionName="Women" links={links} />);
    expect(screen.getByRole('link', { name: 'Reds' }).getAttribute('href')).toBe('/teams/1');
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe('/terms');
  });
});
