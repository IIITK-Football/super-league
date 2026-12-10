// Group: tooling. The synthetic media fixtures: the plan covers the app's exact video layout, writes only to the
// environment's own sl-* buckets, draws valid deterministic images, and carries no production host.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { VIDEO_FILES } from '../../src/lib/homeVideo';
import { assertBucket, fixturePlan, makePng, PAGE_IMAGES, playStyleFiles } from '../../../scripts/media-fixtures.mjs';

describe('fixture plan', () => {
  it('local: the app\'s whole video layout in the local intro bucket, plus images in sl-local buckets only', () => {
    const plan = fixturePlan('local') as { bucket: string; key: string; type: string }[];
    for (const file of VIDEO_FILES) expect(plan, file).toContainEqual(expect.objectContaining({ bucket: 'sl-local-media-video', key: `video/home-v4/${file}` }));
    for (const page of PAGE_IMAGES) expect(plan).toContainEqual(expect.objectContaining({ bucket: 'sl-local-media-screenshots', key: `screenshots/${page}.png` }));
    expect(plan.every((item) => item.bucket.startsWith('sl-local-'))).toBe(true);
    expect(plan.some((item) => item.bucket === 'sl-local-media-playstyles')).toBe(true);
    expect(plan.find((item) => item.key.endsWith('.m3u8'))?.type).toBe('application/vnd.apple.mpegurl');
    expect(plan.find((item) => item.key.endsWith('.ts'))?.type).toBe('video/mp2t');
  });

  it('staging: a new video folder and share images in the staging intro and screenshot buckets only', () => {
    const plan = fixturePlan('staging') as { bucket: string; key: string }[];
    expect(new Set(plan.map((item) => item.bucket))).toEqual(new Set(['sl-staging-media-video', 'sl-staging-media-screenshots']));
    for (const file of VIDEO_FILES) expect(plan).toContainEqual(expect.objectContaining({ bucket: 'sl-staging-media-video', key: `video/home-v4/${file}` }));
    expect(plan.some((item) => item.key.startsWith('video/home-v1/'))).toBe(false);
  });

  it('refuses a plan for any other target', () => {
    expect(() => fixturePlan('production')).toThrow(/local or staging/);
  });
});

describe('bucket guard', () => {
  it.each([
    ['local', 'intro'], ['local', 'backup'], ['local', 'news-images'], ['local', 'sl-staging-intro'], ['local', 'sl-local-backup'],
    ['staging', 'intro'], ['staging', 'backup'], ['staging', 'sl-local-intro'], ['staging', 'sl-staging-backup'], ['staging', '../sl-staging-intro'],
  ])('%s refuses %s', (target, bucket) => {
    expect(() => assertBucket(target, bucket)).toThrow(/refus/i);
  });

  it('allows an environment\'s own buckets', () => {
    expect(() => assertBucket('local', 'sl-local-media-video')).not.toThrow();
    expect(() => assertBucket('staging', 'sl-staging-media-screenshots')).not.toThrow();
  });
});

describe('drawn images', () => {
  it('are valid PNGs of the requested size, deterministic, and different by style', () => {
    const a = makePng(64, 32, 'stripes', 1) as Buffer;
    expect(a.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([a.readUInt32BE(16), a.readUInt32BE(20)]).toEqual([64, 32]);
    expect(makePng(64, 32, 'stripes', 1).equals(a)).toBe(true);
    expect(makePng(64, 32, 'rings', 1).equals(a)).toBe(false);
    expect(makePng(64, 32, 'stripes', 2).equals(a)).toBe(false);
  });

  it('carry a full RGB raster', () => {
    const buffer = makePng(10, 6, 'dots', 3) as Buffer;
    const idat = buffer.indexOf('IDAT');
    const length = buffer.readUInt32BE(idat - 4);
    expect(inflateSync(buffer.subarray(idat + 4, idat + 4 + length)).length).toBe(6 * (1 + 10 * 3));
  });

  it('lists the play-style icon files from the catalog', () => {
    const files = playStyleFiles() as string[];
    expect(files.length).toBeGreaterThan(30);
    expect(files).toContain('powershot.png');
  });
});

describe('source', () => {
  it('names no production host or bucket', () => {
    const source = readFileSync(resolve(__dirname, '../../../scripts/media-fixtures.mjs'), 'utf8');
    expect(source).not.toMatch(/r2\.dev|pub-[0-9a-f]{32}/);
    expect(source).not.toMatch(/--remote[\s\S]{0,40}production/i);
  });
});
