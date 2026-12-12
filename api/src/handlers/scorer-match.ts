import { handleError } from '../lib/errorHandler';
import { requestClient } from '../lib/supabase/clients';
import { MATCH_COLUMNS, shapeMatch } from './scorer-matches';

// One match for the scorer workspace (its deep link): the match with its teams and season, its standing events (voided
// ones are corrections and stay out) and both teams' players on the season roster. Only someone who may score it
// (can_score: a dictator, or a scorer with a live assignment to the match or its season) reads it here: 401 signed
// out, 403 otherwise, 404 for no such match. Writes go through POST /admin/matches/live.
export const EVENT_COLUMNS = 'id, team_id, kind, player_id, assist_player_id, detail, kick_order, kick_scored, minute, added_minute, version, created_at';

type Membership = {
  jersey_number: number | null;
  position: string | null;
  player: { id: string; first_name: string; last_name: string; display_name: string | null; image_url: string | null; overall_rating: number | null } | null;
  entry: { team_id: string } | null;
};

// Who may read here: the scorer's read checks can_score, the referee's (referee-match.ts) can_referee.
export type WorkspaceAccess = { check: 'can_score' | 'can_referee'; refused: string; context: string };
const SCORER: WorkspaceAccess = { check: 'can_score', refused: 'Forbidden: you are not assigned to score this match.', context: 'Scorer Match' };

export async function GET(request: Request, { params }: { params: Promise<{ match_id: string }> }) {
  return readWorkspaceMatch(request, (await params).match_id, SCORER);
}

export async function readWorkspaceMatch(request: Request, match_id: string, access: WorkspaceAccess) {
  try {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(match_id ?? '')) throw { status: 404, message: 'Match not found.' };

    const supabase = await requestClient(request);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw { status: 401, message: 'Unauthorized: Please log in.' };

    const { data: allowed, error: scoreError } = await supabase.rpc(access.check, { p_match: match_id });
    if (scoreError) throw scoreError;
    if (!allowed) {
      // The check is false for a match that does not exist as well; say which.
      const { data: exists } = await supabase.from('matches').select('id').eq('id', match_id).maybeSingle();
      if (!exists) throw { status: 404, message: 'Match not found.' };
      throw { status: 403, message: access.refused };
    }

    const [{ data: row, error }, { data: events, error: eventsError }] = await Promise.all([
      supabase.from('matches').select(MATCH_COLUMNS).eq('id', match_id).maybeSingle(),
      supabase.from('match_events').select(EVENT_COLUMNS).eq('match_id', match_id).is('voided_at', null)
        .order('minute', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true }),
    ]);
    if (error) throw error;
    if (eventsError) throw eventsError;
    if (!row) throw { status: 404, message: 'Match not found.' };
    const match = shapeMatch(row as any);

    // The half length this season has been played at: the latest match of the season whose clock has started.
    const { data: last } = await supabase.from('matches').select('half_minutes').eq('season_id', match.season_id)
      .neq('period', 'not_started').neq('id', match_id).order('date', { ascending: false }).limit(1).maybeSingle();

    const { data: roster, error: rosterError } = await supabase.from('roster_memberships')
      .select('jersey_number, position, player:players ( id, first_name, last_name, display_name, image_url, overall_rating ), entry:team_entries!inner ( team_id )')
      .eq('season_id', match.season_id)
      .in('entry.team_id', [match.home_team_id, match.away_team_id]);
    if (rosterError) throw rosterError;
    const players = ((roster ?? []) as unknown as Membership[])
      .filter((m) => m.player && m.entry)
      .map((m) => ({
        id: m.player!.id,
        name: m.player!.display_name?.trim() || `${m.player!.first_name} ${m.player!.last_name}`.trim(),
        jersey_number: m.jersey_number,
        // The FUT card's face in the pickers: position this season, the card's rating and portrait.
        position: m.position ?? null,
        overall_rating: m.player!.overall_rating ?? null,
        image_url: m.player!.image_url ?? null,
        team_id: m.entry!.team_id,
      }))
      .sort((a, b) => (a.jersey_number ?? 999) - (b.jersey_number ?? 999) || a.name.localeCompare(b.name));

    return Response.json({ success: true, server_time: Date.now(), data: { match, events: events ?? [], players, suggested_half_minutes: last?.half_minutes ?? 45 } });
  } catch (error) {
    return handleError(error, access.context);
  }
}
