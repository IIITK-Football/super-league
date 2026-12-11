// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountCell, DivisionPicker, Footer, NowBar, Sheet, SheetCell, SiteBar, nowMatches, orderDivisions, sectionLinks } from '..';

afterEach(cleanup);
const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const divisions = [
  { slug: 'wsl', name: 'Women', short_name: 'WSL', sort_order: 1, is_current: true },
  { slug: 'super-league', name: 'Super League', short_name: 'SL', sort_order: 2, primary_color: '#123456' },
];

describe('SiteBar', () => {
  const bar = (props = {}) => show(
    <SiteBar lead={<DivisionPicker divisions={divisions} currentSlug="super-league" onChoose={props.onChoose ?? (() => {})} />}>
      <AccountCell account={props.account ?? null} />
      <SheetCell open={props.open ?? false} onToggle={props.onToggle ?? (() => {})} />
    </SiteBar>,
  );

  it('shows the current division in the picker, and every division when it opens', () => {
    expect(orderDivisions(divisions).map((d) => d.slug)).toEqual(['super-league', 'wsl']);
    bar();
    const picker = screen.getByRole('button', { name: 'Division: Super League' });
    fireEvent.click(picker);
    expect(screen.getAllByRole('menuitemradio').map((o) => o.textContent)).toEqual(['WWomen', 'SLSuper League']);
  });

  it('chooses a division by its slug', () => {
    const onChoose = vi.fn();
    bar({ onChoose });
    fireEvent.click(screen.getByRole('button', { name: 'Division: Super League' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Women/ }));
    expect(onChoose).toHaveBeenCalledWith('wsl');
  });

  it('says Division until one is chosen', () => {
    show(<SiteBar lead={<DivisionPicker divisions={divisions} currentSlug={null} onChoose={() => {}} />}><AccountCell account={null} /></SiteBar>);
    expect(screen.getByRole('button', { name: 'Division' })).toBeTruthy();
  });

  it('goes straight to sign-in from the account cell when signed out, with no sheet in between', () => {
    bar();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
    expect(screen.queryByRole('button', { name: /Account|player card/ })).toBeNull();
  });

  it('toggles the menu sheet, and sends a signed-in account to its card, or its profile without one', () => {
    const onToggle = vi.fn();
    const view = bar({ account: {}, open: true, onToggle });
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(onToggle).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Account' }).getAttribute('href')).toBe('/profile');
    view.unmount();
    bar({ account: { player: { first_name: 'Ada', attributes: {} } } });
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

  it('gives the focus back to the button that controls it when the click did not focus anything (Safari)', () => {
    function Controlled() {
      const [open, setOpen] = useState(false);
      return <><button type="button" aria-controls="the-sheet" onClick={() => setOpen(true)}>Open</button><Sheet id="the-sheet" label="Menu" open={open} onClose={() => setOpen(false)}><a href="#one">One</a></Sheet></>;
    }
    render(<Controlled />);
    const opener = screen.getByRole('button', { name: 'Open' });
    document.activeElement.blur();
    fireEvent.click(opener); // a click in Safari leaves the button unfocused
    expect(document.activeElement).not.toBe(document.body);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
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
