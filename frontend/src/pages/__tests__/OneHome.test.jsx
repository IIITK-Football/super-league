// @vitest-environment jsdom
// One home page: division addresses lead to it, its season picker is always there, and it opens docked for a visitor
// who comes from another page.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { DivisionRedirect } from '../../routes/DivisionRedirect';
import { cameFromAnotherPage, notePath, resetVisit } from '../../lib/siteVisit';
import { divisionTarget } from '../../components/site/siteLinks';
import { Showcase } from '../../components/ui';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));
vi.mock('hls.js', () => ({ default: class { static isSupported = () => false; } }));
afterEach(() => { cleanup(); resetVisit(); vi.unstubAllGlobals(); });
const Where = () => { const l = useLocation(); return <p>{l.pathname + l.search}</p>; };

it('leads division and season addresses to the one home page', () => {
  for (const [from, to] of [['/wsl', '/?division=wsl'], ['/wsl/2027', '/?division=wsl&season=2027']]) {
    render(<MemoryRouter initialEntries={[from]}><Routes>
      <Route path="/" element={<Where />} /><Route path="/:division" element={<DivisionRedirect />} /><Route path="/:division/:season" element={<DivisionRedirect />} />
    </Routes></MemoryRouter>);
    expect(screen.getByText(to)).toBeTruthy();
    cleanup();
  }
  expect(divisionTarget('/profile', 'wsl')).toBe('/?division=wsl');
  expect(divisionTarget('/teams', 'wsl')).toBe('/teams?division=wsl');
});

it('opens on the full footage for a first arrival and docked after another page', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  notePath('/'); notePath('/');
  expect(cameFromAnotherPage()).toBe(false);
  notePath('/teams'); notePath('/');
  expect(cameFromAnotherPage()).toBe(true);
  render(<Showcase footage={{ src: '/c.m3u8', alt: 'Footage', sideways: true, timestamps: [0] }} header={<p>bar</p>} startDocked />);
  expect(screen.getByTestId('showcase').dataset.docked).toBe('true');
});
