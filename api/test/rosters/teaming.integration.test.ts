// Group: rosters. Teaming through the real handlers against THIS repository's local Supabase stack: captains see free
// agents' public cards only; a squad forms by invite, request and join link; concurrent accepts never exceed the squad
// maximum; wrong-team captains, a captain without the grant and a player acting for another are refused; revoked and
// expired links are neutral; a placed player cannot use a link; players leave and captains release offer joiners;
// after the window only a dictator changes rosters; leftover players are edited and placed by a dictator only; the
// funnel counts placed and unplaced from the same view as the list.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must, startWorld, type Person } from './registration-world';

let w: Awaited<ReturnType<typeof startWorld>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let t: any;
const people: Record<string, Person> = {};
const players: Record<string, string> = {};
const entries: Record<string, string> = {};
const PLAYERS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'];

const asPlayer = (route: string, method: string, who: Person | null, opts: { body?: unknown; id?: string } = {}) =>
  w.call(t, route, method, who, { path: '/registration/x', query: w.query, body: opts.body, params: opts.id ? { id: opts.id } : {} });
const byId = (route: string, method: string, who: Person | null, id: string, body?: unknown) => w.call(t, route, method, who, { body, params: { id } });
const join = (method: string, who: Person | null, token: string) => w.call(t, 'teamingJoin', method, who, { params: { token } });
const pendingOffer = async (entry: string, player: string) =>
  must(await w.admin.from('team_offers').select('id').eq('team_entry_id', entry).eq('player_id', player).eq('status', 'pending').single()).id as string;
const placeOf = async (player: string) =>
  must(await w.admin.from('roster_memberships').select('id, team_entry_id, joined_via').eq('player_id', player).eq('season_id', w.seasons.cur).maybeSingle());
const squadSize = async (entry: string) => (must(await w.admin.from('roster_memberships').select('id').eq('team_entry_id', entry)) as unknown[]).length;

beforeAll(async () => {
  w = await startWorld('teaming');
  t = await import('../../src/teaming');
  for (const label of PLAYERS) {
    people[label] = await w.person(label);
    players[label] = await w.register(people[label], `${label.toUpperCase()} Tester`);
  }
  // p9 withdraws, so they are not a free agent.
  must(await people.p9.db.rpc('withdraw_registration', { p_season: w.seasons.cur }));
  for (const label of ['capA', 'capB', 'capNoGrant']) people[label] = await w.person(label);
  people.scorer = await w.person('scorer', ['scorer']);
  people.normal = await w.person('normal');
  const stamp = Date.now();
  for (const [key, name] of [['ones', 'Ones'], ['twos', 'Twos'], ['threes', 'Threes']] as const) {
    entries[key] = await w.entry(await w.team(`Teaming ${name} ${stamp}`, name.slice(0, 3).toUpperCase()));
  }
  must(await w.dictator.db.rpc('assign_captain', { p_entry: entries.ones, p_user: people.capA.id }));
  must(await w.dictator.db.rpc('assign_captain', { p_entry: entries.twos, p_user: people.capB.id }));
  must(await w.dictator.db.rpc('assign_captain', { p_entry: entries.threes, p_user: people.capNoGrant.id }));
  // An assignment without the captain grant grants nothing.
  must(await w.admin.from('user_roles').delete().eq('user_id', people.capNoGrant.id).eq('role', 'captain'));
  // Start teaming without ending registration.
  await w.settings({ teaming_opens_at: new Date(Date.now() - 60000).toISOString(), teaming_closes_at: new Date(Date.now() + 86400000).toISOString(), squad_min: 2, squad_max: 4 });
}, 240000);

afterAll(async () => {
  await w?.cleanup();
}, 120000);

describe('the free-agent pool', () => {
  it('shows a captain public card data of confirmed players without a place', async () => {
    const r = await byId('captainPool', 'GET', people.capA, entries.ones);
    expect(r.status).toBe(200);
    expect(r.data.map((c: { player_id: string }) => c.player_id).sort()).toEqual(PLAYERS.slice(0, 8).map((p) => players[p]).sort());
    for (const card of r.data) {
      expect(Object.keys(card).sort()).toEqual(['assists', 'career', 'goals', 'image_url', 'looking_for', 'name', 'overall_rating', 'play_style', 'player_id', 'position', 'positions', 'preferred_foot']);
    }
    expect(r.text).not.toContain('9876543210');
    expect(r.text).not.toMatch(/phone|hostel|legal_name|roll/);
  });

  it('is refused to a captain without the grant, a scorer, a player and a signed-out visitor', async () => {
    expect((await byId('captainPool', 'GET', people.capNoGrant, entries.threes)).status).toBe(403);
    expect((await byId('captainPool', 'GET', people.scorer, entries.ones)).status).toBe(403);
    expect((await byId('captainPool', 'GET', people.p1, entries.ones)).status).toBe(403);
    expect((await byId('captainPool', 'GET', null, entries.ones)).status).toBe(401);
  });

  it('lists the captain\'s squads', async () => {
    const r = await w.call(t, 'captainSquads', 'GET', people.capA);
    expect(r.data).toEqual([expect.objectContaining({ team_entry_id: entries.ones, teaming_open: true })]);
    expect((await w.call(t, 'captainSquads', 'GET', people.capNoGrant)).data).toEqual([]);
  });
});

describe('forming a squad', () => {
  it('by invite: the player accepts and the place is created; other offers are cancelled', async () => {
    expect(must(await w.admin.rpc('season_registration_window', { p_season: w.seasons.cur }))).toMatchObject({ phase: 'open', teaming_open: true });
    expect((await byId('captainInvites', 'POST', people.capA, entries.ones, { player_id: players.p1 })).status).toBe(200);
    expect((await byId('captainInvites', 'POST', people.capB, entries.twos, { player_id: players.p1 })).status).toBe(200);
    expect((await byId('captainInvites', 'POST', people.capA, entries.ones, { player_id: players.p1 })).status).toBe(409);
    expect((await w.call(t, 'teamingOfferCount', 'GET', people.p1)).data).toEqual({ count: 2 });
    const mine = await asPlayer('teamingOffers', 'GET', people.p1);
    expect(mine.data.offers).toHaveLength(2);
    expect(mine.text).not.toContain('9876543210');
    const offer = await pendingOffer(entries.ones, players.p1);
    // Another player, and the inviting captain, cannot accept it.
    expect((await asPlayer('teamingOffer', 'POST', people.p2, { id: offer, body: { action: 'accept' } })).status).toBe(404);
    expect((await byId('captainOffer', 'POST', people.capA, offer, { action: 'accept' })).status).toBe(403);
    const r = await asPlayer('teamingOffer', 'POST', people.p1, { id: offer, body: { action: 'accept' } });
    expect(r.data).toMatchObject({ status: 'accepted', team_entry_id: entries.ones });
    expect(await placeOf(players.p1)).toMatchObject({ team_entry_id: entries.ones, joined_via: 'offer' });
    expect((await people.p1.db.rpc('withdraw_registration', { p_season: w.seasons.cur })).error?.message)
      .toBe('Leave your team before withdrawing your registration');
    const others = must(await w.admin.from('team_offers').select('status').eq('player_id', players.p1).eq('team_entry_id', entries.twos));
    expect(others).toEqual([{ status: 'cancelled' }]);
    expect((await byId('captainInvites', 'POST', people.capB, entries.twos, { player_id: players.p1 })).status).toBe(400);
  });

  it('by request: the team\'s captain accepts; another captain cannot', async () => {
    expect((await asPlayer('teamingOffers', 'POST', people.p2, { body: { team_entry_id: entries.ones } })).status).toBe(200);
    const offer = await pendingOffer(entries.ones, players.p2);
    expect((await byId('captainOffer', 'POST', people.capB, offer, { action: 'accept' })).status).toBe(404);
    expect((await asPlayer('teamingOffer', 'POST', people.p2, { id: offer, body: { action: 'accept' } })).status).toBe(403);
    expect((await byId('captainOffer', 'POST', people.capA, offer, { action: 'accept' })).data.status).toBe('accepted');
    expect(await placeOf(players.p2)).toMatchObject({ team_entry_id: entries.ones, joined_via: 'request' });
  });

  it('refuses a wrong-team captain, a captain without the grant and a malformed action', async () => {
    expect((await byId('captainInvites', 'POST', people.capB, entries.ones, { player_id: players.p5 })).status).toBe(403);
    expect((await byId('captainInvites', 'POST', people.capNoGrant, entries.threes, { player_id: players.p5 })).status).toBe(403);
    expect((await byId('captainInvites', 'POST', people.capA, entries.ones, { player_id: players.p9 })).status).toBe(400);
    expect((await byId('captainOffer', 'POST', people.capA, entries.ones, { action: 'steal' })).status).toBe(400);
  });

  it('by join link: anyone sees a neutral or club preview without the token, and a confirmed free agent joins', async () => {
    const made = await byId('captainLinks', 'POST', people.capA, entries.ones);
    expect(made.status).toBe(200);
    const token = made.data.token as string;
    expect(token).toMatch(/^[0-9A-Za-z]{16}$/);
    const preview = await join('GET', null, token);
    expect(preview.data).toMatchObject({ state: 'active', season_slug: '2030', teaming_open: true, full: false });
    expect(preview.text).not.toContain(token);
    const board = await byId('captainSquad', 'GET', people.capA, entries.ones);
    expect(board.text).not.toContain(token);
    expect(board.data.links).toEqual([expect.objectContaining({ id: made.data.id, active: true })]);

    expect((await join('POST', null, token)).status).toBe(401);
    expect((await join('POST', people.p3, token)).data).toMatchObject({ team_entry_id: entries.ones });
    expect(await placeOf(players.p3)).toMatchObject({ joined_via: 'link' });
    // A player who already has a place is refused.
    const again = await join('POST', people.p1, token);
    expect(again).toMatchObject({ status: 409, message: 'This player already has a place on a team this season' });
    // Revoked: neutral and refused.
    expect((await byId('captainLink', 'DELETE', people.capB, made.data.id)).status).toBe(403);
    expect((await byId('captainLink', 'DELETE', people.capA, made.data.id)).status).toBe(200);
    expect((await join('GET', null, token)).data).toEqual({ state: 'unavailable' });
    expect((await join('POST', people.p4, token)).message).toBe('This join link is no longer valid');
    expect((await join('GET', null, 'not-a-token')).data).toEqual({ state: 'unavailable' });
  });

  it('treats an expired link as neutral', async () => {
    const made = await byId('captainLinks', 'POST', people.capB, entries.twos, { expires_at: new Date(Date.now() + 1500).toISOString() });
    expect(made.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect((await join('GET', null, made.data.token)).data).toEqual({ state: 'unavailable' });
    expect((await join('POST', people.p4, made.data.token)).status).toBe(400);
  });

  it('holds the squad maximum when more accepts than free places race', async () => {
    // Ones has three of four places taken: one is left for four players accepting at once.
    expect(await squadSize(entries.ones)).toBe(3);
    const racers = ['p4', 'p5', 'p6', 'p7'];
    for (const p of racers) expect((await byId('captainInvites', 'POST', people.capA, entries.ones, { player_id: players[p] })).status).toBe(200);
    const offers = await Promise.all(racers.map((p) => pendingOffer(entries.ones, players[p])));
    const results = await Promise.all(racers.map((p, i) => asPlayer('teamingOffer', 'POST', people[p], { id: offers[i], body: { action: 'accept' } })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const refused = results.filter((r) => r.status !== 200);
    expect(refused).toHaveLength(3);
    for (const r of refused) expect(r).toMatchObject({ status: 400, message: 'The squad is full (4 players)' });
    expect(await squadSize(entries.ones)).toBe(4);
    expect((await byId('captainSquad', 'GET', people.capA, entries.ones)).data).toMatchObject({ squad_max: 4, squad_min: 2 });
  });
});

describe('leaving and releasing', () => {
  it('lets a player leave and a captain release an offer joiner, never another team\'s player', async () => {
    const p2 = await placeOf(players.p2);
    expect((await byId('captainPlace', 'DELETE', people.capB, p2.id)).status).toBe(403);
    expect((await byId('captainPlace', 'DELETE', people.p3, p2.id)).status).toBe(403);
    expect((await byId('captainPlace', 'DELETE', people.capA, p2.id)).status).toBe(200);
    expect(await placeOf(players.p2)).toBeNull();
    expect((await asPlayer('teamingPlace', 'DELETE', people.p1)).status).toBe(200);
    expect(await placeOf(players.p1)).toBeNull();
    const audit = must(await w.admin.from('audit_log').select('actor_id').eq('table_name', 'roster_memberships').eq('action', 'delete').eq('record_id', p2.id));
    expect(audit).toEqual([{ actor_id: people.capA.id }]);
  });
});

describe('leftover players', () => {
  it('lists unplaced players for a dictator only, with a suggested team, and counts them as the funnel does', async () => {
    const r = await byId('teamingUnplaced', 'GET', w.dictator, w.seasons.cur);
    expect(r.status).toBe(200);
    const unplaced = r.data.players.map((p: { player_id: string }) => p.player_id);
    expect(unplaced).toContain(players.p1);
    expect(unplaced).not.toContain(players.p3);
    expect(unplaced).not.toContain(players.p9);
    expect(r.data.players[0].suggested).toEqual(expect.objectContaining({ team_entry_id: expect.any(String) }));
    const { registrationFunnel } = await import('../../src/registrationApplications');
    const funnel = await (await registrationFunnel.GET(new Request('http://localhost/api/x', { headers: { Authorization: `Bearer ${w.dictator.token}` } }),
      { params: Promise.resolve({ id: w.seasons.cur }) })).json();
    expect(funnel.data.teaming).toMatchObject({ unplaced: unplaced.length, placed: 8 - unplaced.length, teams: 3, squad_min: 2, squad_max: 4 });
    for (const who of [people.capA, people.p1, people.scorer]) expect((await byId('teamingUnplaced', 'GET', who, w.seasons.cur)).status).toBe(403);
  });

  it('nothing moves for captains and players after the window; the dictator edits the card and places by hand', async () => {
    await w.settings({ teaming_closes_at: new Date(Date.now() - 500).toISOString() });
    expect((await byId('captainInvites', 'POST', people.capB, entries.twos, { player_id: players.p1 })).message)
      .toBe('Teaming has closed; only a dictator can change rosters now');
    expect((await asPlayer('teamingPlace', 'DELETE', people.p3)).status).toBe(400);
    const p4 = (await placeOf(players.p4)) ?? (await placeOf(players.p5)) ?? (await placeOf(players.p6)) ?? (await placeOf(players.p7));
    expect((await byId('captainPlace', 'DELETE', people.capA, p4.id)).status).toBe(400);

    const card = { first_name: 'Pat', last_name: 'Placed', overall_rating: 72, attributes: { playStyle: 'Finesse Shot' } };
    expect((await byId('teamingPlayerCard', 'PUT', people.capB, players.p1, card)).status).toBe(403);
    expect((await byId('teamingPlayerCard', 'PUT', w.dictator, players.p1, card)).status).toBe(200);
    expect(must(await w.admin.from('players').select('first_name, overall_rating').eq('id', players.p1).single())).toEqual({ first_name: 'Pat', overall_rating: 72 });

    // Ones has two players left (p3 and the race winner); the three race losers and p2 go there too, past its maximum of four.
    const losers = [];
    for (const p of ['p4', 'p5', 'p6', 'p7']) if (!(await placeOf(players[p]))) losers.push(players[p]);
    expect(losers).toHaveLength(3);
    const placements = [
      { player_id: players.p1, team_entry_id: entries.twos, position: 'GK' },
      { player_id: players.p9, team_entry_id: entries.twos },
      { player_id: players.p2, team_entry_id: entries.ones },
      ...losers.map((id) => ({ player_id: id, team_entry_id: entries.ones })),
    ];
    expect((await byId('teamingPlaceUnplaced', 'POST', people.capB, w.seasons.cur, { placements })).status).toBe(403);
    const r = await byId('teamingPlaceUnplaced', 'POST', w.dictator, w.seasons.cur, { placements });
    expect(r.data.map((x: { status: string }) => x.status)).toEqual(['placed', 'refused', 'placed', 'placed', 'placed', 'placed']);
    expect(r.data[1].message).toBe('Only a confirmed registrant of this season can be placed on a team');
    expect(await placeOf(players.p1)).toMatchObject({ team_entry_id: entries.twos, joined_via: 'dictator' });
    // A dictator's placement is explicit and not bound by the squad maximum.
    expect(await squadSize(entries.ones)).toBe(6);
    // Only p8, never placed, is left.
    expect((await byId('teamingUnplaced', 'GET', w.dictator, w.seasons.cur)).data.players.map((p: { player_id: string }) => p.player_id)).toEqual([players.p8]);
  });
});
