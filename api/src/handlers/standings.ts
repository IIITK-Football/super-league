import { publicClient } from '../lib/supabase/clients';
import { scopeFromUrl } from '../lib/scope';
import { handleError } from '../lib/errorHandler';
import { leagueTable } from '../lib/standings';
import { seasonTable } from '../lib/competition';
import { MATCH_FIELDS, loadCompetition } from '../lib/competitionData';

export async function GET(request: Request) {
  const supabase = publicClient();
  try {
    // ?division=<slug>&season=<slug or id>; without a season, the division's current season.
    const scope = await scopeFromUrl(supabase, request, { section: 'standings' });

    // The season's teams, stages, slots and matches, read together (D-04: at most three sequential rounds). The matches
    // carry the team names: other pages read them as the season's schedule (bracketMatches).
    const { competition, teams, matches } = await loadCompetition(supabase, scope.season, {
      matchFields: `${MATCH_FIELDS}, home:teams!home_team_id(name), away:teams!away_team_id(name)`,
    });

    // The table is the season's first league stage; a season with no league stage still gets a table of all its matches.
    const standings = seasonTable(competition) ?? leagueTable(teams, matches);
    // Conflicts and proposed fills are for the dictator's review only.
    const { conflicts: _conflicts, proposals: _proposals, ...visible } = competition;

    return Response.json({
      success: true,
      message: 'Data retrieved successfully',
      data: {
        scope: { division: scope.division, season: scope.season },
        standings,
        competition: { ...visible, teams },
        bracketMatches: matches, // the season's whole schedule, in date order
      },
    });
  } catch (error) {
    return handleError(error, 'Standings');
  }
}
