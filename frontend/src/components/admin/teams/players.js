// The rules and messages for a player on a season's roster, shared by the team page's panels. A player is one reusable
// identity (the FUT card: name, portrait, rating, attributes); a roster place puts the player on a team for one season,
// with that season's jersey number and position. Writes go straight to the Data API with the signed-in session, so row
// level security and the database decide; these turn their answers into words.
import { supabase } from '../../../lib/supabase';
import { API_BASE_URL } from '../../../lib/api';
import { applyCardDraft, blankCardDraft, cardDraft } from '../../../lib/playerCard';

export const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST'];

// card: the FUT card fields being edited; baseAttributes: the stored attributes, kept for every field the form does not
// show.
export const blankPlayer = () => ({ first_name: '', last_name: '', jersey_number: '', position: '', overall_rating: '', card: blankCardDraft({ allStats: true }), baseAttributes: {} });

// The form for one roster place, from what the database holds.
export const placeDraft = (place) => ({
  first_name: place.player?.first_name || '', last_name: place.player?.last_name || '', jersey_number: place.jersey_number ?? '', position: place.position || '',
  overall_rating: place.player?.overall_rating == null ? '' : String(place.player.overall_rating), card: cardDraft(place.player?.attributes, { allStats: true }), baseAttributes: place.player?.attributes || {},
});

// Returns an error message, or the cleaned values to write.
export function validatePlayer(p) {
  const first = p.first_name.trim();
  const last = p.last_name.trim();
  if (!first) return { error: 'Enter the player\'s first name.' };
  if (first.length > 100 || last.length > 100) return { error: 'Names can have up to 100 characters.' };
  const jersey = p.jersey_number === '' || p.jersey_number === null || p.jersey_number === undefined ? null : Number(p.jersey_number);
  if (jersey !== null && (!Number.isInteger(jersey) || jersey < 0 || jersey > 99)) return { error: 'Jersey number must be between 0 and 99.' };
  // An empty rating means "not set" (saved as null); a rating that is set must be 1..99. Nothing is filled in.
  const ratingText = String(p.overall_rating ?? '').trim();
  const rating = ratingText === '' ? null : Number(ratingText);
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 99)) return { error: 'Overall rating must be between 1 and 99, or left empty.' };
  const attributes = applyCardDraft(p.baseAttributes, p.card || blankCardDraft({ allStats: true }));
  if (attributes.error) return { error: attributes.error };
  return { value: { first_name: first, last_name: last, jersey_number: jersey, position: p.position || null, overall_rating: rating, attributes: attributes.value } };
}

export function describeError(error) {
  if (!error) return '';
  const text = `${error.message || ''} ${error.details || ''}`;
  if (error.code === '42501') return 'Only a dictator can change players and rosters.';
  if (error.code === '23514' && /not linked to an account/.test(text)) return 'This player is not linked to an account yet. Link them to a verified account before adding them to a roster.';
  if (error.code === '23514' && /verified account/.test(text)) return 'Choose a verified account: the person must confirm their email first.';
  if (error.code === '23505' && /player_season/.test(text)) return 'This player is already on a team this season.';
  if (error.code === '23505' && /jersey/.test(text)) return 'That jersey number is already taken on this team.';
  if (error.code === '23505' && /team_season|team_entries/.test(text)) return 'This team is already in the season.';
  if (error.code === '23503' && /has fixtures/.test(text)) return 'This team has fixtures. Remove or reassign them first.';
  if (error.code === '23503' && /goals or assists/.test(text)) return 'This player has goals or assists this season, so their place on the roster is kept.';
  if (error.code === '23503' && /player is kept/.test(text)) return error.message;
  if (error.code === '23503') return 'This player still has a roster place or match history, so the player is kept.';
  return error.message || 'Something went wrong. Try again.';
}

// What the card preview shows for a form: the draft values over the stored card, and the picture to show.
export function previewPlayer(value, imageUrl) {
  const attributes = applyCardDraft(value.baseAttributes, value.card || blankCardDraft({ allStats: true }));
  return { first_name: value.first_name, last_name: value.last_name, overall_rating: value.overall_rating, image_url: imageUrl,
    attributes: attributes.value ?? value.baseAttributes };
}

export const playerName = (player) => (player ? `${player.first_name} ${player.last_name}`.trim() : 'Unknown player');

// Keep a successful upload URL if attaching it to the card fails so retry only repeats the failed step.
export async function sendPortrait(file, membershipId, playerId, imageUrl) {
  try {
    if (!imageUrl) {
      const form = new FormData();
      form.append('membership_id', membershipId);
      form.append('image', file);
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${API_BASE_URL}/admin/player-image`, {
        method: 'POST', credentials: 'include', headers: { Authorization: `Bearer ${session?.access_token}` }, body: form,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.imageUrl) throw new Error(result.message || result.error || `the upload was refused (HTTP ${response.status})`);
      imageUrl = result.imageUrl;
    }
    const { data, error } = await supabase.from('players').update({ image_url: imageUrl }).eq('id', playerId).select('id');
    if (error || !data?.length) throw new Error(describeError(error || { code: '42501' }));
    return { imageUrl };
  } catch (failure) {
    return { imageUrl, problem: failure.message || 'the upload failed' };
  }
}

// One team entry's roster: its places, each with the player and whether the player is linked to an account.
export async function loadRoster(entryId) {
  const { data: places, error } = await supabase.from('roster_memberships').select('id, player_id, team_entry_id, season_id, jersey_number, position').eq('team_entry_id', entryId);
  if (error) throw new Error(describeError(error));
  const ids = (places || []).map((p) => p.player_id);
  const [{ data: players, error: playersError }, { data: links, error: linkError }] = ids.length
    ? await Promise.all([
      supabase.from('players').select('id, first_name, last_name, image_url, overall_rating, attributes').in('id', ids),
      supabase.rpc('player_link_status', { p_player_ids: ids }),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (playersError) throw new Error(describeError(playersError));
  const byId = new Map((players || []).map((p) => [p.id, p]));
  const linkOf = new Map((links || []).map((l) => [l.player_id, l]));
  return {
    places: (places || []).map((p) => ({ ...p, player: byId.get(p.player_id) || null, link: linkError ? null : linkOf.get(p.player_id) || { linked: false } }))
      .sort((a, b) => (a.jersey_number ?? 999) - (b.jersey_number ?? 999)),
    linkError: linkError ? describeError(linkError) : '',
  };
}
