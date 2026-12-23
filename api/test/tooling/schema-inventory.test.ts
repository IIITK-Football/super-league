// Group: tooling. The read-only schema inventory (scripts/sql/schema-inventory.sql) is used to compare a hosted
// database with the migrations. It must be unable to write, and on the LOCAL database (127.0.0.1:54322 only) it
// must report what the migrations create.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The integration database, or the stream stack named by SL_STREAM (a, b or c), as the other local tests do.
const LOCAL_DB = `postgresql://postgres:postgres@127.0.0.1:${54322 + (({ a: 100, b: 200, c: 300 } as Record<string, number>)[process.env.SL_STREAM ?? ''] ?? 0)}/postgres`;
const file = join(__dirname, '../../../scripts/sql/schema-inventory.sql');
const sql = readFileSync(file, 'utf8');
const code = sql
  .split('\n')
  .map((l) => l.replace(/--.*$/, ''))
  .join('\n');

function runInventory() {
  const r = spawnSync('psql', [LOCAL_DB, '-q', '--csv', '-v', 'ON_ERROR_STOP=1', '-f', file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r;
}

// minimal CSV parser (quoted fields, doubled quotes, embedded newlines)
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

describe('schema inventory file', () => {
  it('runs inside a read-only transaction that is always rolled back', () => {
    expect(code.trim().startsWith('BEGIN READ ONLY;')).toBe(true);
    expect(code.trim().endsWith('ROLLBACK;')).toBe(true);
  });

  it('contains no statement that could write or change anything', () => {
    for (const word of ['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'CREATE', 'GRANT', 'REVOKE', 'COPY', 'VACUUM', 'REINDEX', 'COMMENT', 'SET ']) {
      expect(code, word).not.toMatch(new RegExp(`\\b${word.trim()}\\b`, 'i'));
    }
  });

  it('never selects table data, only the catalog', () => {
    expect(code).not.toMatch(/FROM\s+(public|auth)\.\w+/i);
    expect(code).not.toMatch(/FROM\s+auth\./i);
  });
});

describe('schema inventory on the local database', () => {
  const r = runInventory();
  const rows = r.status === 0 ? parseCsv(r.stdout).filter((x) => x.length > 1) : [];
  const header = rows[0] ?? [];
  const data = rows.slice(1).map((x) => Object.fromEntries(header.map((h, i) => [h, x[i]])));
  const by = (cat: string) => data.filter((d) => d.category === cat);

  it('runs without error and has the expected columns', () => {
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(header).toEqual(['category', 'object', 'detail', 'definition', 'md5']);
  });

  it('reports what the migrations create in the public schema', () => {
    expect(by('table')).toHaveLength(67); // + player_portrait_reviews (20261231003008); + share_site and short_links (20261231003001); + referee assignments (20261231000005); + action receipts and scorer invitations (20261230000000); + the media port's moves and rewrite log (20261228000000); + pools, pool entries and hand orders (20261227000000); 33 + the home settings and carousel (20261208000000) + 4 for registration settings and forms (20261209000000) + 3 for applications (20261209000001) + captain requests (20261212000001) + offers and join links (20261212000002) + stages and bracket slots (20261213000000) + sign-in access rules (20261220000000) + lineup formations, lineups and lineup slots (20261223000100) + share content (20261223000200) + squad rules and player scouting (20261223000300) + partner keys (20261223000400)
    expect(by('view')).toHaveLength(4); // + registration_applicants (20261209000010) and season_team_squads (20261212000002)
    // 63 + 7 from Phase 3 (team_details_for_edit, captain_update_team_details, create_awarded_match, grade_match,
    // regrade_all_predictions, prediction_points, prediction_player_hits).
    // + 9 for the division and season lifecycle (20261206000000) and 9 for versioned rules (20261207000000).
    // + save_home_settings (20261208000000).
    // + 16 for registration settings and forms (20261209000000) and 12 for applications (20261209000001) , 2 for the player match (20261209000002) and 3 for account details (20261209000003).
    expect(by('function')).toHaveLength(301); // Includes pause_stage_override (20261231003014).
    // // + three portrait review functions (20261231003008); + open_registrations (20261231003007); + matches_poster_result and set_season_poster_plate (20261231003003); + request_registration_match and registration_match_pending (20261231003002); + create_short_link, random_base, save_share_page, share_image_type and share_meta (20261231003001); + newsletter_require_cover (20261231001001), team_entry_delete_check and delete_team_entry (20261231001000); + record_match_poster and five poster stale trigger functions (20261231003000); + registration_fut_fields, registration_card_values, registration_portrait_allowed, registration_card_gaps and registration_apply_card (20261231000008); + signin_access_hint (20261231000007); + signin_access_domain_valid and signin_access_domain_matches (20261231000006); + can_referee, my_refereed_matches, assign_referee and revoke_referee (20261231000005); + the clock: match_clock, clock_minute, clock_elapsed and the minute cache trigger function (20261231000003); + the shoot-out totals guard (20261231000002); + the Registration section switched on in link mode: one helper and two trigger functions (20261231000001); + receipt claim, finish and release and the five scorer invitation functions (20261230000000); + 8 for the media port (20261228000000) and 6 for registration-only visibility (20261226000000) and pools (20261227000000); + 90 from registration (20261209000000 to 20261209000012), captain requests and teaming (20261212000001 to 20261212000003), the scorer's results (20261212000000) competition stages (20261213000000) sign-in access (20261220000000) season exports (20261222000000) fantasy settings (20261223000000, 20261223000001) lineups (20261223000100) match sharing (20261223000200) squad rules (20261223000300) and the partner feed (20261223000400)
    expect(by('policy')).toHaveLength(99); // + paused hand-order read policy (20261231003014); + the bracket section access policy; + ten season access policies; + the dictator portrait review policy (20261231003008); + the referee assignments' two policies and the referees' two card policies on match events (20261231000005); + the scorer invitations read policy (20261230000000); + the media port's dictator read policies (20261228000000), the pools read policies (20261227000000) and + the read policies of captain requests, offers, stages and bracket slots, the fantasy archive policies (20261223000000) and the lineup formations' read policies (20261223000100)
    expect(by('table').map((t) => t.object)).toContain('public.match_poster_preferences');
    expect(by('function').find((f) => f.object.startsWith('public.claim_current_match_action('))?.detail).toContain('secdef=true');
    expect(by('table').find((t) => t.object === 'public.stage_rank_overrides')?.definition).toContain('enabled boolean not null default true');
    expect(by('policy').map((p) => p.object)).toContain('public.stage_rank_overrides.Dictators read paused hand orders');
    expect(by('function').find((f) => f.object.startsWith('public.pause_stage_override('))?.detail).toContain('secdef=true');
    // the division and season model (20261119000000_divisions_and_seasons.sql)
    for (const t of ['divisions', 'seasons', 'section_types', 'season_sections', 'team_entries', 'division_flairs']) {
      expect(by('table').map((r) => r.object), t).toContain(`public.${t}`);
    }
    // the retired division-string paths and the unused polls feature are gone (20261122000000)
    for (const t of ['legacy_division_map', 'polls', 'poll_options']) expect(by('table').map((r) => r.object), t).not.toContain(`public.${t}`);
    expect(by('view').map((r) => r.object).sort()).toEqual(['public.registration_applicants', 'public.season_fantasy_points', 'public.season_player_stats', 'public.season_team_squads']);
    // player identity and season rosters (20261124000000) replace the team-bound roster and the member table (20261125000000)
    for (const t of ['roster_memberships', 'player_link_keys', 'player_email_migration_outcomes', 'legacy_roster_map', 'match_events', 'match_event_migration_report']) {
      expect(by('table').map((r) => r.object), t).toContain(`public.${t}`);
    }
    expect(by('table').map((r) => r.object)).not.toContain('public.team_members');
    expect(by('function').some((f) => f.object.startsWith('public.captain_update_team_member'))).toBe(false);
    expect(by('function').some((f) => f.object.startsWith('public.captain_update_roster_player'))).toBe(true);
    // the append-only audit history (20261126000000)
    expect(by('table').map((r) => r.object)).toContain('public.audit_log');
    // fantasy points are per season, not a profile total (20261123000000)
    expect(by('column').some((c) => c.object === 'public.user_profiles.points')).toBe(false);
  });

  it('includes row level security flags, constraints and indexes', () => {
    expect(by('table').every((t) => /rls=(true|false)/.test(t.detail))).toBe(true);
    const securedTables = by('table').filter((t) => t.detail.includes('rls=true'));
    expect(securedTables).toHaveLength(67);
    expect(securedTables.map((t) => t.object)).toContain('public.player_portrait_reviews');
    expect(by('policy').map((p) => p.object)).toContain('public.player_portrait_reviews.Dictators read portrait reviews');
    for (const name of ['portrait_review_queue', 'record_portrait_review', 'save_reviewed_portrait']) {
      const fn = by('function').find((f) => f.object.startsWith(`public.${name}(`));
      expect(fn?.detail, name).toContain('secdef=true');
    }
    expect(by('constraint').length).toBeGreaterThan(40);
    expect(by('index').length).toBeGreaterThan(15);
  });

  it('includes every trigger, including those on auth.users from the auth migration (the default-role trigger is gone: a normal user holds no grant)', () => {
    const triggers = by('trigger').map((t) => t.object);
    for (const name of ['ensure_domain_lock', 'ensure_domain_lock_on_email_change', 'on_auth_user_created', 'on_auth_user_verified_link_player']) {
      expect(triggers, name).toContain(`auth.users.${name}`);
    }
    expect(triggers).toContain('public.teams.audit_teams');
    expect(triggers).toContain('public.newsletter.audit_newsletter');
    expect(triggers).toContain('public.user_profiles.audit_user_profiles');
    expect(triggers.filter((t) => t.startsWith('public.'))).toHaveLength(99); // + the result staleness trigger on matches (20261231003003); + registration match guard (20261231003002); + the news cover guard on newsletter (20261231001001); + the five poster stale triggers on matches, bracket slots, teams, players and roster places (20261231003000); + the referee assignments audit trigger (20261231000005); + the clock's minute cache on matches (20261231000003); + the shoot-out totals guard on matches (20261231000002); + the link-mode triggers on seasons and divisions (20261231000001); + the scorer invitations audit trigger (20261230000000); + the media moves audit trigger (20261228000000); + pool membership and the pools audit triggers (20261227000000); 54 + the audit and guard triggers of captain requests, teaming and competition (20261212000001 to 20261213000000) + the sign-in rules' audit triggers by kind (20261220000001) + the prediction pick lock (20261223000001) + the lineup audit and reschedule triggers (20261223000100) + share content audit and guard (20261223000200) + squad rules and scouting (20261223000300) + partner keys (20261223000400)
  });

  it('includes function bodies and security-definer settings used to judge drift', () => {
    const fn = by('function').find((f) => f.object.startsWith('public.enforce_college_domain'));
    expect(fn?.detail).toMatch(/secdef=true/);
    // The allowed domains are data now (sign-in access, 20261220000000); the trigger asks the rules.
    expect(fn?.definition).toMatch(/signin_access_allows/);
  });

  it('records whether the migration ledger exists (production does not have one)', () => {
    expect(by('migration_ledger')).toHaveLength(1);
    expect(by('migration_ledger')[0].detail).toMatch(/^(present|missing)$/);
  });

  it('is deterministic and compares by md5', () => {
    const again = runInventory();
    expect(again.stdout).toBe(r.stdout);
    for (const d of data.filter((x) => ['table', 'function', 'policy'].includes(x.category))) expect(d.md5).toMatch(/^[0-9a-f]{32}$/);
  });

  it('never reports row contents (only approximate counts)', () => {
    expect(by('row_estimate').every((d) => /^\d+$/.test(d.definition))).toBe(true);
    expect(r.stdout).not.toMatch(/@iiitkottayam\.ac\.in/); // no user emails: those are data, not schema
  });

  it('changes nothing in the database', () => {
    const count = () =>
      spawnSync('psql', [LOCAL_DB, '-Atc', 'select (select count(*) from auth.users)||\',\'||(select count(*) from pg_trigger)||\',\'||(select count(*) from pg_proc)'], { encoding: 'utf8' }).stdout.trim();
    const before = count();
    runInventory();
    expect(count()).toBe(before);
  });
});
