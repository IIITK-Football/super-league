// Group: frontend-components. Sitewide consistency: the same control looks and works the same everywhere. Nothing in the
// app draws a native <select> or opens a browser dialog (confirm, alert), and a large FUT card is always drawn by the
// shared CardShowcase. The design gallery, the legacy World Cup archive and the controls' own internals are exempt.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');
const EXEMPT = [
  `pages${sep}design${sep}`, 'FifaPrediction', 'KnockoutBracket', 'WorldCup', `${sep}wc${sep}`,
  `components${sep}ui${sep}Menu.jsx`, `components${sep}ui${sep}Field.jsx`, `components${sep}players${sep}CardShowcase.jsx`, 'GoogleSignIn',
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : files(path);
    return /\.(jsx?|css)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}
const mine = (path) => !EXEMPT.some((part) => path.includes(part));

export function problems(text) {
  const found = [];
  if (/<select[\s>]/.test(text)) found.push('a native <select>: use Field with options, Menu or Choices');
  if (/window\.confirm|(?<![\w.])confirm\(\s*["'`]/.test(text)) found.push('a browser confirm: use useConfirm');
  if (/(?<![\w.])(window\.)?alert\(/.test(text)) found.push('a browser alert: use a Notice');
  if (/(?<![\w.])(window\.)?prompt\(/.test(text)) found.push('a browser prompt: use useConfirm with fields');
  for (const tag of text.match(/<FutCard\b[^>]*>/g) ?? []) {
    const size = tag.match(/\bsize=\{(\d+)\}/);
    if (!size || Number(size[1]) > 200) found.push('a large FUT card outside CardShowcase');
  }
  return found;
}

// Styling is the design system's utilities and tokens. The only stylesheets are the global ones and the legacy World
// Cup archive's own; no page or component brings a stylesheet or CSS module of its own.
const STYLESHEETS = ['index.css', join('design', 'tokens.css'), join('pages', 'FifaPrediction.css'), join('pages', 'KnockoutBracket.css'), join('components', 'bracket', 'MatchNode.css')];
const stylesheets = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : stylesheets(path);
  return name.endsWith('.css') ? [relative(SRC, path)] : [];
});

describe('sitewide consistency', () => {
  it('has no page or component stylesheet and no CSS module outside the World Cup archive', () => {
    const extra = stylesheets(SRC).filter((path) => !STYLESHEETS.includes(path));
    expect(extra).toEqual([]);
  });

  it('finds the patterns it forbids', () => {
    expect(problems('<select value="a"></select>')).toHaveLength(1);
    expect(problems('if (window.confirm("Sure?")) go();')).toHaveLength(1);
    expect(problems('alert("Saved")')).toHaveLength(1);
    expect(problems('<FutCard player={p} size={260} />')).toHaveLength(1);
    expect(problems('<FutCard player={p} />')).toHaveLength(1);
    expect(problems('<FutCard player={p} size={28} />')).toHaveLength(0);
    expect(problems('await confirm({ title })')).toHaveLength(0);
  });

  it('keeps native selects, browser dialogs and bare large cards out of the app', () => {
    const bad = files(SRC).filter(mine).flatMap((path) => problems(readFileSync(path, 'utf8')).map((why) => `${relative(SRC, path)}: ${why}`));
    expect(bad).toEqual([]);
  });
});
