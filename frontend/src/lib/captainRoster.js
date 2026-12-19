// A captain's roster as the forms edit it: the roster places of one team entry, the card fields of each player
// (position, jersey, rating, stats, foot, play style), and what is sent to captain_update_roster_player. Nothing is
// filled in: an empty field means not set.
import { supabase } from './supabase';
import { PLAY_STYLES, getPlayStyle } from '../data/playStyles';
import { applyCardDraft, cardDraft } from './playerCard';

export const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST'];

const getPlayStyleId = (name) => PLAY_STYLES.find((style) => style.name.toLowerCase() === name?.replace(/\+$/, '').toLowerCase())?.id || '';

// A roster place as the form edits it. Card fields come from the canonical attributes; anything not set stays empty
// (no default foot, no generated stats or rating). `saved` records what was loaded, so only changed players are saved.
const editable = (p) => JSON.stringify([p.position, p.jerseyNumber, p.imageUrl, p.overallRating, p.preferredFoot, p.playStyleId, p.stats]);
export const fromMember = (member) => {
    const card = cardDraft(member.attributes, { allStats: true });
    const player = {
        id: member.id,
        playerId: member.player_id ?? null,
        fullName: member.name || [member.first_name, member.last_name].filter(Boolean).join(' '),
        position: member.position || '',
        jerseyNumber: member.jersey_number ?? '',
        imageUrl: member.image_url || '',
        preferredFoot: card.preferredFoot,
        playStyleId: getPlayStyleId(card.playStyle),
        overallRating: member.overall_rating == null ? '' : String(member.overall_rating),
        attributes: member.attributes || {},
        stats: card.stats,
    };
    return { ...player, saved: editable(player) };
};

// The attributes to save for an edited player: the stored card with the form's values applied (one play style, or
// none).
export const attributesForSave = (player) => applyCardDraft(player.attributes, {
    stats: player.stats, preferredFoot: player.preferredFoot, playStyle: getPlayStyle(player.playStyleId)?.name || '',
});
export const isChanged = (player) => editable(player) !== player.saved;

// The roster of a registration's team in its season: each roster place with the player's card. The id used for
// saving is the roster place (captain_update_roster_player checks that it belongs to the captain's team and season).
export async function loadRoster(registration) {
    if (!registration?.team_id || !registration?.season_id) return [];
    const { data: entry, error: entryError } = await supabase
        .from('team_entries')
        .select('id')
        .eq('team_id', registration.team_id)
        .eq('season_id', registration.season_id)
        .maybeSingle();
    if (entryError) throw entryError;
    if (!entry) return [];
    const { data, error } = await supabase
        .from('roster_memberships')
        .select('id, jersey_number, position, player:players(id, first_name, last_name, image_url, overall_rating, attributes)')
        .eq('team_entry_id', entry.id)
        .order('jersey_number', { ascending: true });
    if (error) throw error;
    return (data || []).filter((place) => place.player).map((place) => ({
        id: place.id,
        player_id: place.player.id,
        first_name: place.player.first_name,
        last_name: place.player.last_name,
        position: place.position,
        jersey_number: place.jersey_number,
        image_url: place.player.image_url,
        overall_rating: place.player.overall_rating,
        attributes: place.player.attributes,
    }));
}

