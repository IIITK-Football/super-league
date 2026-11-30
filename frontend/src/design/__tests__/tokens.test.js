import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IDENTITIES } from '../identities';

const css = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8');
const declarations = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const blockAfter = (selector) => {
  const start = css.indexOf(selector);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
};
const base = declarations(blockAfter('@theme'));
const identity = (key) => (key === 'a' ? base : { ...base, ...declarations(blockAfter(`:root[data-identity="${key}"]`)) });
const resolve = (vars, name) => {
  const ref = vars[name].match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(vars, ref[1]) : vars[name];
};
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [foreground alias, background alias, minimum ratio]
const PAIRS = [
  ...['page', 'sheet', 'card', 'card-2', 'section', 'hover'].flatMap((s) => [
    ['fg', `surface-${s}`, 4.5], ['fg-secondary', `surface-${s}`, 4.5], ['fg-muted', `surface-${s}`, 4.5], ['accent', `surface-${s}`, 4.5],
  ]),
  ['fg', 'surface-input', 4.5], ['fg-muted', 'surface-input', 4.5],
  ['fg-on-chrome', 'surface-chrome', 4.5], ['fg-on-chrome', 'surface-chrome-hover', 4.5],
  ['fg-on-accent', 'accent', 4.5], ['fg-on-accent', 'accent-hover', 4.5],
  ['fg', 'division', 4.5],
  ['live', 'surface-card', 3], ['live', 'surface-page', 3],
];

describe.each(IDENTITIES)('identity $key', ({ key }) => {
  const vars = identity(key);
  it.each(PAIRS)('%s on %s reaches %s:1', (fg, bg, min) => {
    expect(contrast(resolve(vars, `--color-${fg}`), resolve(vars, `--color-${bg}`))).toBeGreaterThanOrEqual(min);
  });
});

it('defines aliases from the palette only, so an identity changes them all', () => {
  const aliases = Object.entries(base).filter(([k]) => k.startsWith('--color-') && !k.startsWith('--color-sl-'));
  for (const [name, value] of aliases) expect(value, name).toMatch(/^var\(--color-sl-[\w-]+\)$/);
});

it('is imported by the app stylesheet without replacing Tailwind breakpoints or the sans face', () => {
  expect(readFileSync(new URL('../../index.css', import.meta.url), 'utf8')).toContain('@import "./design/tokens.css";');
  expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/--font-sans|--breakpoint-(sm|md|lg|xl):/);
});
