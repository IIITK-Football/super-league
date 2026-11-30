// Group: divisions. The home page settings through their real handlers against THIS repository's local Supabase stack,
// and the home snapshot against the full table. Only the video bucket is stubbed: no media host is contacted.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

const VIDEO = 'https://video.test';
const files: Record<string, string> = {
  '/home-v1/master.m3u8': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv0/index.m3u8\n',
  '/home-v1/v0/index.m3u8': '#EXTM3U\n#EXTINF:30.0,\nchunk_000.ts\n#EXTINF:20.5,\nchunk_001.ts\n',
  '/home-v1/v0/chunk_000.ts': 'x',
  '/home-v3/master.m3u8': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="avc1.640032,mp4a.40.2"\nv0/index.m3u8\n',
};
const realFetch = globalThis.fetch;
let admin: SupabaseClient;
let anon: () => SupabaseClient;
const users: string[] = [];
const tokens: Record<string, string> = {};
const articles: string[] = [];

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, {
    SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret, MEDIA_BASE_VIDEO: VIDEO,
  });
  vi.stubGlobal('fetch', (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith(VIDEO)) return realFetch(input, init);
    const body = files[url.slice(VIDEO.length)];
    return Promise.resolve(new Response(body ?? null, { status: body === undefined ? 404 : 200 }));
  });
  ({ admin, anon } = clients(keys));
  for (const role of ['dictator', 'editor']) {
    const email = uniqueEmail(`home-${role}`);
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    users.push(data.user.id);
    await admin.from('user_roles').insert({ user_id: data.user.id, role });
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const verified = await anon().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
    if (verified.error) throw verified.error;
    tokens[role] = verified.data.session!.access_token;
  }
  for (const title of ['Home test older', 'Home test newer']) {
    const made = await admin.from('newsletter').insert({ title, summary: title, date: title.endsWith('newer') ? '2099-01-02' : '2099-01-01' }).select('id').single();
    if (made.error) throw made.error;
    articles.push(made.data.id);
  }
}, 60000);

afterAll(async () => {
  vi.unstubAllGlobals();
  if (!admin) return;
  await admin.from('home_carousel_items').delete().in('newsletter_id', articles);
  await admin.from('home_settings').update({ current_division_id: null, video_version: null, video_starts: [] }).eq('id', true);
  await admin.from('newsletter').delete().in('id', articles);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}, 60000);

const read = async () => (await (await (await import('../../app/api/home/settings/route')).GET()).json()).data;
async function save(role: string | null, body: unknown) {
  const { PUT } = await import('../../app/api/admin/home/route');
  const response = await PUT(new Request('http://localhost/api/admin/home', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}) }, body: JSON.stringify(body),
  }));
  return { status: response.status, message: (await response.json()).message as string | undefined };
}
const settings = (over: Record<string, unknown> = {}) => ({ current_division_id: null, video_version: null, video_starts: [], news_ids: [], ...over });

describe('home settings', () => {
  it('defaults to the built-in video and the latest articles', async () => {
    expect(await save('dictator', settings())).toMatchObject({ status: 200 });
    const data = await read();
    expect(data).toMatchObject({ currentDivision: null, video: null });
    expect(data.news[0].title).toBe('Home test newer');
  });

  it('refuses visitors and every role but the dictator, changing nothing', async () => {
    expect((await save(null, settings({ video_version: 1 }))).status).toBe(401);
    expect((await save('editor', settings({ video_version: 1 }))).status).toBe(403);
    expect((await read()).video).toBeNull();
  });

  it('publishes an uploaded video, the current division and the chosen news, and can undo it', async () => {
    const wsl = (await admin.from('divisions').select('id').eq('slug', 'wsl').single()).data!.id;
    const saved = await save('dictator', settings({ current_division_id: wsl, video_version: 1, video_starts: [20, 0, 40], news_ids: articles }));
    expect(saved).toMatchObject({ status: 200 });
    const data = await read();
    expect(data.currentDivision).toBe('wsl');
    expect(data.video).toEqual({ src: '/api/media/home-v1/master.m3u8', timestamps: [20, 0, 40] });
    expect(data.news.map((a: any) => a.title)).toEqual(['Home test older', 'Home test newer']);
    expect(await save('dictator', settings())).toMatchObject({ status: 200 });
    expect((await read()).video).toBeNull();
  });

  it('names what is wrong with an upload or a start time', async () => {
    const absent = await save('dictator', settings({ video_version: 2 }));
    expect(absent.status).toBe(400);
    expect(absent.message).toContain('home-v2/master.m3u8 was not found');
    const loud = await save('dictator', settings({ video_version: 3 }));
    expect(loud.status).toBe(400);
    expect(loud.message).toContain('home-v3 has sound');
    const late = await save('dictator', settings({ video_version: 1, video_starts: [0, 51] }));
    expect(late).toMatchObject({ status: 400 });
    expect(late.message).toContain('past the end of the video (50s)');
    expect((await read()).video).toBeNull();
  });

  it('tells the dictator the names the next upload must use', async () => {
    const { GET } = await import('../../app/api/admin/home/route');
    const res = await GET(new Request('http://localhost/api/admin/home', { headers: { Authorization: `Bearer ${tokens.dictator}` } }));
    expect((await res.json()).data.upload).toMatchObject({ bucket: 'intro', nextFolder: 'home-v1', nextVersion: 1 });
  });
});

describe('home standings snapshot', () => {
  it('is the top four of the full table in every public season, with completed and awarded results', async () => {
    const dashboard = (await import('../../app/api/home/dashboard/route')).GET;
    const standings = (await import('../../app/api/standings/route')).GET;
    const { data: seasons } = await anon().from('seasons').select('id, is_current, division:divisions(slug)').eq('is_current', true);
    let counted = 0;
    for (const season of seasons as any[]) {
      const query = `?division=${season.division.slug}&season=${season.id}`;
      const full = (await (await standings(new Request(`http://localhost/api/standings${query}`))).json()).data;
      const home = (await (await dashboard(new Request(`http://localhost/api/home/dashboard${query}`))).json()).data;
      const pick = (row: any) => [row.teamId, row.rank, row.stats.points, row.stats.goalDifference];
      expect(home.standings.map(pick)).toEqual(full.standings.slice(0, 4).map(pick));
      counted += full.bracketMatches.filter((m: any) => ['completed', 'forfeited'].includes(m.status)).length;
    }
    expect(counted).toBeGreaterThan(0);
  });
});
