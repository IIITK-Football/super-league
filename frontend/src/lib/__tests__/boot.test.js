// @vitest-environment jsdom
// Group: frontend-components. The boot screen from index.html: the division's logo this address opened with last
// time and an empty loading line; held for the home opening and taken over by it, let go by every other page (after
// its 400 ms once shown); and the logo remembered per address for the next visit.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../../../index.html?raw';
import { addressKey, bootProgress, claimBoot, holdBoot, peekBoot, releaseBoot, rememberLoadingLogo, settleBoot, stayFor } from '../boot';

const markup = html.match(/<div id="boot"[\s\S]*?<\/script>/)[0];
const boot = () => document.getElementById('boot');
const at = (ms) => vi.spyOn(performance, 'now').mockReturnValue(ms);

// Draw the boot screen as index.html does, running its inline script.
function draw() {
  document.body.innerHTML = markup.replace(/<script>[\s\S]*<\/script>/, '');
  // The page's own inline script, run as the browser would.
  new Function(markup.match(/<script>([\s\S]*)<\/script>/)[1])();
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => {
  releaseBoot();
  vi.runAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('boot screen', () => {
  it('shows the logo this address opened with last time, and only the line without one', () => {
    draw();
    expect(boot().querySelector('img')).toBeNull(); // no logo yet: the line alone, its place kept
    expect(boot().querySelector('[data-boot-logo]')).not.toBeNull();
    rememberLoadingLogo('/', 'https://media.example/divisions/harbor.png');
    rememberLoadingLogo('/ridge-cup/2026/', '/api/media/divisions/ridge.png');
    rememberLoadingLogo('/summit-trophy/2026', 'data:image/svg+xml;base64,PHN2Zy8+');
    draw();
    expect(boot().querySelector('img').getAttribute('src')).toBe('https://media.example/divisions/harbor.png');
    window.history.replaceState(null, '', '/ridge-cup/2026');
    draw();
    expect(boot().querySelector('img').getAttribute('src')).toBe('/api/media/divisions/ridge.png');
    window.history.replaceState(null, '', '/summit-trophy/2026');
    draw();
    expect(boot().querySelector('img').getAttribute('src')).toBe('data:image/svg+xml;base64,PHN2Zy8+');
  });

  it('ignores a stored address that is not a page or https URL', () => {
    window.localStorage.setItem('sl.loading-logo', JSON.stringify({ '/': '//elsewhere.example/x.png' }));
    draw();
    expect(boot().querySelector('img')).toBeNull();
    window.localStorage.setItem('sl.loading-logo', JSON.stringify({ '/': 'data:text/html;base64,PHNjcmlwdD4=' }));
    draw();
    expect(boot().querySelector('img')).toBeNull();
  });

  it('keeps one logo per address, the last twelve, and forgets an address whose division has none', () => {
    for (let i = 0; i < 14; i += 1) rememberLoadingLogo(`/d${i}/s`, `/logo/${i}.png`);
    const all = JSON.parse(window.localStorage.getItem('sl.loading-logo'));
    expect(Object.keys(all)).toHaveLength(12);
    expect(all['/d13/s']).toBe('/logo/13.png');
    expect(all['/d0/s']).toBeUndefined();
    rememberLoadingLogo('/d13/s/', null);
    expect(JSON.parse(window.localStorage.getItem('sl.loading-logo'))['/d13/s']).toBeUndefined();
    expect(addressKey('/')).toBe('/');
    expect(addressKey('/a/b///')).toBe('/a/b');
  });

  it('is let go after the first render by every page but the opening', () => {
    draw();
    at(100);
    settleBoot();
    expect(boot()).toBeNull(); // never shown yet: gone at once
  });

  it('once shown, stays its 400 ms, then fades out', () => {
    draw();
    at(450);
    releaseBoot();
    expect(boot().dataset.leaving).toBeUndefined();
    vi.advanceTimersByTime(250); // 700 ms into the visit
    expect(boot().dataset.leaving).toBe('true');
    vi.advanceTimersByTime(170);
    expect(boot()).toBeNull();
  });

  it('is held for the opening, which reads what it shows and takes it over without a fade', () => {
    rememberLoadingLogo('/', '/logo/harbor.png');
    draw();
    const img = boot().querySelector('img');
    Object.defineProperty(img, 'complete', { value: true });
    img.hidden = false;
    bootProgress(0.15);
    bootProgress(0.1); // never back
    at(900);
    holdBoot();
    settleBoot();
    expect(boot()).not.toBeNull();
    expect(peekBoot()).toEqual({ showing: true, progress: 0.15, logo: '/logo/harbor.png' });
    claimBoot();
    expect(boot()).toBeNull();
  });

  it('lets a hold nobody ends go after twenty seconds', () => {
    draw();
    at(900);
    holdBoot();
    vi.advanceTimersByTime(20000);
    vi.advanceTimersByTime(170);
    expect(boot()).toBeNull();
  });

  it('measures the 400 ms from when it was shown', () => {
    expect(stayFor(300, 200)).toBe(0);
    expect(stayFor(300, 500)).toBe(200);
    expect(stayFor(300, 900)).toBe(0);
  });
});
