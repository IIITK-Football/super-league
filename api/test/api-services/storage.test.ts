// Group: api-services. Media storage through R2 bindings fails closed: a missing binding or public base is refused,
// production media hosts are refused as public bases outside production, and keys come from the owning record.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { bindBuckets, keys, PRODUCTION_MEDIA_HOSTS, StorageError, storageFor } from '../../src/lib/storage';
import { memoryBucket } from './memory-bucket';

const staging = { SL_ENVIRONMENT: 'staging', MEDIA_BASE_PLAYERS: 'https://pub-staging.r2.dev/' };
afterEach(() => bindBuckets({}));

describe('media storage through bindings', () => {
  it('stores through the bound bucket and builds the public URL from the server key', async () => {
    const { bucket, objects } = memoryBucket();
    bindBuckets({ R2_PLAYERS: bucket });
    const s = storageFor('players', staging);
    await s.put(keys.player('abc'), new Uint8Array([1, 2]), 'image/png');
    expect(objects.get('players/abc.png')?.contentType).toBe('image/png');
    expect(s.publicUrl(keys.player('abc'))).toBe('https://pub-staging.r2.dev/players/abc.png');
    await s.delete('players/abc.png');
    expect(objects.size).toBe(0);
  });

  it('refuses when the binding is missing, whatever the configuration', () => {
    expect(() => storageFor('players', staging)).toThrow(/R2_PLAYERS binding is missing/);
  });

  it('ignores a binding that is not a bucket', () => {
    bindBuckets({ R2_PLAYERS: 'sl-staging-player-images' });
    expect(() => storageFor('players', staging)).toThrow(StorageError);
  });

  it('refuses a missing or invalid public base', () => {
    bindBuckets({ R2_PLAYERS: memoryBucket().bucket });
    expect(() => storageFor('players', { SL_ENVIRONMENT: 'staging' })).toThrow(/MEDIA_BASE_PLAYERS is not set/);
    expect(() => storageFor('players', { SL_ENVIRONMENT: 'staging', MEDIA_BASE_PLAYERS: 'not a url' })).toThrow(/not a URL/);
  });

  it.each(PRODUCTION_MEDIA_HOSTS)('refuses production host %s as a public base outside production', (host) => {
    bindBuckets({ R2_PLAYERS: memoryBucket().bucket });
    expect(() => storageFor('players', { SL_ENVIRONMENT: 'staging', MEDIA_BASE_PLAYERS: `https://${host}` })).toThrow(/production media host/);
    expect(() => storageFor('players', { MEDIA_BASE_PLAYERS: `https://${host}` })).toThrow(/production media host/);
  });

  it('allows production hosts only in production', () => {
    bindBuckets({ R2_LOGOS: memoryBucket().bucket });
    expect(storageFor('logos', { SL_ENVIRONMENT: 'production', MEDIA_BASE_LOGOS: `https://${PRODUCTION_MEDIA_HOSTS[0]}` }).publicUrl('a')).toContain(PRODUCTION_MEDIA_HOSTS[0]);
  });

  it('generates keys from records and fixed types, never from a filename', () => {
    expect(keys.teamLogo('t1')).toBe('teams/t1/logo.png');
    expect(keys.newsImage('n1', 'image/jpeg')).toBe('news/n1.jpg');
    expect(() => keys.newsImage('n1', 'text/html')).toThrow(/PNG, JPEG, WebP or GIF/);
  });

  it('builds a division logo key per upload, and recognises only its own bucket\'s addresses', () => {
    expect(keys.divisionLogo('d1', 'abc')).toBe('divisions/d1/abc.png');
    bindBuckets({ R2_LOGOS: memoryBucket().bucket });
    const s = storageFor('logos', { SL_ENVIRONMENT: 'staging', MEDIA_BASE_LOGOS: 'https://pub-logos.r2.dev/' });
    expect(s.keyFromUrl(s.publicUrl('divisions/d1/abc.png'))).toBe('divisions/d1/abc.png');
    expect(s.keyFromUrl(`${s.publicUrl('divisions/d1/abc.png')}?v=1`)).toBe('divisions/d1/abc.png');
    expect(s.keyFromUrl('https://elsewhere.example.test/divisions/d1/abc.png')).toBeNull();
    expect(s.keyFromUrl('https://pub-logos.r2.dev.evil.test/x.png')).toBeNull();
  });

  it('never lets a client filename into a key', () => {
    // Keys take a record id (or a generated one) and a fixed type; there is no parameter for a filename to arrive in.
    for (const key of [keys.player('p1'), keys.teamLogo('t1'), keys.newsImage('n1', 'image/png')]) {
      expect(key).toMatch(/^(players\/[\w-]+\.png|teams\/[\w-]+\/logo\.png|news\/[\w-]+\.(png|jpg|webp|gif))$/);
    }
    expect(keys.player.length).toBe(1);
    expect(keys.teamLogo.length).toBe(1);
    expect(keys.newsImage.length).toBe(2);
  });

  it('has no read path to a public video host', async () => {
    const storage = await import('../../src/lib/storage');
    expect('videoBase' in storage).toBe(false);
  });
});

describe('media hosts are configuration, not code', () => {
  it('limits the video CDN setting to the home response, Worker configuration and staging deploy guard', () => {
    const files = execFileSync('git', ['grep', '-l', 'MEDIA_BASE_VIDEO', '--', 'api/src', 'api/scripts', 'api/wrangler.jsonc'], {
      cwd: fileURLToPath(new URL('../../../', import.meta.url)),
      encoding: 'utf8',
    }).trim().split('\n');
    expect(files).toEqual(['api/scripts/deploy-production.mjs', 'api/scripts/deploy-staging.mjs', 'api/src/handlers/home-settings.ts', 'api/wrangler.jsonc']);
  });
});
