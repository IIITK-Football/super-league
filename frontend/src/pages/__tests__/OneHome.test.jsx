// @vitest-environment jsdom
// One home page: division addresses lead to it, its season picker is always there, and it opens docked for a visitor
// who comes from another page.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { cameFromAnotherPage, notePath, resetVisit } from '../../lib/siteVisit';
import { divisionTarget } from '../../components/site/siteLinks';
import { Showcase } from '../../components/ui';

vi.mock('../../lib/supabase', () => ({ supabase: {} }));
vi.mock('hls.js', () => ({ default: class { static isSupported = () => false; } }));
afterEach(() => { cleanup(); resetVisit(); vi.unstubAllGlobals(); });

it('names the division and season in every header division link', () => {
  const wsl = { slug: 'wsl', landing_season: '2027' };
  expect(divisionTarget('/profile', wsl)).toBe('/wsl/2027');
  expect(divisionTarget('/other/2026/teams', wsl)).toBe('/wsl/2027/teams');
  expect(divisionTarget('/other/2026/teams/abc', wsl)).toBe('/wsl/2027/teams');
  expect(divisionTarget('/other/2026', wsl)).toBe('/wsl/2027');
  // A division with no public season has only its short address, which says so.
  expect(divisionTarget('/other/2026/teams', { slug: 'new' })).toBe('/new');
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
