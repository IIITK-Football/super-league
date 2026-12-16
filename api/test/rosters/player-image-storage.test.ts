// Group: rosters. Player portraits use shared binding-backed storage with a versioned key under the player, and
// an upload is refused (503, nothing stored) when the R2_PLAYERS binding or its public base is missing, or when the
// public base is a production host outside production.
import { afterEach, describe, expect, it } from 'vitest';
import { ImageError, portraitKey, readPortraitSource, uploadPortrait } from '../../src/lib/roster/playerImage';
import { bindBuckets, type Bucket } from '../../src/lib/storage';

const stored = new Map<string, unknown>();
const bucket: Bucket = { put: async (key, value) => { stored.set(key, value); return {}; }, delete: async (key) => { stored.delete(key); } };

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  stored.clear();
  bindBuckets({});
});
const configure = (base = 'https://pub-staging-players.r2.dev') => Object.assign(process.env, { SL_ENVIRONMENT: 'staging', MEDIA_BASE_PLAYERS: base });

describe('player portrait storage', () => {
  it('gives each upload a new key and preserves a confirmed cutout marker', () => {
    const first = portraitKey('p1', false);
    expect(first).toMatch(/^players\/p1\/[0-9a-f-]{36}\.png$/);
    expect(portraitKey('p1', false)).not.toBe(first);
    expect(portraitKey('u1', true, true)).toMatch(/^players\/pending\/u1\/[0-9a-f-]{36}-cutout\.png$/);
  });

  it('stores through the R2_PLAYERS binding and returns the public URL', async () => {
    bindBuckets({ R2_PLAYERS: bucket });
    configure();
    expect(await uploadPortrait('players/p1.png', Buffer.from([1]))).toBe('https://pub-staging-players.r2.dev/players/p1.png');
    expect([...stored.keys()]).toEqual(['players/p1.png']);
  });

  it('refuses without the binding, storing nothing', async () => {
    configure();
    await expect(uploadPortrait('players/p1.png', Buffer.from([1]))).rejects.toBeInstanceOf(ImageError);
    await expect(uploadPortrait('players/p1.png', Buffer.from([1]))).rejects.toMatchObject({ status: 503 });
  });

  it('refuses the production portrait host outside production, storing nothing', async () => {
    bindBuckets({ R2_PLAYERS: bucket });
    configure('https://pub-156b66d0ff7841bc9601620610a8ebd3.r2.dev');
    await expect(uploadPortrait('players/p1.png', Buffer.from([1]))).rejects.toMatchObject({ status: 503 });
    expect(stored.size).toBe(0);
  });
});

describe('saved portrait source', () => {
  it('serves only an image in the configured player bucket with private no-store headers', async () => {
    configure();
    const get = async (key: string) => key === 'players/pending/player.png' ? {
      body: new Response('pixels').body!, size: 6, version: 'exact-version', httpMetadata: { contentType: 'image/png' },
    } : null;
    bindBuckets({ R2_PLAYERS: { ...bucket, get } });
    const response = await readPortraitSource('https://pub-staging-players.r2.dev/players/pending/player.png');
    expect(await response?.text()).toBe('pixels');
    expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
    const review = await readPortraitSource('https://pub-staging-players.r2.dev/players/pending/player.png', true);
    expect(review?.headers.get('X-Portrait-Version')).toBe('exact-version');
    expect(await readPortraitSource('https://foreign.invalid/players/pending/player.png')).toBeNull();
    expect(await readPortraitSource('https://pub-staging-players.r2.dev/logos/player.png')).toBeNull();
  });
});
