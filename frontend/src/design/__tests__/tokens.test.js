import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FONTS, PALETTES, SHAPES } from '../options';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('tokens.css');
const palettes = read('palettes.css');
const declarations = (css) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const blocks = [...palettes.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), vars: declarations(body) }));
const ramps = blocks[0].vars;
const aliases = declarations(tokens.slice(tokens.indexOf('@theme'), tokens.indexOf('\n}', tokens.indexOf('@theme'))));
const paletteVars = (key) => ({ ...ramps, ...aliases, ...blocks.find((b) => b.selector.includes(`data-palette="${key}"`)).vars });

const resolve = (vars, name) => {
  const value = vars[name];
  expect(value, name).toBeDefined();
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(vars, ref[1]) : value;
};
const oklch = (value) => value.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/).slice(1).map(Number);
const luminance = (value) => {
  const [L, C, H] = oklch(value);
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const [r, g, blue] = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, c)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const rampNames = [...new Set(Object.keys(ramps).map((k) => k.match(/^--ramp-(.+)-\d00$/)?.[1]).filter(Boolean))];

describe('ramps', () => {
  it.each(rampNames)('%s has nine shades from light to dark, with no blue or orange', (name) => {
    const shades = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((s) => oklch(resolve(ramps, `--ramp-${name}-${s}`)));
    shades.slice(1).forEach(([L], i) => expect(L).toBeLessThan(shades[i][0]));
    for (const [, C, H] of shades) if (C > 0.05) expect((H > 35 && H < 75) || (H > 195 && H < 285), `${name} hue ${H}`).toBe(false);
    expect(shades.at(-1)[0], 'never black').toBeGreaterThan(0.1);
  });
});

// [foreground alias, background alias, minimum ratio]
const SURFACES = ['page', 'sheet', 'section', 'card', 'card-2', 'hover', 'input'];
const PAIRS = [
  ...SURFACES.flatMap((s) => ['fg', 'fg-muted', 'accent-text'].map((fg) => [fg, `surface-${s}`, 4.5])),
  ...['page', 'sheet', 'section', 'card', 'card-2'].map((s) => ['fg-secondary', `surface-${s}`, 4.5]),
  ...['success', 'danger', 'highlight'].flatMap((fg) => [[fg, 'surface-card', 4.5], [fg, 'surface-page', 4.5]]),
  ...['success', 'danger', 'warning', 'highlight', 'live', 'accent'].map((job) => [`${job}-fg`, `${job}-bg`, 4.5]),
  ['fg', 'surface-row-hover', 4.5], ['fg-muted', 'surface-row-hover', 4.5],
  ['fg-on-chrome', 'surface-chrome', 4.5], ['fg-on-chrome', 'surface-chrome-hover', 4.5],
  ['fg-on-accent', 'accent', 4.5], ['fg-on-accent', 'accent-hover', 3],
  ['fg-on-chrome', 'highlight-fill', 4.5], ['fg-on-chrome', 'highlight', 4.5], ['fg', 'division', 4.5],
  ['live', 'surface-card', 3], ['live', 'surface-page', 3], ['accent-text', 'surface-card', 3],
];

describe.each(PALETTES)('palette $key', ({ key }) => {
  const vars = paletteVars(key);
  it.each(PAIRS)('%s on %s reaches %s:1', (fg, bg, min) => {
    expect(contrast(resolve(vars, `--color-${fg}`), resolve(vars, `--color-${bg}`))).toBeGreaterThanOrEqual(min);
  });

  it('uses at least four colours besides the greys', () => {
    const used = new Set(['primary', 'success', 'danger', 'warning', 'highlight', 'live'].map((job) => vars[`--sl-${job}-500`]));
    expect(used.size).toBeGreaterThanOrEqual(4);
  });
});

it('has a block for every font and shape other than the default', () => {
  for (const [kind, options] of [['font', FONTS], ['shape', SHAPES]]) {
    for (const { key } of options.slice(1)) expect(tokens).toContain(`:root[data-${kind}="${key}"]`);
  }
});

it('defines colour aliases from palette jobs only, so a palette changes them all', () => {
  for (const [name, value] of Object.entries(aliases).filter(([k]) => k.startsWith('--color-'))) {
    expect(value, name).toMatch(/^var\(--(sl|ramp)-[\w-]+\)$/);
  }
});

it('is imported by the app stylesheet without replacing Tailwind breakpoints or the sans face', () => {
  expect(readFileSync(new URL('../../index.css', import.meta.url), 'utf8')).toContain('@import "./design/tokens.css";');
  expect(tokens).not.toMatch(/--font-sans|--breakpoint-(sm|md|lg|xl):/);
});
