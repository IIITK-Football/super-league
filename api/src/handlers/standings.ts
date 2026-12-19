import { jobClient, requestClient } from '../lib/supabase/clients';
import { scopeFromUrl } from '../lib/scope';
import { handleError } from '../lib/errorHandler';
import { leagueTable } from '../lib/standings';
import { seasonTable } from '../lib/competition';
import { MATCH_FIELDS, loadCompetition } from '../lib/competitionData';

export async function GET(request: Request) {
  const supabase = requestClient(request);
  try {
    // ?division=<slug>&season=<slug or id>; without a season, the division's current season.
    const bracketOnly = new URL(request.url).searchParams.get('view') === 'bracket';
    const scope = await scopeFromUrl(supabase, request, { section: bracketOnly ? 'bracket' : 'standings', allowLocked: !bracketOnly });
    if (bracketOnly && (scope.sectionAccess?.standings === false || scope.sectionAccess?.fixtures === false)) {
      return Response.json({ success: false, message: 'Sign in to view this section' }, { status: 401 });
    }

    // The season's teams, stages, slots and matches, read together (D-04: at most three sequential rounds). The matches
    // carry the team names: other pages read them as the season's schedule (bracketMatches).
    const canSeeTable = scope.sectionAccess?.standings !== false;
    const canSeeFixtures = scope.sectionAccess?.fixtures !== false;
    // A public table may use results from gated fixtures, but only the aggregate can leave the Worker.
    const client = canSeeTable && !canSeeFixtures ? jobClient() : supabase;
    const { competition, teams, matches } = await loadCompetition(client, scope.season, {
      matchFields: `${MATCH_FIELDS}, home:teams!home_team_id(name, short_name, logo_url), away:teams!away_team_id(name, short_name, logo_url)`,
    });

    // The table is the season's first league stage, or all its matches when there is no league stage.
    const standings = canSeeTable ? (seasonTable(competition) ?? leagueTable(teams, matches)) : [];
    // Conflicts and proposed fills are for the dictator's review only.
    const { conflicts: _conflicts, proposals: _proposals, ...visible } = competition;

    return Response.json({
      success: true,
      message: 'Data retrieved successfully',
      data: {
        scope: { division: scope.division, season: scope.season },
        standings,
        competition: canSeeTable && canSeeFixtures ? { ...visible, stages: visible.stages.filter((stage) =>
          bracketOnly ? stage.kind === "knockout" : stage.kind !== "knockout" || scope.sectionAccess?.bracket !== false), teams } : null,
        bracketMatches: canSeeFixtures ? matches : [], // the season's whole schedule, in date order
      },
    });
  } catch (error) {
    return handleError(error, 'Standings');
  }
}
