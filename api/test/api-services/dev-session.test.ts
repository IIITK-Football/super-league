import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';

const { job } = vi.hoisted(() => ({ job: vi.fn() }));
vi.mock('../../src/lib/supabase/clients', async (load) => ({
  ...await load<typeof import('../../src/lib/supabase/clients')>(),
  jobClient: job,
}));

const app = createApp();
const post = (body: unknown, origin = 'http://localhost') => app.request('/api/dev/session', {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
function configure(environment: string, url: string, flag = '1') {
  vi.stubEnv('SL_ENVIRONMENT', environment);
  vi.stubEnv('SL_DEV_LOGIN', flag);
  vi.stubEnv('SUPABASE_URL', url);
}
afterEach(() => { vi.unstubAllEnvs(); job.mockReset(); });

describe('Test mode route boundary', () => {
  it.each([
    ['local', 'http://127.0.0.1:54321', ''],
    ['local', 'http://127.0.0.1:55321', '1'],
    ['production', 'https://obkxfepdpdufxawhzaen.supabase.co', '1'],
    ['staging', 'https://obkxfepdpdufxawhzaen.supabase.co', '1'],
    ['staging', 'https://yecozsiccsfwphlmxozt.supabase.co.example.com', '1'],
    ['preview', 'https://yecozsiccsfwphlmxozt.supabase.co', '1'],
  ])('returns empty 404s for %s %s %s', async (environment, url, flag) => {
    configure(environment, url, flag);
    for (const response of [await app.request('/api/dev/personas'), await post({ persona: 'dictator' })]) {
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('');
    }
    expect(job).not.toHaveBeenCalled();
  });

  it('checks the request and persona before touching Auth', async () => {
    configure('local', 'http://127.0.0.1:54321');
    expect((await post({ persona: 'dictator' }, 'https://example.test')).status).toBe(403);
    expect((await post({ persona: 'not-a-fixture' })).status).toBe(400);
    expect(job).not.toHaveBeenCalled();
  });

  it('refuses to mint for a missing or mismatched account', async () => {
    configure('staging', 'https://yecozsiccsfwphlmxozt.supabase.co');
    const generateLink = vi.fn();
    const getUserById = vi.fn().mockResolvedValueOnce({ data: { user: null }, error: new Error() })
      .mockResolvedValueOnce({ data: { user: { email: 'different@example.test' } }, error: null });
    job.mockReturnValue({ auth: { admin: { getUserById, generateLink } } });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await post({ persona: 'dictator' });
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(generateLink).not.toHaveBeenCalled();
  });
});
