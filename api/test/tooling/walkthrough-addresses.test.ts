// Group: tooling. The browser walkthroughs drive the app by its real addresses. The captain's Team builder is gone
// (it is "Your team" at /captain), so no walkthrough may open the retired addresses, which would only redirect.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '../../../scripts/ui-walkthrough');

describe('ui walkthrough addresses', () => {
  it('open the captain workspace, not the retired team-builder addresses', () => {
    const stale = readdirSync(dir)
      .filter((name) => name.endsWith('.mjs'))
      .filter((name) => readFileSync(join(dir, name), 'utf8').includes('/team-builder'));
    expect(stale).toEqual([]);
  });
});
