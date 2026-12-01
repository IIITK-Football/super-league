import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const tokens = read('../tokens.css').replace(/\/\*[\s\S]*?\*\//g, '');
const theme = tokens.slice(tokens.indexOf('@theme'), tokens.indexOf('\n}', tokens.indexOf('@theme')));
const vars = Object.fromEntries([...theme.matchAll(/(--color-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const resolve = (name) => {
  const value = vars[`--color-${name}`] ?? vars[name];
  expect(value, name).toBeDefined();
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(ref[1]) : value;
};
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('the colour set', () => {
  const COLOURED = ['accent', 'accent-hover', 'live', 'danger', 'card-yellow', 'fg-on-accent', 'division'];

  it('has only neutral greys apart from the accent, red and the yellow card', () => {
    const names = Object.keys(vars).map((name) => name.replace('--color-', '')).filter((name) => !COLOURED.includes(name));
    for (const name of names) {
      const [r, g, b] = channels(resolve(name === 'on-division' ? 'fg-on-chrome' : name));
      expect(Math.max(r, g, b) - Math.min(r, g, b), name).toBe(0);
    }
  });

  it('has one electric cyan accent, apart from the yellow card, and one red', () => {
    for (const name of ['accent', 'accent-hover']) {
      const [r, g, b] = channels(resolve(name));
      expect(b, name).toBeGreaterThan(g);
      expect(g, name).toBeGreaterThan(r);
    }
    expect(resolve('accent')).toBe('#00e5ff');
    expect(resolve('accent')).not.toBe(resolve('card-yellow'));
    expect(resolve('live')).toBe(resolve('danger'));
  });

  it('marks the selected division in the system red, apart from the cyan', () => {
    expect(resolve('division')).toBe(resolve('live'));
    expect(resolve('division')).not.toBe(resolve('accent'));
  });

  it('hovers with a faint neutral lift and a cyan line below', () => {
    const utility = tokens.slice(tokens.indexOf('@utility row-hover'), tokens.indexOf('@utility sl-root'));
    expect(utility).toContain('background-color: var(--color-surface-row-hover)');
    expect(utility).toContain('box-shadow: inset 0 -1px var(--color-accent)');
    expect(luminance(resolve('surface-row-hover'))).toBeGreaterThan(luminance(resolve('surface-card')));
  });

  const SURFACES = ['surface-page', 'surface-sheet', 'surface-footer', 'surface-card', 'surface-card-2', 'surface-hover', 'surface-row-hover'];
  it.each([
    ...SURFACES.flatMap((s) => [['fg', s, 4.5], ['fg-muted', s, 4.5], ['accent', s, 4.5]]),
    ...SURFACES.slice(0, 5).map((s) => ['fg-secondary', s, 4.5]),
    ['fg-on-chrome', 'surface-chrome', 4.5], ['fg-on-chrome', 'surface-chrome-hover', 4.5],
    ['fg-on-accent', 'accent', 4.5], ['fg-on-accent', 'accent-hover', 4.5], ['on-division', 'division', 4.5],
    ['live', 'surface-card', 3], ['live', 'surface-page', 3],
  ])('%s on %s reaches %s:1', (fg, bg, min) => {
    expect(contrast(resolve(fg), resolve(bg))).toBeGreaterThanOrEqual(min);
  });
});

it('is imported by the app stylesheet, loads its one face, and leaves Tailwind breakpoints and the sans face alone', () => {
  expect(read('../../index.css')).toContain('@import "./design/tokens.css";');
  expect(read('../../../index.html')).toContain('family=Archivo');
  expect(tokens).not.toMatch(/--font-sans|--breakpoint-(sm|md|lg|xl):/);
});
