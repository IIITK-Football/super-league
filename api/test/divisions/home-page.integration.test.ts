// Group: divisions. The home page settings through their real handlers against THIS repository's local Supabase stack,
// and the home snapshot against the full table. Only the video bucket is stubbed: no media host is contacted.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bindBuckets } from '../../src/lib/storage';
import { leagueTable } from '../../src/lib/standings';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

const files: Record<string, string> = {
  'home-v1/master.m3u8': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv0/index.m3u8\n',
  'home-v1/v0/index.m3u8': '#EXTM3U\n#EXTINF:30.0,\nchunk_000.ts\n#EXTINF:20.5,\nchunk_001.ts\n',
  'home-v1/v0/chunk_000.ts': 'x',
  'home-v3/master.m3u8': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="avc1.640032,mp4a.40.2"\nv0/index.m3u8\n',
};
// The video bucket binding, held in memory: the only place the home video is read from.
const videoBucket = {
  head: async (key: string) => (key in files ? { size: files[key].length } : null),
  get: async (key: string) => (key in files ? { size: files[key].length, body: new Response(files[key]).body! } : null),
};
let admin: SupabaseClient;
let anon: () => SupabaseClient;
const users: string[] = [];
const tokens: Record<string, string> = {};
const articles: string[] = [];
let settingsBefore: { current_division_id: string | null; video_version: number | null; video_starts: number[] } = { current_division_id: null, video_version: null, video_starts: [] };

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, {
    SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret,
  });
  bindBuckets({ R2_OLD_VIDEO: videoBucket });
  ({ admin, anon } = clients(keys));
  const before = (await admin.from('home_settings').select('current_division_id, video_version, video_starts').eq('id', true).single()).data;
  settingsBefore = { current_division_id: before?.current_division_id ?? null, video_version: before?.video_version ?? null, video_starts: before?.video_starts ?? [] };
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
  bindBuckets({});
  if (!admin) return;
  await admin.from('home_carousel_items').delete().in('newsletter_id', articles);
  // Put back what was there (a developer's local home video), not a blank row.
  await admin.from('home_settings').update(settingsBefore).eq('id', true);
  await admin.from('newsletter').delete().in('id', articles);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}, 60000);

const read = async () => (await (await (await import('../../src/handlers/home-settings')).GET()).json()).data;
async function save(role: string | null, body: unknown) {
  const { PUT } = await import('../../src/handlers/admin-home');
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
    const wsl = (await admin.from('divisions').select('id').eq('slug', 'ridge-cup').single()).data!.id;
    const saved = await save('dictator', settings({ current_division_id: wsl, video_version: 1, video_starts: [20, 0, 40], news_ids: articles }));
    expect(saved).toMatchObject({ status: 200 });
    const data = await read();
    expect(data.currentDivision).toBe('ridge-cup');
    expect(data.video).toEqual({ src: '/api/media/home-v1/master.m3u8', timestamps: [20, 0, 40] });
    // With the video bucket's own domain configured, the footage comes from there instead of through the Worker.
    process.env.MEDIA_BASE_VIDEO = 'https://video.example.test';
    expect((await read()).video.src).toBe('https://video.example.test/video/home-v1/master.m3u8');
    delete process.env.MEDIA_BASE_VIDEO;
    expect(data.news.map((a: any) => a.title)).toEqual(['Home test older', 'Home test newer']);
    expect(await save('dictator', settings())).toMatchObject({ status: 200 });
    expect((await read()).video).toBeNull();
  });

  it('never opens the home page on a division reachable only by its registration link', async () => {
    const made = await admin.from('divisions').insert({ slug: `home-link-${Date.now().toString(36)}`, name: 'Home link test', visibility: 'public', sort_order: 10000 }).select('id').single();
    if (made.error) throw made.error;
    try {
      expect(await save('dictator', settings({ current_division_id: made.data.id }))).toMatchObject({ status: 200 });
      // Chosen while public, then switched to link mode: the home page falls back to the first public division.
      const hidden = await admin.from('divisions').update({ visibility: 'registration' }).eq('id', made.data.id).select('visibility').single();
      expect(hidden.error).toBeNull();
      expect(hidden.data?.visibility).toBe('registration');
      expect((await read()).currentDivision).toBeNull();
    } finally {
      await save('dictator', settings());
      const removed = await admin.from('divisions').delete().eq('id', made.data.id).select('id');
      expect(removed.error).toBeNull();
      expect(removed.data).toEqual([{ id: made.data.id }]);
    }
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
    const { GET } = await import('../../src/handlers/admin-home');
    const res = await GET(new Request('http://localhost/api/admin/home', { headers: { Authorization: `Bearer ${tokens.dictator}` } }));
    expect((await res.json()).data.upload).toMatchObject({ bucket: 'sl-local-media-video', nextFolder: 'home-v1', nextVersion: 1 });
  });
});

describe('home standings snapshot', () => {
  it('is the top four of the full table in every public season, with completed and awarded results', async () => {
    const dashboard = (await import('../../src/handlers/home-dashboard')).GET;
    const standings = (await import('../../src/handlers/standings')).GET;
    const { data: seasons } = await anon().from('seasons').select('id, is_current, division:divisions(slug)').eq('is_current', true);
    let counted = 0;
    let shootouts = 0;
    for (const season of seasons as any[]) {
      const query = `?division=${season.division.slug}&season=${season.id}`;
      const full = (await (await standings(new Request(`http://localhost/api/standings${query}`))).json()).data;
      const home = (await (await dashboard(new Request(`http://localhost/api/home/dashboard${query}`))).json()).data;
      const pick = (row: any) => [row.teamId, row.rank, row.stats.points, row.stats.goalDifference];
      expect(home.standings.map(pick)).toEqual(full.standings.slice(0, 4).map(pick));
      counted += full.bracketMatches.filter((m: any) => ['completed', 'forfeited'].includes(m.status)).length;
      if (season.division.slug === 'ridge-cup') {
        const shootout = full.bracketMatches.find((match: any) => match.status === 'completed'
          && match.home_score === match.away_score && match.home_penalties != null
          && match.away_penalties != null && match.home_penalties !== match.away_penalties);
        expect(shootout).toBeDefined();
        const winner = shootout.home_penalties > shootout.away_penalties ? shootout.home_team_id : shootout.away_team_id;
        const teams = full.standings.map((row: any) => ({ id: row.teamId, name: row.teamName, logo_url: row.logoUrl }));
        const before = leagueTable(teams, full.bracketMatches.filter((match: any) => match.id !== shootout.id));
        expect(full.standings.find((row: any) => row.teamId === winner).stats.points)
          .toBe(before.find((row) => row.teamId === winner)!.stats.points + 3);
        shootouts += 1;
      }
    }
    expect(counted).toBeGreaterThan(0);
    expect(shootouts).toBeGreaterThan(0);
  });
});
