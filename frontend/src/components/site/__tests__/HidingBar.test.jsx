// @vitest-environment jsdom
// Group: frontend-components. The bar slides away while the reader scrolls down and returns going up; it stays while
// its menu is open and near the top, publishes its visible height for the bands under it, and never hides on a laptop
// workspace. On phones the workspace's Sign out moves into its sections list; the footer leads home.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HidingBar } from '../HidingBar';
import { WorkspaceShell } from '../WorkspaceShell';
import { Footer } from '../../ui/Footer';

let y = 0;
beforeEach(() => {
  y = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 5000 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 56 });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const scroll = (to) => act(() => { y = to; window.dispatchEvent(new Event('scroll')); });
const bar = () => screen.getByText('bar').parentElement;
const chromeY = () => document.documentElement.style.getPropertyValue('--chrome-y');

describe('the bar on scroll', () => {
  it('hides going down past it, returns going up, and says how much of it shows', () => {
    render(<HidingBar><span>bar</span></HidingBar>);
    expect(chromeY()).toBe('56px');
    scroll(30);
    expect(bar().dataset.hidden).toBe('false'); // still within its own height of the top
    scroll(400);
    expect(bar().dataset.hidden).toBe('true');
    expect(chromeY()).toBe('0px');
    scroll(396); // a resting finger changes nothing
    expect(bar().dataset.hidden).toBe('true');
    scroll(300);
    expect(bar().dataset.hidden).toBe('false');
    expect(chromeY()).toBe('56px');
  });

  it('stays while its menu is open, and never hides where it is told to stay', () => {
    const view = render(<HidingBar hold><span>bar</span></HidingBar>);
    scroll(400);
    expect(bar().dataset.hidden).toBe('false');
    view.unmount();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<HidingBar stayFrom="(min-width: 60rem)"><span>bar</span></HidingBar>);
    scroll(800);
    expect(bar().dataset.hidden).toBe('false');
  });
});

describe('the workspace bar on a phone', () => {
  it('opens its sections under the bar, with Sign out at their foot, and closes from the same cell', () => {
    const signOut = vi.fn();
    render(<MemoryRouter><WorkspaceShell title="Dictator" nav={[{ id: 'a', label: 'Overview' }, { id: 'b', label: 'Teams' }]} value="a" onChange={() => {}} onSignOut={signOut}><p>work</p></WorkspaceShell></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Sections menu' }));
    const sheet = screen.getByRole('dialog', { name: 'Sections' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sections menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close sections' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the footer', () => {
  it('leads home first, then the sections', () => {
    render(<MemoryRouter><Footer homeHref="/harbor-league/2026" links={[{ key: 'fixtures', href: '/harbor-league/2026/fixtures', label: 'Fixtures' }]} /></MemoryRouter>);
    const links = within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([['Home', '/harbor-league/2026'], ['Fixtures', '/harbor-league/2026/fixtures']]);
  });
});
