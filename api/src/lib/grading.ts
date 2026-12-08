// Fantasy points from match events (D-08). Grading and regrading run in the database (grade_match and
// regrade_all_predictions, migration 20261205000002); this module computes the same points for the history breakdown,
// and a test checks that the two agree. The scoreline comes from the match's score columns (a cache of its events or an awarded
// result); player points come from attributed goal events and their assisters. Unattributed goals count toward the
// scoreline only. Grading overwrites points_awarded and records the events version it graded at, so repeating it gives
// the same points and a later correction shows as "needs regrade".
export type ActualPlayers = { scorers: string[]; assists: string[] };
export type GradeableMatch = { id: string; home_score: number | null; away_score: number | null; status: string; events_version: number };
type MatchEventRow = { kind: string; player_id: string | null; assist_player_id: string | null; voided_at?: string | null };

// A season's fantasy settings (the database's fantasy_settings): which prediction types are on and what they are worth.
// The defaults are the points the game has always given.
export type FantasySettings = {
  scoreline_enabled: boolean; outcome_enabled: boolean;
  exact_points: number; outcome_points: number; goal_penalty: number; scorer_points: number; assist_points: number;
};
export const DEFAULT_SETTINGS: FantasySettings = {
  scoreline_enabled: true, outcome_enabled: true, exact_points: 300, outcome_points: 100, goal_penalty: 10, scorer_points: 100, assist_points: 50,
};
export const effectiveSettings = (stored: Partial<FantasySettings> | null | undefined): FantasySettings => ({ ...DEFAULT_SETTINGS, ...(stored ?? {}) });
export type Outcome = 'home' | 'draw' | 'away';
export const outcomeOf = (home: number, away: number): Outcome => (home > away ? 'home' : home < away ? 'away' : 'draw');

/** The scorers and assisters of a match, one entry per goal: attributed, non-voided goal events only. */
export function actualPlayers(events: MatchEventRow[]): ActualPlayers {
  const live = events.filter((e) => !e.voided_at && e.kind === 'goal');
  return {
    scorers: live.map((e) => e.player_id).filter((id): id is string => Boolean(id)),
    assists: live.map((e) => e.assist_player_id).filter((id): id is string => Boolean(id)),
  };
}

export function frequencyMap(items: string[] | null | undefined): Record<string, number> {
  const map: Record<string, number> = {};
  for (const item of items ?? []) map[item] = (map[item] ?? 0) + 1;
  return map;
}

/** Hits between predicted and actual players: the lower of the two counts per player. */
export function playerHits(predicted: string[] | null | undefined, actual: string[] | null | undefined): number {
  if (!Array.isArray(predicted)) return 0;
  const pred = frequencyMap(predicted);
  const act = frequencyMap(actual);
  let hits = 0;
  for (const [id, n] of Object.entries(pred)) if (act[id]) hits += Math.min(n, act[id]);
  return hits;
}

type Call = { predicted_home_score: number | null; predicted_away_score: number | null; predicted_outcome?: Outcome | null; predicted_scorers?: string[] | null; predicted_assists?: string[] | null };

/** The scoreline and outcome part of a prediction's points (the players' part is added by predictionPoints). */
export function callPoints(call: Call, match: { home_score: number | null; away_score: number | null }, settings: FantasySettings = DEFAULT_SETTINGS): number {
  const home = match.home_score ?? 0;
  const away = match.away_score ?? 0;
  const hasScores = call.predicted_home_score != null && call.predicted_away_score != null;
  const called = call.predicted_outcome ?? (hasScores ? outcomeOf(call.predicted_home_score as number, call.predicted_away_score as number) : null);
  const outcome = settings.outcome_enabled && called === outcomeOf(home, away) ? settings.outcome_points : 0;
  if (settings.scoreline_enabled && hasScores) {
    if (call.predicted_home_score === home && call.predicted_away_score === away) return settings.exact_points;
    return outcome - (Math.abs((call.predicted_home_score as number) - home) + Math.abs((call.predicted_away_score as number) - away)) * settings.goal_penalty;
  }
  return outcome;
}

export function predictionPoints(prediction: Call, match: { home_score: number | null; away_score: number | null }, actual: ActualPlayers, settings: FantasySettings = DEFAULT_SETTINGS): number {
  return (
    callPoints(prediction, match, settings) +
    playerHits(prediction.predicted_scorers, actual.scorers) * settings.scorer_points +
    playerHits(prediction.predicted_assists, actual.assists) * settings.assist_points
  );
}

export const scorelinePoints = (predHome: number, predAway: number, actHome: number, actAway: number): number =>
  callPoints({ predicted_home_score: predHome, predicted_away_score: predAway }, { home_score: actHome, away_score: actAway });

export type BreakdownLine = { label: string; points: number; detail: string };
const OUTCOME_NAME: Record<Outcome, string> = { home: 'Home win', draw: 'Draw', away: 'Away win' };

/** What made up a graded prediction's points, line by line. The lines add up to predictionPoints. */
export function breakdown(prediction: Call, match: { home_score: number | null; away_score: number | null }, actual: ActualPlayers, settings: FantasySettings = DEFAULT_SETTINGS): BreakdownLine[] {
  const lines: BreakdownLine[] = [];
  const home = match.home_score ?? 0;
  const away = match.away_score ?? 0;
  const hasScores = prediction.predicted_home_score != null && prediction.predicted_away_score != null;
  const called = prediction.predicted_outcome ?? (hasScores ? outcomeOf(prediction.predicted_home_score as number, prediction.predicted_away_score as number) : null);
  const right = called === outcomeOf(home, away);
  if (settings.scoreline_enabled && hasScores) {
    const ph = prediction.predicted_home_score as number;
    const pa = prediction.predicted_away_score as number;
    if (ph === home && pa === away) {
      lines.push({ label: 'Exact Score', points: settings.exact_points, detail: `You predicted ${ph}-${pa} and it was ${home}-${away}` });
    } else {
      if (settings.outcome_enabled) {
        lines.push(right
          ? { label: 'Correct Result', points: settings.outcome_points, detail: `${OUTCOME_NAME[called as Outcome]} predicted correctly` }
          : { label: 'Wrong Result', points: 0, detail: `Predicted ${ph}-${pa} but result was ${home}-${away}` });
      }
      const error = Math.abs(ph - home) + Math.abs(pa - away);
      if (error > 0 && settings.goal_penalty > 0) {
        lines.push({ label: 'Goal Difference Penalty', points: -error * settings.goal_penalty, detail: `Off by ${error} goal${error > 1 ? 's' : ''} total (${ph}-${pa} vs ${home}-${away})` });
      }
    }
  } else if (settings.outcome_enabled && called) {
    lines.push(right
      ? { label: 'Correct Result', points: settings.outcome_points, detail: `${OUTCOME_NAME[called]} predicted correctly` }
      : { label: 'Wrong Result', points: 0, detail: `You called a ${OUTCOME_NAME[called].toLowerCase()}; it was a ${OUTCOME_NAME[outcomeOf(home, away)].toLowerCase()}` });
  }
  const players = (label: string, predicted: string[] | null | undefined, real: string[], each: number) => {
    const list = Array.isArray(predicted) ? predicted : [];
    if (!list.length) return;
    const hits = playerHits(list, real);
    const s = (n: number) => (n > 1 ? 's' : '');
    if (hits > 0) lines.push({ label: `Correct ${label}${s(hits)}`, points: hits * each, detail: `${hits} of ${list.length} ${label.toLowerCase()} prediction${s(list.length)} matched` });
    const missed = list.length - hits;
    if (missed > 0) lines.push({ label: `Missed ${label}${s(missed)}`, points: 0, detail: `${missed} ${label.toLowerCase()} prediction${s(missed)} didn't match` });
  };
  players('Scorer', prediction.predicted_scorers, actual.scorers, settings.scorer_points);
  players('Assist', prediction.predicted_assists, actual.assists, settings.assist_points);
  return lines;
}
