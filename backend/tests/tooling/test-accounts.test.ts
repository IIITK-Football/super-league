// Group: tooling. The test-account passwords go only to the local stack or the verified staging project, are never the
// same twice, and cover every role.
import { describe, expect, it } from 'vitest';
import { ACCOUNTS, newPassword, target } from '../../../scripts/test-accounts.mjs';

describe('test accounts', () => {
  it('writes only to this local stack or to staging', () => {
    expect(target('local', { status: { API_URL: 'http://127.0.0.1:54321', SECRET_KEY: 'k' } })).toEqual({ url: 'http://127.0.0.1:54321', key: 'k' });
    expect(() => target('local', { status: { API_URL: 'http://127.0.0.1:55321', SECRET_KEY: 'k' } })).toThrow(/refusing/);
    const staging = { SUPABASE_URL: 'https://yecozsiccsfwphlmxozt.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', ALLOW_REMOTE_SUPABASE: 'true' };
    expect(target('staging', { stagingEnv: staging })).toEqual({ url: staging.SUPABASE_URL, key: 'sb_secret_x' });
    expect(() => target('staging', { stagingEnv: { ...staging, SUPABASE_URL: 'https://obkxfepdpdufxawhzaen.supabase.co' } })).toThrow(/refusing/);
    expect(() => target('production', {})).toThrow(/usage/);
  });

  it('gives each role an account and a new password every time', () => {
    for (const role of ['dictator', 'captain', 'scorer', 'editor']) expect(ACCOUNTS.some((a) => a.roles.join() === role), role).toBe(true);
    expect(ACCOUNTS.some((a) => a.roles.length === 0)).toBe(true);
    const made = new Set(Array.from({ length: 50 }, newPassword));
    expect(made.size).toBe(50);
    for (const password of made) expect(password).toMatch(/^Sl-[\w-]{12}-7a$/);
  });
});
