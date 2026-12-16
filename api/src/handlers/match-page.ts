import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MATCH = 'id, season_id, status, date, home_score, away_score, home_penalties, away_penalties, minute, period, half_minutes, extra_half_minutes, added_minutes, period_started_at, period_elapsed_seconds, live_deadline_at, result_kind, result_reason, home_team_id, away_team_id, home:teams!home_team_id(name, short_name, logo_url), away:teams!away_team_id(name, short_name, logo_url), season:seasons!inner(slug, section_flags, division:divisions!inner(id, slug))';
const EVENTS = 'id, team_id, kind, player_id, assist_player_id, detail, kick_order, kick_scored, minute, added_minute, created_at';
const MEETINGS = 'id, date, status, home_score, away_score, home_penalties, away_penalties, home_team_id, away_team_id, home:teams!home_team_id(id, name, short_name, logo_url), away:teams!away_team_id(id, name, short_name, logo_url), season:seasons!inner(name, visibility, division:divisions!inner(name, visibility))';

// What the match page reads from the database, in one answer: the match, its events, the players named in them and the
// earlier meetings of the two teams. Public data only (the same filters as the page's own direct reads, which it falls
// back to), read through the public client so row security applies. The rows go out as read; the page shapes them.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = requestClient(request);
  try {
    const { id } = await params;
    if (!UUID.test(id ?? '')) return Response.json({ success: false, message: 'Match not found' }, { status: 404 });
    const [found, events] = await Promise.all([
      supabase.from('matches').select(MATCH).eq('id', id)
        .eq('season.visibility', 'public').is('season.archived_at', null)
        .eq('season.division.visibility', 'public').is('season.division.archived_at', null)
        .maybeSingle(),
      // A voided event is a correction and is never shown.
      supabase.from('match_events').select(EVENTS).eq('match_id', id).is('voided_at', null),
    ]);
    if (found.error) throw found.error;
    const match = found.data as unknown as { season_id: string; home_team_id: string | null; away_team_id: string | null; season: { section_flags: { fixtures?: boolean } | null } | null } | null;
    if (!match?.season?.section_flags?.fixtures) return Response.json({ success: true, data: { unavailable: true } });
    if (events.error) throw events.error;

    const ids = [...new Set((events.data ?? []).flatMap((e) => [e.player_id, e.assist_player_id]).filter(Boolean))];
    const { home_team_id: a, away_team_id: b } = match;
    const none = Promise.resolve({ data: [], error: null });
    const [players, places, meetings] = await Promise.all([
      ids.length ? supabase.from('players').select('id, first_name, last_name').in('id', ids) : none,
      ids.length ? supabase.from('roster_memberships').select('player_id, jersey_number, position').in('player_id', ids).eq('season_id', match.season_id) : none,
      a && b
        ? supabase.from('matches').select(MEETINGS)
          .or(`and(home_team_id.eq.${a},away_team_id.eq.${b}),and(home_team_id.eq.${b},away_team_id.eq.${a})`)
          .neq('id', id).eq('status', 'completed')
          .eq('season.visibility', 'public').eq('season.division.visibility', 'public')
          .order('date', { ascending: false }).limit(20)
        : none,
    ]);
    if (players.error) throw players.error;
    if (places.error) throw places.error;

    return Response.json({
      success: true,
      data: {
        match,
        events: events.data ?? [],
        players: players.data ?? [],
        places: places.data ?? [],
        // null: the page reads the earlier meetings itself, so their failing never hides the match.
        meetings: meetings.error ? null : meetings.data ?? [],
      },
    });
  } catch (error) {
    return handleError(error, 'Match page');
  }
}
