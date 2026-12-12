// Shared fixture for the captain-request and teaming tests: a throw-away public division with a current season whose
// registration section is on and whose form is published, real verified accounts that register through
// submit_registration (so each confirmed applicant has a linked player and a private application), and handler calls
// with each person's own token. Everything runs against THIS repository's local Supabase stack.
import type { SupabaseClient } from '@supabase/supabase-js';
import { account, startFixture, type Roles } from '../roles/fixture';

export type Person = { id: string; token: string; db: SupabaseClient };
type Handlers = Record<string, Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const must = (r: { data: any; error: { message: string } | null }): any => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

export const answers = { phone: '9876543210', foot: 'left', positions: ['CDM'], jersey: 10 };
// Every applicant sends a complete card (owner, 2026-12-13), with a portrait uploaded for their own account.
export const fullCard = (userId: string) => ({
  rating: 70, style: 'Power Shot', stats: { Pace: 70, Shooting: 70, Passing: 70, Dribbling: 70, Defending: 70, Physicality: 70 },
  portrait: `https://media.example/players/pending/${userId}.png`,
});

export async function startWorld(tag: string) {
  const f: Roles = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  const slug = `${tag}-${Date.now().toString(36)}`;
  const dictator = await account(f, `${tag}-dictator`, ['dictator']);
  const division = must(await f.admin.from('divisions').insert({ slug, name: `World ${tag}`, visibility: 'public' }).select('id').single()).id as string;
  f.made.divisions.push(division);
  const season = async (s: string, status: string, current: boolean) =>
    must(await f.admin.from('seasons').insert({ division_id: division, slug: s, name: s, status, is_current: current, visibility: 'public' }).select('id').single()).id as string;
  const old = await season('2029', 'completed', false);
  const cur = await season('2030', 'registration', true);
  must(await f.admin.from('season_sections').upsert({ season_id: cur, section_key: 'registration', enabled: true }));
  const defaults = must(await dictator.db.rpc('registration_form_defaults'));
  must(await dictator.db.rpc('save_registration_form_draft', {
    p_season: cur, p_fields: { ...defaults.fields, hostel: { ...defaults.fields.hostel, mode: 'optional' } }, p_questions: [],
  }));
  must(await dictator.db.rpc('publish_registration_form', { p_season: cur }));
  const query = `?division=${slug}&season=2030`;
  const settings = async (values: Record<string, unknown>) => must(await dictator.db.rpc('save_registration_settings', { p_season: cur, p_settings: values }));
  await settings({ opens_at: new Date(Date.now() - 2 * 86400000).toISOString(), closes_at: new Date(Date.now() + 86400000).toISOString() });

  let roll = 0;
  const stamp = Date.now().toString(36);
  const person = (label: string, grants: string[] = []): Promise<Person> => account(f, `${tag}-${label}`, grants);
  // Registers the person for the current season; returns their player id.
  const register = async (p: Person, name: string) => {
    roll += 1;
    const done = must(await p.db.rpc('submit_registration', {
      p_season: cur, p_identity: { legal_name: name, roll_number: `2030${stamp}${String(roll).padStart(3, '0')}` },
      p_answers: answers, p_rules_version: null, p_card: fullCard(p.id),
    }));
    if (done.status !== 'confirmed') throw new Error(`${name} was not confirmed: ${JSON.stringify(done)}`);
    return must(await p.db.from('player_applications').select('player_id').eq('season_id', cur).eq('user_id', p.id).single()).player_id as string;
  };
  const team = async (name: string, short: string) => {
    const id = must(await f.admin.from('teams').insert({ name, short_name: short }).select('id').single()).id as string;
    f.made.teams.push(id);
    return id;
  };
  const entry = async (teamId: string, seasonId = cur) =>
    must(await f.admin.from('team_entries').insert({ team_id: teamId, season_id: seasonId }).select('id').single()).id as string;

  // Calls a handler of a module as `who` (null for a signed-out visitor).
  const call = async (handlers: Handlers, route: string, method: string, who: Person | null,
    opts: { path?: string; query?: string; body?: unknown; params?: Record<string, string> } = {}) => {
    const response = await handlers[route][method](new Request(`http://localhost/api${opts.path ?? '/x'}${opts.query ?? ''}`, {
      method, headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${who.token}` } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }), { params: Promise.resolve(opts.params ?? {}) });
    const text = await response.text();
    const json = text ? JSON.parse(text) : {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, message: json.message as string | undefined, data: json.data as any, text };
  };

  const cleanup = async () => {
    if (!f.admin) return;
    await f.admin.from('divisions').update({ visibility: 'hidden', archived_at: new Date().toISOString() }).eq('id', division);
    for (const id of f.users) {
      await f.admin.from('players').update({ user_id: null }).eq('user_id', id);
      await f.admin.auth.admin.deleteUser(id);
    }
  };

  return { f, admin: f.admin, anon: f.anon, dictator, division, seasons: { old, cur }, query, settings, person, register, team, entry, call, cleanup };
}
