import { readWorkspaceMatch } from './scorer-match';

// One match for the referee's screen (SL-125): the same read as the scorer's (the match, its standing events and both
// teams' players, for the booking picker), for someone who may referee it (can_referee: a dictator, or a referee with a
// live assignment to the match or its season). 401 signed out, 403 otherwise, 404 for no such match. Writes go through
// POST /admin/matches/live, which keeps a referee to the clock and cards.
export async function GET(request: Request, { params }: { params: Promise<{ match_id: string }> }) {
  return readWorkspaceMatch(request, (await params).match_id, {
    check: 'can_referee', refused: 'Forbidden: you are not assigned to referee this match.', context: 'Referee Match',
  });
}
