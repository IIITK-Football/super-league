// The poster jobs the dashboards run: read what a poster needs (the fixture, its season's rosters), draw it in this
// browser and upload it. The server allows a dictator, or the scorer assigned to the match, and refuses everyone else.
import { supabase } from '../supabase';
import { API_BASE_URL } from '../api';
import { drawPoster, loadPack } from './drawPoster';
import { pictured, posterSlots } from './posterSlots';

// The template every poster uses. The owner picks one of the directions on /design (SL-128, C1); until then the
// first direction stands in so the flows can be used and tested end to end.
export const POSTER_PACK = '/share-templates/floodlight/';

export const POSTER_COLUMNS = 'share_image_url, poster_stale, poster_needed, poster_home_player, poster_away_player, poster_layout, poster_version';
const MATCH = `id, date, venue, status, season_id, home_team_id, away_team_id, ${POSTER_COLUMNS},
  home:teams!home_team_id(id, name, short_name, logo_url, team_color), away:teams!away_team_id(id, name, short_name, logo_url, team_color),
  stage:competition_stages(name), season:seasons(name, division:divisions(name))`;

const one = (value) => (Array.isArray(value) ? value[0] ?? null : value);
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

let pack = null;
const thePack = async () => (pack ??= loadPack(POSTER_PACK).catch((error) => { pack = null; throw error; }));

/** The fixtures a poster is drawn for, with everything the template shows. */
export async function readPosterMatches(ids) {
  if (!ids.length) return [];
  const rows = must(await supabase.from('matches').select(MATCH).in('id', ids));
  return rows.map((m) => {
    const season = one(m.season);
    return { ...m, home: one(m.home), away: one(m.away), stage: one(m.stage), season: season && { name: season.name }, division: one(season?.division) };
  });
}

/** The fixtures of a season that need a poster (none yet, or a stale one). */
export async function neededInSeason(seasonId) {
  const rows = must(await supabase.from('matches').select('id').eq('season_id', seasonId).eq('poster_needed', true).order('date'));
  return rows.map((r) => r.id);
}

// Players with a portrait on each side's roster in the match's season, read once per season.
const rosters = new Map();
async function seasonRosters(seasonId, fresh) {
  if (fresh || !rosters.has(seasonId)) {
    rosters.set(seasonId, (async () => {
      const rows = must(await supabase.from('roster_memberships')
        .select('player_id, team_entry:team_entries!inner(team_id), player:players!inner(id, image_url)')
        .eq('season_id', seasonId));
      const byTeam = new Map();
      for (const row of rows) {
        const team = one(row.team_entry)?.team_id;
        const player = one(row.player);
        if (!team || !player?.image_url) continue;
        if (!byTeam.has(team)) byTeam.set(team, []);
        byTeam.get(team).push({ id: player.id, image: player.image_url });
      }
      return byTeam;
    })().catch((error) => { rosters.delete(seasonId); throw error; }));
  }
  return rosters.get(seasonId);
}

/**
 * Draw one fixture's poster. mode 'new' picks other players, 'keep' keeps the pictured ones (Refresh).
 * Returns { slots, png, jpeg, previewUrl }; revoke previewUrl when it is no longer shown.
 */
export async function drawMatchPoster(match, { mode = 'new', freshRosters = false } = {}) {
  const byTeam = await seasonRosters(match.season_id, freshRosters);
  const slots = posterSlots(match, { home: byTeam.get(match.home_team_id), away: byTeam.get(match.away_team_id) }, { mode });
  const { png, jpeg } = await drawPoster(await thePack(), slots);
  return { slots, png, jpeg, previewUrl: URL.createObjectURL(jpeg) };
}

/** Upload a drawn poster; the answer is the recorded version. */
export async function uploadMatchPoster(matchId, drawn) {
  const { data: { session } } = await supabase.auth.getSession();
  const form = new FormData();
  form.set('jpeg', new File([drawn.jpeg], 'poster.jpg', { type: 'image/jpeg' }));
  form.set('png', new File([drawn.png], 'poster.png', { type: 'image/png' }));
  form.set('layout', drawn.slots.layout);
  const players = pictured(drawn.slots);
  if (players.home) form.set('home_player', players.home);
  if (players.away) form.set('away_player', players.away);
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/admin/matches/${encodeURIComponent(matchId)}/poster`, {
      method: 'POST', credentials: 'include', headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}, body: form,
    });
  } catch {
    throw new Error('The poster was not uploaded. Check your connection and try again.');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) throw new Error(body.message || `The server refused the poster (HTTP ${response.status}).`);
  return body.data;
}

/** Draw and upload in one go (creating a fixture, Redraw all stale). */
export async function makeMatchPoster(matchId, { mode = 'new' } = {}) {
  const [match] = await readPosterMatches([matchId]);
  if (!match) throw new Error('The fixture was not found.');
  const drawn = await drawMatchPoster(match, { mode });
  try {
    return await uploadMatchPoster(matchId, drawn);
  } finally {
    URL.revokeObjectURL(drawn.previewUrl);
  }
}

/** Posters for several fixtures, one after another. onProgress({ done, total, failed }). Returns the failed ids. */
export async function makePosters(ids, { mode = 'keep', onProgress } = {}) {
  const failed = [];
  for (const [index, id] of ids.entries()) {
    onProgress?.({ done: index, total: ids.length, failed: failed.length });
    try {
      await makeMatchPoster(id, { mode });
    } catch (error) {
      failed.push({ id, message: error.message });
    }
  }
  onProgress?.({ done: ids.length, total: ids.length, failed: failed.length });
  return failed;
}
