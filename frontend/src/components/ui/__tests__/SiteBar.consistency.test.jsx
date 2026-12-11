// @vitest-environment jsdom
// Group: frontend-components. The top bar is one component: the public pages and every workspace build it from SiteBar, and nothing
// brings back the old row of division cells.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = `${globalThis.process.cwd()}/src`;
const read = (path) => readFileSync(join(src, path), 'utf8');
const walk = (dir) => readdirSync(join(src, dir)).flatMap((name) => {
  const path = `${dir}/${name}`;
  return statSync(join(src, path)).isDirectory() ? (name === '__tests__' ? [] : walk(path)) : [path];
});

describe('the one site bar', () => {
  it('is what the public header and the workspace shell render', () => {
    expect(read('components/site/useSiteHeader.jsx')).toMatch(/<SiteBar\b/);
    expect(read('components/site/WorkspaceShell.jsx')).toMatch(/<SiteBar\b/);
  });

  it('is the only header: no page writes its own, and the old RegionBar is gone', () => {
    for (const file of walk('.').filter((f) => /\.jsx?$/.test(f))) {
      expect(read(file), file).not.toMatch(/RegionBar/);
      if (!/components\/ui\/SiteBar\.jsx$/.test(file)) expect(read(file), file).not.toMatch(/<header className=\{?['"`]?[^>]*border-fg-on-chrome/);
    }
  });

  it('draws its lines only in the bar: no other file borders in the chrome lettering colour', () => {
    for (const file of walk('.').filter((f) => /\\.jsx?$/.test(f) && !/SiteBar\\.jsx$/.test(f))) expect(read(file), file).not.toMatch(/border-(?:[lrtb]-)?fg-on-chrome/);
  });

  it('puts the dictator\'s division in the same drop-down as the public one', () => {
    expect(read('components/admin/kit/scope.jsx')).toMatch(/<DivisionPicker\b/);
    expect(read('components/site/useSiteHeader.jsx')).toMatch(/<DivisionPicker\b/);
  });
});
