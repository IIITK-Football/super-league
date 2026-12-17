import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler'; 
import { resolveScope } from '../lib/scope';

const CARDS = 5;

export async function GET(request: Request) {
  try {
    // ?division=<slug>&season=<slug or id>; without a season, the division's current season.
    const { searchParams } = new URL(request.url);
    const supabase = requestClient(request);

    const scope = await resolveScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, { section: 'stats' });

    // Every season reads season_player_stats, the single source of season statistics (it also counts goals that
    // Freshers seasons recorded only in the match JSON), so every viewer sees the same numbers.
    const stats = () => supabase.from('season_player_stats')
      .select('player_id, name, club, goals, assists')
      .eq('season_id', scope.season.id);
    const [scorers, assisters] = await Promise.all([
      stats().order('goals', { ascending: false }).order('name', { ascending: true }).limit(10),
      stats().order('assists', { ascending: false }).order('name', { ascending: true }).limit(10),
    ]);
    if (scorers.error) throw scorers.error;
    if (assisters.error) throw assisters.error;

    const ids = [...new Set([...(scorers.data ?? []), ...(assisters.data ?? [])].map((row) => row.player_id))];
    // The five leaders of each board open into their card, so their cards travel with the board (no request per card).
    const carded = new Set([...(scorers.data ?? []).slice(0, CARDS), ...(assisters.data ?? []).slice(0, CARDS)].map((row) => row.player_id));
    const teamOf = new Map<string, string>();
    const placeOf = new Map<string, { jersey_number: number | null; position: string | null }>();
    const cardOf = new Map<string, Record<string, unknown>>();
    if (ids.length && scope.sectionAccess?.teams !== false) {
      const [places, cards] = await Promise.all([
        supabase.from('roster_memberships')
          .select('player_id, jersey_number, position, entry:team_entries!inner(team_id)')
          .eq('season_id', scope.season.id)
          .in('player_id', ids),
        supabase.from('players')
          .select('id, first_name, last_name, display_name, image_url, overall_rating, attributes')
          .in('id', [...carded]),
      ]);
      if (places.error) throw places.error;
      if (cards.error) throw cards.error;
      for (const row of places.data ?? []) {
        const entry = row.entry as unknown as { team_id: string };
        teamOf.set(row.player_id, entry.team_id);
        placeOf.set(row.player_id, { jersey_number: row.jersey_number, position: row.position });
      }
      for (const card of cards.data ?? []) cardOf.set(card.id, card);
    }
    type Row = { player_id: string; name: string; club: string | null; goals: number; assists: number };
    const cardFor = (row: Row) => {
      const card = cardOf.get(row.player_id);
      if (!card) return undefined;
      return {
        ...card,
        name: String(card.display_name ?? '').trim() || `${card.first_name ?? ''} ${card.last_name ?? ''}`.trim(),
        team: row.club,
        team_id: teamOf.get(row.player_id) ?? null,
        position: placeOf.get(row.player_id)?.position ?? null,
        jersey_number: placeOf.get(row.player_id)?.jersey_number ?? null,
        goals: row.goals,
        assists: row.assists,
      };
    };
    const shape = (row: Row, index: number) => ({
      id: row.player_id,
      teamId: teamOf.get(row.player_id) ?? null,
      name: row.name,
      club: row.club,
      goalsScored: row.goals,
      assists: row.assists,
      ...(index < CARDS ? { card: cardFor(row) } : {}),
    });
    const topScorers = (scorers.data ?? []).map(shape);
    const topAssists = (assisters.data ?? []).map(shape);

    // Send both lists neatly packaged together!
    return Response.json({
      success: true,
      message: "Leaderboard fetched successfully",
      data: {
        topScorers: topScorers || [],
        topAssists: topAssists || []
      }
    });

  } catch (error) {
    return handleError(error, "Leaderboard API Fetch");
  }
}