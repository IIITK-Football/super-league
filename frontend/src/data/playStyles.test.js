// Group: frontend-components. Play-style icons are same-origin files served by the Worker from its bucket binding: no bucket
// host, and no build variable, is written anywhere in the frontend.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getPlayStyle, PLAY_STYLES, playStyleImageUrl } from './playStyles';

describe('play-style icons', () => {
  it('builds an encoded same-origin URL from the file name', () => {
    expect(playStyleImageUrl('aerial fortress.png')).toBe('/api/media/playstyles/aerial%20fortress.png');
    expect(getPlayStyle('rapid').imageUrl).toBe('/api/media/playstyles/rapid.png');
  });

  it('gives every catalog style an icon path', () => {
    for (const style of PLAY_STYLES) expect(style.imageUrl).toMatch(/^\/api\/media\/playstyles\/[^/]+\.png$/);
  });

  it('keeps every media host and icon variable out of the source', () => {
    const source = readFileSync(new URL('./playStyles.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/r2\.dev|pub-[0-9a-f]{32}|MEDIA_BASE|import\.meta\.env/);
  });
});
