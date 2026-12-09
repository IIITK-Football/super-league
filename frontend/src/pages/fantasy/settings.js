// A season's fantasy settings as the API sends them; these defaults are the points the game has always given.
export const DEFAULT_SETTINGS = {
  scoreline_enabled: true, outcome_enabled: true, exact_points: 300, outcome_points: 100, goal_penalty: 10, scorer_points: 100, assist_points: 50,
};

// The scoring table shown under the predictor: only what this season awards.
export function scoringRows(s) {
  const rows = [];
  if (s.scoreline_enabled) rows.push(['Exact final score', String(s.exact_points)]);
  if (s.outcome_enabled) rows.push([s.scoreline_enabled ? 'Correct result (win, draw or loss)' : 'Correct call (home win, draw or away win)', String(s.outcome_points)]);
  if (s.scoreline_enabled && s.goal_penalty > 0) rows.push(['Each goal your score is out by', `−${s.goal_penalty}`]);
  if (s.scoreline_enabled && s.scorer_points > 0) rows.push(['Each correct goalscorer', String(s.scorer_points)]);
  if (s.scoreline_enabled && s.assist_points > 0) rows.push(['Each correct assist', String(s.assist_points)]);
  return rows;
}
