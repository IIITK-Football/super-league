// Group: rosters. Captain applications through the real handlers against THIS repository's local Supabase stack:
// confirmed applicants ask to captain a returning or a new team; a dictator approves a short list in one action with a
// result per row (returning and new teams, a team already captained held for review, the team limit refusing one); a
// retry leaves one result; wrong teams, unconfirmed applicants, a closed window, switched-off applications and every
// caller who is not a dictator are refused; a rejection leaves the player's registration untouched.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, startWorld, type Person } from './registration-world';

let w: Awaited<ReturnType<typeof startWorld>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let requests: any;
const people: Record<string, Person> = {};
const players: Record<string, string> = {};
const teams: Record<string, string> = {};
let bluesNow = '';

const mine = (who: Person | null, method: string, body?: unknown) =>
  w.call(requests, 'captainRequestMine', method, who, { path: '/registration/captain', query: w.query, body });
const admin = (route: string, method: string, who: Person | null, body?: unknown) =>
  w.call(requests, route, method, who, { body, params: { id: w.seasons.cur } });
const entriesNow = async () => (must(await w.admin.from('team_entries').select('id').eq('season_id', w.seasons.cur)) as unknown[]).length;
const requestOf = async (who: string) => must(await w.admin.from('captain_requests').select('id, status, reason, team_entry_id').eq('user_id', people[who].id).single());

beforeAll(async () => {
  w = await startWorld('capreq');
  requests = await import('../../src/captainRequests');
  for (const label of ['ann', 'ben', 'cat', 'dan', 'eve', 'fay']) {
    people[label] = await w.person(label);
    players[label] = await w.register(people[label], `${label[0].toUpperCase()}${label.slice(1)} Tester`);
  }
  people.captain = await w.person('captain');
  people.scorer = await w.person('scorer', ['scorer']);
  people.normal = await w.person('normal');
  // Eve withdraws, so her registration is no longer confirmed.
  must(await people.eve.db.rpc('withdraw_registration', { p_season: w.seasons.cur }));

  // Last season: Ann played for the Reds, Cat for the Blues. This season the Blues are already entered with a captain.
  teams.reds = await w.team(`Capreq Reds ${Date.now()}`, 'RED');
  teams.blues = await w.team(`Capreq Blues ${Date.now()}`, 'BLU');
  const redsOld = await w.entry(teams.reds, w.seasons.old);
  const bluesOld = await w.entry(teams.blues, w.seasons.old);
  must(await w.admin.from('roster_memberships').insert([
    { player_id: players.ann, team_entry_id: redsOld, season_id: w.seasons.old },
    { player_id: players.cat, team_entry_id: bluesOld, season_id: w.seasons.old },
  ]));
  bluesNow = await w.entry(teams.blues);
  must(await w.dictator.db.rpc('assign_captain', { p_entry: bluesNow, p_user: people.captain.id }));
}, 180000);

afterAll(async () => {
  await w?.cleanup();
}, 120000);

describe('asking to captain', () => {
  it('is refused while captain applications are off', async () => {
    const r = await mine(people.ann, 'POST', { team_id: teams.reds });
    expect(r).toMatchObject({ status: 400, message: 'Captain applications are not open for this season' });
  });

  it('needs a signed-in account', async () => {
    expect((await mine(null, 'GET')).status).toBe(401);
    expect((await mine(null, 'POST', { new_name: 'Nobody FC', new_short_name: 'NOB' })).status).toBe(401);
  });

  it('lets a confirmed applicant ask for a returning team and changes nothing else', async () => {
    await w.settings({ captain_applications: true, max_teams: 3 });
    const before = await entriesNow();
    const r = await mine(people.ann, 'POST', { team_id: teams.reds, statement: 'I led them last year' });
    expect(r.status).toBe(200);
    expect(r.data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await entriesNow()).toBe(before);
    expect(must(await w.admin.from('user_roles').select('role').eq('user_id', people.ann.id))).toEqual([]);
    const me = await mine(people.ann, 'GET');
    expect(me.data).toMatchObject({ captain_applications: true, request: { status: 'pending', team: { id: teams.reds } } });
    expect(me.data.choices.map((c: { team_id: string }) => c.team_id)).toEqual([teams.reds]);
  });

  it('refuses a team the applicant never played for or captained', async () => {
    expect((await mine(people.ann, 'POST', { team_id: teams.blues })).status).toBe(403);
  });

  it('takes a new team with a short name', async () => {
    expect((await mine(people.ben, 'POST', { new_name: `Bravo ${Date.now()}`, new_short_name: 'brv' })).status).toBe(200);
    expect((await mine(people.cat, 'POST', { team_id: teams.blues })).status).toBe(200);
    expect((await mine(people.dan, 'POST', { new_name: `Delta ${Date.now()}`, new_short_name: 'DLT' })).status).toBe(200);
    expect((await mine(people.fay, 'POST', { new_name: `Foxtrot ${Date.now()}`, new_short_name: 'FOX' })).status).toBe(200);
  });

  it('refuses an applicant whose registration is not confirmed, and an account with none', async () => {
    expect((await mine(people.eve, 'POST', { new_name: 'Echo FC', new_short_name: 'ECH' })).message).toBe('Only a confirmed registration can ask to captain');
    expect((await mine(people.normal, 'POST', { new_name: 'Nobody FC', new_short_name: 'NOB' })).status).toBe(400);
  });

  it('refuses a malformed body', async () => {
    expect((await mine(people.ben, 'POST', { team_id: 'not-an-id' })).status).toBe(400);
  });
});

describe('the dictator\'s short list', () => {
  it('lists the requests with each applicant\'s history, for dictators only', async () => {
    const list = await admin('captainRequestList', 'GET', w.dictator);
    expect(list.status).toBe(200);
    expect(list.data).toHaveLength(5);
    const ann = list.data.find((r: { applicant: { user_id: string } }) => r.applicant.user_id === people.ann.id);
    expect(ann).toMatchObject({ status: 'pending', statement: 'I led them last year', team: { new: false, id: teams.reds } });
    expect(ann.history[0]).toMatchObject({ team_id: teams.reds, played: true, captain: false });
    const cat = list.data.find((r: { applicant: { user_id: string } }) => r.applicant.user_id === people.cat.id);
    expect(cat.team.captain_user_id).toBe(people.captain.id);
    expect(list.text).not.toContain('9876543210');
    for (const who of [people.captain, people.scorer, people.normal]) expect((await admin('captainRequestList', 'GET', who)).status).toBe(403);
    expect((await admin('captainRequestList', 'GET', null)).status).toBe(401);
  });

  it('refuses approval and rejection by anyone but a dictator', async () => {
    const { id } = await requestOf('ann');
    for (const who of [people.ann, people.captain, people.scorer, people.normal]) {
      expect((await admin('captainRequestApprove', 'POST', who, { ids: [id] })).status).toBe(403);
      expect((await admin('captainRequestReject', 'POST', who, { ids: [id] })).status).toBe(403);
    }
    expect((await admin('captainRequestApprove', 'POST', null, { ids: [id] })).status).toBe(401);
    expect((await requestOf('ann')).status).toBe('pending');
  });

  it('approves a short list in one action with a result per row', async () => {
    const ids = await Promise.all(['ann', 'ben', 'cat', 'dan'].map(async (p) => (await requestOf(p)).id));
    const r = await admin('captainRequestApprove', 'POST', w.dictator, { ids });
    expect(r.status).toBe(200);
    // The Blues hold one of the three places: Ann's returning Reds and Ben's new team take the others.
    expect(r.data.map((x: { status: string }) => x.status)).toEqual(['approved', 'approved', 'needs_review', 'refused']);
    expect(r.data[2].reason).toBe('This team already has a captain for the season');
    expect(r.data[3].reason).toBe('The season already has its limit of 3 teams');

    const ann = await requestOf('ann');
    const assignment = must(await w.admin.from('captain_assignments').select('user_id').eq('team_entry_id', ann.team_entry_id).single());
    expect(assignment.user_id).toBe(people.ann.id);
    expect(must(await w.admin.from('team_entries').select('team_id').eq('id', ann.team_entry_id).single()).team_id).toBe(teams.reds);
    expect(must(await w.admin.from('user_roles').select('role').eq('user_id', people.ann.id))).toEqual([{ role: 'captain' }]);
    const place = must(await w.admin.from('roster_memberships').select('team_entry_id, joined_via').eq('player_id', players.ann).eq('season_id', w.seasons.cur).single());
    expect(place).toEqual({ team_entry_id: ann.team_entry_id, joined_via: 'captain' });

    // Never a silent transfer: the Blues keep their captain and Cat is not placed.
    expect(must(await w.admin.from('captain_assignments').select('user_id').eq('team_entry_id', bluesNow).single()).user_id).toBe(people.captain.id);
    expect(must(await w.admin.from('roster_memberships').select('id').eq('player_id', players.cat).eq('season_id', w.seasons.cur))).toEqual([]);
    // The refused row left nothing.
    expect((await requestOf('dan')).status).toBe('pending');
    expect(await entriesNow()).toBe(3);
    expect((await mine(people.ann, 'GET')).data.request.status).toBe('approved');
  });

  it('leaves one result on a retry', async () => {
    const { id } = await requestOf('ann');
    const r = await admin('captainRequestApprove', 'POST', w.dictator, { ids: [id, id] });
    expect(r.data).toEqual([expect.objectContaining({ id, status: 'approved', retry: true })]);
    expect(await entriesNow()).toBe(3);
    expect(must(await w.admin.from('captain_assignments').select('id').eq('user_id', people.ann.id))).toHaveLength(1);
    expect(must(await w.admin.from('roster_memberships').select('id').eq('player_id', players.ann).eq('season_id', w.seasons.cur))).toHaveLength(1);
  });

  it('rejects with a reason and leaves the player\'s registration untouched', async () => {
    const before = must(await w.admin.from('player_applications').select('*').eq('user_id', people.dan.id).single());
    const { id } = await requestOf('dan');
    const r = await admin('captainRequestReject', 'POST', w.dictator, { ids: [id], reason: 'Not this season' });
    expect(r.data).toEqual([{ id, status: 'rejected' }]);
    expect(await requestOf('dan')).toMatchObject({ status: 'rejected', reason: 'Not this season' });
    expect(must(await w.admin.from('player_applications').select('*').eq('user_id', people.dan.id).single())).toEqual(before);
    expect((await mine(people.dan, 'POST', { new_name: `Delta ${Date.now()}`, new_short_name: 'DLT' })).message).toBe('Your captain request has already been decided');
  });

  it('refuses a request after registration closes', async () => {
    await w.settings({ closes_at: new Date(Date.now() - 1000).toISOString(), teaming_closes_at: new Date(Date.now() + 86400000).toISOString() });
    expect((await mine(people.fay, 'POST', { new_name: `Foxtrot ${Date.now()}`, new_short_name: 'FOX' })).message).toBe('Registration has closed');
    // A pending request can still be withdrawn.
    expect((await mine(people.fay, 'DELETE')).status).toBe(200);
    expect((await mine(people.fay, 'DELETE')).status).toBe(404);
  });
});
