// Group: frontend-components. Media buckets are reached through the Worker's bindings, never by a bucket host written in
// the frontend: the share-preview function builds its image URLs on the site's own origin.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('no media host in frontend code', () => {
  it('keeps the share-preview function free of a bucket host (its covers come from share_meta)', () => {
    const source = read('../../functions/_middleware.js');
    expect(source).not.toMatch(/r2\.dev|pub-[0-9a-f]{32}/);
    expect(source).not.toContain('/api/media/screenshot');
  });

  it('keeps the static page tags free of a bucket host (the function rewrites them with the site origin)', () => {
    expect(read('../../index.html')).not.toMatch(/r2\.dev|pub-[0-9a-f]{32}/);
  });
});
