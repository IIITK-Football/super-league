// Every stylesheet is bundled for the whole site, so a bare `nav` selector in one page's file hides or restyles the
// navigation everywhere (it hid it on sideways phones and small tablets).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('navigation styles', () => {
  it('are never applied to every nav element from a page stylesheet', () => {
    const root = join(import.meta.dirname, '..');
    const sheets = readdirSync(root, { recursive: true }).filter((file) => file.endsWith('.css'));
    expect(sheets.length).toBeGreaterThan(0);
    for (const file of sheets) {
      const css = readFileSync(join(root, file), 'utf8');
      const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').split('{').map((chunk) => chunk.split(/[};]/).pop())
        .flatMap((selectors) => selectors.split(',')).map((selector) => selector.trim()).filter((selector) => selector === 'nav');
      expect(bare, file).toEqual([]);
    }
  });
});
