// @vitest-environment jsdom
// Group: frontend-components. The World Cup archive is reached only by typing /wc: no menu or footer links to it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(`${globalThis.process.cwd()}/src/${path}`, 'utf8');

describe('the World Cup archive', () => {
  it('is linked from no menu, bar or footer', () => {
    for (const file of ['components/site/useSiteHeader.jsx', 'components/TopNavbar.jsx', 'components/ui/Footer.jsx', 'components/ui/RegionBar.jsx', 'components/site/WorkspaceShell.jsx']) {
      expect(read(file), file).not.toMatch(/(to=|href=|path: |navigate\(|item\()\s*['"`{]*\/wc['"`]|label: ['"]World Cup|>World Cup</);
    }
  });

  it('still has its own address', () => {
    expect(read('App.jsx')).toMatch(/path="\/wc"/);
  });
});
