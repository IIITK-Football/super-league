import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Place = {
  jersey_number: number | null;
  position: string | null;
  player: { id: string; first_name: string; last_name: string; display_name: string | null; image_url: string | null; overall_rating: number | null; attributes: Record<string, unknown> | null } | null;
  entry: { team_id: string } | null;
};

// Every player card a match page needs, in one public read (SL-124): both teams' rosters for the match's season, each
// with the card's public fields (name, portrait, rating, attributes and play style), the number and position this
// season, and the season's goals and assists. Read through the public client; a match in a hidden division or season
// is not found. Private details (the account link, contact details) are never selected.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = requestClient(request);
  try {
    const { id: match_id } = await params;
    if (!UUID.test(match_id ?? '')) return Response.json({ success: false, error: 'Match not found' }, { status: 404 });
    const { data: match, error } = await supabase.from('matches').select('id, season_id, home_team_id, away_team_id, season:seasons ( visibility, division:divisions ( visibility ) )').eq('id', match_id).maybeSingle();
    if (error) throw error;
    // A match in a hidden season or division is not public, like the season's own pages.
    const season = match?.season as unknown as { visibility: string; division: { visibility: string } | null } | null;
    if (!match?.season_id || season?.visibility !== 'public' || season.division?.visibility !== 'public') {
      return Response.json({ success: false, error: 'Match not found' }, { status: 404 });
    }

    const teams = [match.home_team_id, match.away_team_id].filter(Boolean);
    const [{ data: places, error: placesError }, { data: stats, error: statsError }] = await Promise.all([
      supabase.from('roster_memberships')
        .select('jersey_number, position, player:players ( id, first_name, last_name, display_name, image_url, overall_rating, attributes ), entry:team_entries!inner ( team_id )')
        .eq('season_id', match.season_id)
        .in('entry.team_id', teams),
      supabase.from('season_player_stats').select('player_id, goals, assists').eq('season_id', match.season_id),
    ]);
    if (placesError) throw placesError;
    if (statsError) throw statsError;
    const statOf = new Map((stats ?? []).map((s) => [s.player_id, s]));

    const players = ((places ?? []) as unknown as Place[])
      .filter((p) => p.player && p.entry)
      .map((p) => {
        const card = p.player!;
        const stat = statOf.get(card.id);
        return {
          id: card.id,
          name: card.display_name?.trim() || `${card.first_name} ${card.last_name}`.trim(),
          team_id: p.entry!.team_id,
          jersey_number: p.jersey_number,
          position: p.position,
          overall_rating: card.overall_rating ?? null, // not set stays not set
          image_url: card.image_url ?? null,
          attributes: card.attributes ?? {},
          goals: stat?.goals ?? 0,
          assists: stat?.assists ?? 0,
        };
      })
      .sort((a, b) => (a.jersey_number ?? 999) - (b.jersey_number ?? 999) || a.name.localeCompare(b.name));

    return Response.json({ success: true, data: { match_id: match.id, season_id: match.season_id, players } }, {
      headers: { 'Cache-Control': 'public, max-age=30' },
    });
  } catch (error) {
    return handleError(error, 'Match players');
  }
}
