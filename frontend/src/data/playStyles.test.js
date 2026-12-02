// Group: frontend-components. Play-style icons come from per-environment configuration: a valid public base builds the
// icon URLs, a missing or invalid one gives none (never a broken image), and no media host is written in the source.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPlayStyle, playStyleImageUrl, playStylesBase } from './playStyles';

afterEach(() => vi.unstubAllEnvs());

describe('play-style icon base', () => {
  it('accepts an https base, or a local http one, and trims trailing slashes', () => {
    expect(playStylesBase('https://icons.example.test//')).toBe('https://icons.example.test');
    expect(playStylesBase('http://127.0.0.1:5173/api/local-media/playstyles')).toBe('http://127.0.0.1:5173/api/local-media/playstyles');
  });

  it.each([undefined, '', '   ', 'not a url', 'http://icons.example.test', 'javascript:alert(1)'])('has no base for %j', (value) => {
    expect(playStylesBase(value)).toBeNull();
  });

  it('builds an encoded icon URL, or none without a base', () => {
    expect(playStyleImageUrl('aerial fortress.png', 'https://icons.example.test')).toBe('https://icons.example.test/aerial%20fortress.png');
    expect(playStyleImageUrl('rapid.png', null)).toBeNull();
  });

  it('reads the build variable when a style is looked up', () => {
    vi.stubEnv('VITE_MEDIA_BASE_PLAYSTYLES', 'https://icons.example.test');
    expect(getPlayStyle('rapid').imageUrl).toBe('https://icons.example.test/rapid.png');
    vi.stubEnv('VITE_MEDIA_BASE_PLAYSTYLES', '');
    expect(getPlayStyle('rapid').imageUrl).toBeNull();
  });

  it('keeps every media host out of the source', () => {
    expect(readFileSync(new URL('./playStyles.js', import.meta.url), 'utf8')).not.toMatch(/r2\.dev|pub-[0-9a-f]{32}/);
  });
});
