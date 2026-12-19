import { requestClient } from '../lib/supabase/clients';
import { scopeFromUrl } from '../lib/scope';
import { handleError } from '../lib/errorHandler';
import { leagueTable } from '../lib/standings';

export async function GET(request: Request) {
    const supabase = requestClient(request);
    try {
        // ?division=<slug>&season=<slug or id>; without a season, the division's current season.
        const scope = await scopeFromUrl(supabase, request, { section: 'overview' });
        const seasonId = scope.season.id;

        // D-04: at most three sequential Data API rounds. Round 1 resolved the scope; round 2 reads everything that
        // depends only on the season; round 3 reads the fantasy leaders' names and flairs.
        const [newsRes, scorersRes, assistsRes, entriesRes, matchesRes, rankedRes] = await Promise.all([
            // Latest news
            supabase.from('newsletter').select('*').or(`season_id.is.null,season_id.eq.${seasonId}`).order('date', { ascending: false }).limit(5),
            // Top scorer and top assist of this season
            supabase.from('season_player_stats').select('player_id, name, club, goals')
                .eq('season_id', seasonId).gt('goals', 0)
                .order('goals', { ascending: false }).order('name', { ascending: true }).limit(1),
            supabase.from('season_player_stats').select('player_id, name, club, assists')
                .eq('season_id', seasonId).gt('assists', 0)
                .order('assists', { ascending: false }).order('name', { ascending: true }).limit(1),
            // The season's teams, for form and standings
            supabase.from('team_entries').select('team:teams(id, name, logo_url)').eq('season_id', seasonId),
            supabase.from('matches')
                .select('id, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, date, minute, period, half_minutes, extra_half_minutes, added_minutes, period_started_at, period_elapsed_seconds, live_deadline_at, home:teams!home_team_id(name), away:teams!away_team_id(name), match_events ( kind, player_id, team_id, minute, voided_at, player:players!match_events_player_id_fkey ( first_name, last_name ) )')
                .eq('season_id', seasonId)
                .order('date', { ascending: true }), // MUST BE ASCENDING FOR CORRECT FORM
            // Fantasy leaders: points from graded predictions on this season's matches
            supabase.rpc('season_fantasy_leaderboard', { p_season: seasonId, p_limit: 5 }),
        ]);
        // A failed read is an error, never a table of zeros.
        for (const result of [entriesRes, matchesRes]) if (result.error) throw result.error;
        const access = scope.sectionAccess;
        const news = access?.news === false ? [] : newsRes.data;
        const scorers = access?.stats === false ? [] : scorersRes.data;
        const assists = access?.stats === false ? [] : assistsRes.data;
        const teams = (entriesRes.data ?? [])
            .map((e: any) => (Array.isArray(e.team) ? e.team[0] : e.team))
            .filter(Boolean) as { id: string; name: string; logo_url: string | null }[];
        const allMatches = matchesRes.data;
        const ranked = access?.fantasy === false ? [] : rankedRes.data;

        // FIX: Intelligently pick the Hero Match!
        // Priority 1: Find ANY Live Match. Priority 2: Fallback to the next Scheduled Match.
        const liveMatch = allMatches?.find((m: any) => m.status === 'live' && (!m.live_deadline_at || Date.parse(m.live_deadline_at) > Date.now()));
        const nextScheduled = allMatches?.find((m: any) => m.status === 'scheduled');
        let targetMatch: any = liveMatch || nextScheduled || null;

        let liveMatchData: any = null;

        // The same table as /api/standings; the home snapshot is its first four rows.
        const table = leagueTable(teams, allMatches ?? []);
        const scoreboard = Object.fromEntries(table.map((row) => [row.teamId, row]));
        const top4 = table.slice(0, 4);

        // 5. BUILD LIVE MATCH DATA
        if (targetMatch) {
            const extractTeamName = (teamData: any) => {
                if (!teamData) return 'TBD';
                if (Array.isArray(teamData)) return teamData[0]?.name || 'TBD';
                return teamData.name || 'TBD';
            };

            // Goals and own goals of the match (voided events are corrections, never shown); an unattributed goal has no name.
            const goalEvents = (targetMatch.match_events ?? []).filter((e: any) => !e.voided_at && (e.kind === 'goal' || e.kind === 'own_goal'));
            const toGoal = (e: any) => ({
                name: e.player?.first_name || e.player?.last_name || 'Unknown scorer',
                minute: e.minute,
                isOwnGoal: e.kind === 'own_goal'
            });
            const homeGoals = goalEvents.filter((e: any) => e.team_id === targetMatch.home_team_id).map(toGoal);
            const awayGoals = goalEvents.filter((e: any) => e.team_id === targetMatch.away_team_id).map(toGoal);

            // Grab the exact form history we just calculated!
            const homeStanding = scoreboard[targetMatch.home_team_id];
            const awayStanding = scoreboard[targetMatch.away_team_id];

            liveMatchData = {
                homeTeam: extractTeamName(targetMatch.home),
                awayTeam: extractTeamName(targetMatch.away),
                homeScore: targetMatch.home_score || 0,
                awayScore: targetMatch.away_score || 0,
                status: targetMatch.status,
                date: targetMatch.date,
                minute: targetMatch.minute || "1'",
                clock: Object.fromEntries(['period', 'half_minutes', 'extra_half_minutes', 'added_minutes', 'period_started_at', 'period_elapsed_seconds', 'live_deadline_at'].map((k) => [k, targetMatch[k]])),
                homeForm: access?.standings === false ? [] : homeStanding?.form || [],
                awayForm: access?.standings === false ? [] : awayStanding?.form || [],
                homeScorers: homeGoals,
                awayScorers: awayGoals
            };
        }
        // Round 3: the leaders' nicknames and their flair for this division.
        const rankedIds = (ranked ?? []).map((r: any) => r.user_id);
        const [{ data: names }, { data: flairs }] = rankedIds.length
            ? await Promise.all([
                supabase.from('user_profiles').select('id, nickname').in('id', rankedIds),
                supabase.from('division_flairs').select('user_id, team_name').eq('division_id', scope.division.id).in('user_id', rankedIds),
            ])
            : [{ data: [] as { id: string; nickname: string | null }[] }, { data: [] as { user_id: string; team_name: string }[] }];
        const nicknameById = new Map((names ?? []).map((n: any) => [n.id, n.nickname]));
        const fantasyUsers = (ranked ?? []).map((r: any) => ({ id: r.user_id, nickname: nicknameById.get(r.user_id), points: r.points }));
        const flairByUser = new Map((flairs ?? []).map((f: any) => [f.user_id, f.team_name]));

        const fantasyTop = fantasyUsers?.map((user: any) => ({
            id: user.id,
            name: user.nickname || 'Unknown User',
            points: user.points || 0,
            flair: flairByUser.get(user.id) || null
        })) || [];

        return Response.json({
            success: true,
            data: {
                standings: access?.standings === false ? [] : top4,
                news: news || [],
                scope: { division: scope.division, season: scope.season },
                topScorer: scorers?.[0] ? { playerId: scorers[0].player_id, name: scorers[0].name, club: scorers[0].club, stat: scorers[0].goals } : null,
                topAssist: assists?.[0] ? { playerId: assists[0].player_id, name: assists[0].name, club: assists[0].club, stat: assists[0].assists } : null,
                liveMatch: liveMatchData,
                fantasyTop: fantasyTop // Now fully dynamic! Will be empty if no users exist.
            }
        });

    } catch (error) {
        return handleError(error, 'Dashboard Aggregation');
    }
}
