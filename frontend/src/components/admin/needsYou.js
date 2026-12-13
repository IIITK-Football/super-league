// What waits for the dictator in one season, counted from the database: each item names how many, what, and the page
// part that deals with it. Only items with something waiting are returned, most urgent first.
import { supabase } from '../../lib/supabase';

const SOON_HOURS = 48;
const rows = ({ data, error }) => { if (error) throw error; return data ?? []; };

export async function loadNeedsYou(season, paths) {
  const now = new Date();
  const soon = new Date(now.getTime() + SOON_HOURS * 3600 * 1000);
  const [queue, entries, settings, section, upcoming, scorers, ungraded, regrade, links, posters] = await Promise.all([
    supabase.rpc('registration_review_queue', { p_season: season.id }).then(rows),
    supabase.from('team_entries').select('id').eq('season_id', season.id).then(rows),
    supabase.from('season_registration_settings').select('opens_at, closes_at, squad_min').eq('season_id', season.id).maybeSingle()
      .then(({ data, error }) => { if (error) throw error; return data; }),
    supabase.from('season_sections').select('enabled').eq('season_id', season.id).eq('section_key', 'registration').maybeSingle()
      .then(({ data, error }) => { if (error) throw error; return data; }),
    supabase.from('matches').select('id').eq('season_id', season.id).eq('status', 'scheduled')
      .gte('date', now.toISOString()).lte('date', soon.toISOString()).then(rows),
    supabase.from('scorer_assignments').select('match_id, expires_at').eq('season_id', season.id).then(rows),
    supabase.from('matches').select('id').eq('season_id', season.id).eq('status', 'completed').eq('is_graded', false).then(rows),
    supabase.rpc('matches_needing_regrade', { p_season: season.id }).then(rows),
    supabase.rpc('account_link_matches').then(rows),
    // Fixtures with both teams and no share poster, or a stale one (the database keeps poster_needed).
    supabase.from('matches').select('id').eq('season_id', season.id).eq('poster_needed', true).then(rows),
  ]);

  const entryIds = entries.map((e) => e.id);
  const [captains, places] = entryIds.length ? await Promise.all([
    supabase.from('captain_assignments').select('team_entry_id').in('team_entry_id', entryIds).then(rows),
    supabase.from('roster_memberships').select('team_entry_id').in('team_entry_id', entryIds).then(rows),
  ]) : [[], []];

  const captained = new Set(captains.map((c) => c.team_entry_id));
  const players = new Map();
  places.forEach((p) => players.set(p.team_entry_id, (players.get(p.team_entry_id) ?? 0) + 1));
  const live = (a) => !a.expires_at || new Date(a.expires_at) > now;
  const wholeSeason = scorers.some((a) => !a.match_id && live(a));
  const covered = new Set(scorers.filter((a) => a.match_id && live(a)).map((a) => a.match_id));
  const unscored = wholeSeason ? 0 : upcoming.filter((m) => !covered.has(m.id)).length;
  const min = settings?.squad_min;
  const short = min ? entryIds.filter((id) => (players.get(id) ?? 0) < min).length : 0;
  const toGrade = new Set([...ungraded.map((m) => m.id), ...regrade.map((r) => (typeof r === 'string' ? r : r.matches_needing_regrade))]).size;
  const ready = links.filter((l) => l.status === 'ready').length;
  const noWindow = section?.enabled && (!settings?.opens_at || !settings?.closes_at);

  return [
    queue.length && { key: 'review', count: queue.length, label: `${queue.length === 1 ? 'applicant' : 'applicants'} to review`, to: `${paths.season('registration')}#review` },
    noWindow && { key: 'window', count: null, label: 'Registration has no dates yet', to: `${paths.season('registration')}#window` },
    unscored && { key: 'scorers', count: unscored, label: `${unscored === 1 ? 'match' : 'matches'} in the next two days without a scorer`, to: paths.season('matches') },
    entryIds.length - captained.size > 0 && { key: 'captains', count: entryIds.length - captained.size, label: `${entryIds.length - captained.size === 1 ? 'team' : 'teams'} without a captain`, to: paths.season('teams') },
    short && { key: 'squads', count: short, label: `${short === 1 ? 'team' : 'teams'} below ${min} players`, to: paths.season('teams') },
    posters.length && { key: 'posters', count: posters.length, label: `${posters.length === 1 ? 'fixture needs its' : 'fixtures need their'} share poster`, to: paths.season('matches') },
    toGrade && { key: 'grading', count: toGrade, label: `${toGrade === 1 ? 'result' : 'results'} to grade for fantasy`, to: `${paths.season('matches')}#grading` },
    ready && { key: 'links', count: ready, label: `${ready === 1 ? 'account' : 'accounts'} ready to link to ${ready === 1 ? 'its player' : 'their players'}`, to: `${paths.club('people')}#links` },
  ].filter(Boolean);
}
