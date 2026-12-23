// The poster jobs the dashboards run: read what a poster needs (the fixture, its season's rosters), draw it in this
// browser and upload it. The server allows a dictator, or the scorer assigned to the match, and refuses everyone else.
import { supabase } from '../supabase';
import { API_BASE_URL } from '../api';
import { drawPoster, loadImage, loadPack } from './drawPoster';
import { pictured, pickPlayer, posterSlots } from './posterSlots';

// The template every poster uses. The owner picks one of the directions on /design (SL-128, C1); until then the
// first direction stands in so the flows can be used and tested end to end.
export const POSTER_PACK = '/share-templates/floodlight/';

export const POSTER_COLUMNS = 'share_image_url, poster_stale, poster_needed, poster_home_player, poster_away_player, poster_layout, poster_version';
const MATCH = `id, date, venue, status, home_score, away_score, home_penalties, away_penalties, season_id, home_team_id, away_team_id, ${POSTER_COLUMNS},
  home:teams!home_team_id(id, name, short_name, logo_url, team_color), away:teams!away_team_id(id, name, short_name, logo_url, team_color),
  preference:match_poster_preferences(mode,home_player_id,away_player_id),
  stage:competition_stages(name), season:seasons(name, poster_plate, division:divisions(name, logo_url))`;

const one = (value) => (Array.isArray(value) ? value[0] ?? null : value);
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const packs = new Map();
const thePack = (plate = 'fog') => {
  if (!packs.has(plate)) packs.set(plate, loadPack(POSTER_PACK, { plate }).catch((error) => { packs.delete(plate); throw error; }));
  return packs.get(plate);
};

// A logo or portrait on a bucket's own host is read through this origin, or the canvas cannot be exported.
export function sameOrigin(src, origin = window.location.origin) {
  if (!src || !/^https?:/i.test(src) || new URL(src).origin === origin) return src;
  return `${API_BASE_URL}/media/poster-asset?src=${encodeURIComponent(src)}`;
}
const local = (side) => ({ ...side, logo: sameOrigin(side.logo), player: side.player && { ...side.player, image: sameOrigin(side.player.image) } });

/** The fixtures a poster is drawn for, with everything the template shows. */
export async function readPosterMatches(ids) {
  if (!ids.length) return [];
  const rows = must(await supabase.from('matches').select(MATCH).in('id', ids));
  return rows.map((m) => {
    const season = one(m.season);
    return { ...m, preference: one(m.preference), home: one(m.home), away: one(m.away), stage: one(m.stage), season: season && { name: season.name }, plate: season?.poster_plate, division: one(season?.division) };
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
        .select('player_id, team_entry:team_entries!inner(team_id), player:players!inner(id, first_name, last_name, image_url)')
        .eq('season_id', seasonId));
      const byTeam = new Map();
      for (const row of rows) {
        const team = one(row.team_entry)?.team_id;
        const player = one(row.player);
        if (!team || !player?.image_url) continue;
        if (!byTeam.has(team)) byTeam.set(team, []);
        byTeam.get(team).push({ id: player.id, image: player.image_url, name: [player.first_name, player.last_name].filter(Boolean).join(' ') });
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
export async function readPosterPlayers(match) {
  const roster = await seasonRosters(match.season_id, true);
  return { home: roster.get(match.home_team_id) ?? [], away: roster.get(match.away_team_id) ?? [] };
}

export async function drawMatchPoster(match, { mode = 'new', freshRosters = false, selection } = {}) {
  const byTeam = await seasonRosters(match.season_id, freshRosters);
  const rosters = { home: byTeam.get(match.home_team_id) ?? [], away: byTeam.get(match.away_team_id) ?? [] };
  const saved = match.preference;
  const choice = selection ?? (mode === 'keep' && saved?.mode === 'manual'
    ? { mode: 'manual', home: saved.home_player_id, away: saved.away_player_id }
    : mode === 'keep' && saved?.mode === 'crests' ? { mode: 'crests' } : undefined);
  const preference = selection ?? (mode === 'new' ? { mode: 'auto' } : null);
  let slots = posterSlots(match, rosters, { mode, selection: choice });
  const unavailable = choice?.mode === 'manual' ? ['home', 'away'].filter((side) =>
    !rosters[side].some((player) => player.id === choice[side])) : [];
  let portraitFallback = unavailable.length > 0;
  if (slots.layout === 'players') {
    const sides = ['home', 'away'];
    const players = await Promise.all(sides.map(async (side) => {
      let player = slots[side].player;
      let remaining = rosters[side];
      while (player) {
        try {
          await loadImage(sameOrigin(player.image));
          return player;
        } catch {
          if (choice?.mode === 'manual') return null;
          remaining = remaining.filter(({ image }) => image !== player.image);
          player = pickPlayer(remaining, { current: match[`poster_${side}_player`], mode });
        }
      }
      return null;
    }));
    players.forEach((player, index) => { if (!player) unavailable.push(sides[index]); });
    portraitFallback = unavailable.length > 0;
    if (portraitFallback) slots = posterSlots(match, {}, { selection: { mode: 'crests' } });
    else sides.forEach((side, index) => { slots[side].player = players[index]; });
  }
  const { png, jpeg } = await drawPoster(await thePack('matchday'), { ...slots, competitionLogo: sameOrigin(slots.competitionLogo), home: local(slots.home), away: local(slots.away) });
  const unavailablePicks = choice?.mode === 'manual' ? unavailable.map((side) =>
    rosters[side].find((player) => player.id === choice[side])?.name ?? slots[side].name) : [];
  return { slots, png, jpeg, portraitFallback, unavailablePicks, preference,
    expectedVersion: match.poster_version, previewUrl: URL.createObjectURL(jpeg) };
}

/** Upload a drawn poster; the answer is the recorded version. */
export async function uploadMatchPoster(matchId, drawn) {
  const { data: { session } } = await supabase.auth.getSession();
  const form = new FormData();
  form.set('jpeg', new File([drawn.jpeg], 'poster.jpg', { type: 'image/jpeg' }));
  form.set('png', new File([drawn.png], 'poster.png', { type: 'image/png' }));
  form.set('layout', drawn.slots.layout);
  if (drawn.expectedVersion != null) form.set('expected_version', String(drawn.expectedVersion));
  if (drawn.preference) {
    form.set('preference', drawn.preference.mode);
    if (drawn.preference.mode === 'manual') {
      form.set('chosen_home_player', drawn.preference.home);
      form.set('chosen_away_player', drawn.preference.away);
    }
  }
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

/** The cover of a page (not a fixture) on the same template: a title over the season's background. */
export async function drawPageCover({ kicker, title, footer, plate }) {
  const { jpeg } = await drawPoster(await thePack(plate), { layout: 'page', kicker, title, footer });
  return jpeg;
}
