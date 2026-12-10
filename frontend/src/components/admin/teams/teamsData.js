// The season's teams for the Teams page: each entry with its club, how many players it has, and its captain, labelled
// by the dictator-only account directory (never an editable profile email or a raw id).
import { supabase } from '../../../lib/supabase';
import { describeError } from './players';

const rows = ({ data, error }) => { if (error) throw new Error(describeError(error)); return data ?? []; };

export async function loadSeasonTeams(seasonId) {
  const [entries, settings] = await Promise.all([
    supabase.from('team_entries').select('id, team_id, season_id').eq('season_id', seasonId).then(rows),
    supabase.from('season_registration_settings').select('squad_min, squad_max').eq('season_id', seasonId).maybeSingle()
      .then(({ data }) => data ?? null),
  ]);
  const ids = entries.map((e) => e.id);
  const teamIds = entries.map((e) => e.team_id);
  const [teams, places, captains] = ids.length ? await Promise.all([
    supabase.from('teams').select('id, name, short_name, logo_url, team_color').in('id', teamIds).then(rows),
    supabase.from('roster_memberships').select('team_entry_id').in('team_entry_id', ids).then(rows),
    supabase.from('captain_assignments').select('team_entry_id, user_id').in('team_entry_id', ids).then(rows),
  ]) : [[], [], []];
  const people = captains.length
    ? await supabase.rpc('account_directory', { p_ids: captains.map((c) => c.user_id), p_limit: captains.length }).then(rows)
    : [];
  const teamOf = new Map(teams.map((t) => [t.id, t]));
  const labelOf = new Map(people.map((p) => [p.user_id, p.label]));
  const count = new Map();
  places.forEach((p) => count.set(p.team_entry_id, (count.get(p.team_entry_id) ?? 0) + 1));
  return {
    squad: settings,
    entries: entries.map((e) => {
      const assignment = captains.find((c) => c.team_entry_id === e.id);
      return {
        id: e.id, team_id: e.team_id, season_id: e.season_id,
        team: teamOf.get(e.team_id) ?? { id: e.team_id, name: 'Unnamed team' },
        name: teamOf.get(e.team_id)?.name ?? 'Unnamed team',
        players: count.get(e.id) ?? 0,
        captain: assignment ? { user_id: assignment.user_id, label: labelOf.get(assignment.user_id) || 'An account that is no longer available' } : null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// The division's teams that are not in this season yet: those entered in any of its other seasons.
export async function loadOtherTeams(seasonIds, entries) {
  if (!seasonIds.length) return [];
  const all = await supabase.from('team_entries').select('team_id').in('season_id', seasonIds).then(rows);
  const inSeason = new Set(entries.map((e) => e.team_id));
  const ids = [...new Set(all.map((e) => e.team_id))].filter((id) => !inSeason.has(id));
  if (!ids.length) return [];
  return (await supabase.from('teams').select('id, name').in('id', ids).then(rows)).sort((a, b) => a.name.localeCompare(b.name));
}
