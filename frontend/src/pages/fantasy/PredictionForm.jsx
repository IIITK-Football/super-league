/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Choices, ErrorState, Field, Skeleton } from '../../components/ui';
import { DEFAULT_SETTINGS } from './settings';

const MAX_GOALS = 20;
const rowsFor = (rows, count) => Array.from({ length: count }, (_, i) => rows[i] ?? { scorer: '', assist: '' });
const playerName = (p) => `${p.name || `${p.first_name} ${p.last_name}`}${p.position ? ` (${p.position})` : ''}`;
const Note = ({ children }) => <p className="m-0 max-w-[60ch] p-3 text-base text-fg-muted">{children}</p>;

// Kick-off has passed, or the match is already being played.
export const hasStarted = (match, now = Date.now()) => match.status === 'live' || match.status === 'completed' || new Date(match.date).getTime() <= now;

const ScoreInput = ({ team, value, onChange }) => (
  <label className="grid justify-items-center gap-2">
    <span className="display line-clamp-2 text-center text-cell">{team}</span>
    <input type="number" inputMode="numeric" min="0" max={MAX_GOALS} value={value} placeholder="0" aria-label={`${team} goals`}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 2))}
      className="display-italic h-[72px] w-[88px] rounded-input border border-surface-input bg-surface-input text-center text-stat text-fg placeholder:text-fg-muted focus-visible:border-accent" />
  </label>
);

// One scorer and one assist for every goal predicted for a side.
function Goals({ team, rows, players, onChange }) {
  if (!rows.length) return null;
  const options = (list, first) => [...first, ...list.map((p) => ({ value: p.id, label: playerName(p) }))];
  const set = (at, field, value) => onChange(rows.map((row, i) => (i !== at ? row
    : { ...row, [field]: value, ...(field === 'scorer' && row.assist === value ? { assist: '' } : {}) })));
  return (
    <>
      {rows.map((row, i) => (
        <fieldset key={i} className="m-0 grid gap-3 border-0 border-t border-row-line p-0 pt-3 sm:grid-cols-2">
          <legend className="display float-left mb-1 text-label text-accent sm:col-span-2">{team} goal {i + 1}</legend>
          <Field label="Scorer" value={row.scorer} onChange={(e) => set(i, 'scorer', e.target.value)}
            options={options(players, [{ value: '', label: 'Choose the scorer' }])} className="clear-both" />
          <Field label="Assist" value={row.assist} onChange={(e) => set(i, 'assist', e.target.value)}
            options={options(players.filter((p) => p.id !== row.scorer), [{ value: '', label: 'Choose the assist' }, { value: 'Unassisted', label: 'Unassisted' }])} />
        </fieldset>
      ))}
    </>
  );
}

// A saved call, said in words.
export function callText(match, data, settings) {
  if (!settings.scoreline_enabled) {
    const named = { home: `${match.home.name} to win`, draw: 'a draw', away: `${match.away.name} to win` }[data.predicted_outcome];
    return named ?? '';
  }
  return data.predicted_home_score == null ? '' : `${data.predicted_home_score} - ${data.predicted_away_score}`;
}

// The prediction for one match: open until kick-off, saved once and changed until then. The season decides what is
// asked: a score with a scorer and assist for each goal, or a home win, a draw or an away win.
export function PredictionForm({ match, players, onSaved, settings = DEFAULT_SETTINGS }) {
  const [existing, setExisting] = useState({ loading: true, data: null, failed: false });
  const [score, setScore] = useState({ home: '', away: '' });
  const [outcome, setOutcome] = useState('');
  const [goals, setGoals] = useState({ home: [], away: [] });
  const [status, setStatus] = useState({ busy: false, error: '', done: false });
  const [changing, setChanging] = useState(false);
  const started = hasStarted(match);
  const byScore = settings.scoreline_enabled;

  const check = useCallback(() => {
    setExisting({ loading: true, data: null, failed: false });
    fetchApi(`/predictions/${match.id}`)
      .then((r) => setExisting({ loading: false, data: r.has_predicted ? r.data ?? {} : null, failed: false }))
      .catch(() => setExisting({ loading: false, data: null, failed: true }));
  }, [match.id]);
  useEffect(() => { if (!started) check(); }, [started, check]);

  const change = () => {
    const saved = existing.data;
    if (byScore && saved.predicted_home_score != null) {
      const home = Number(saved.predicted_home_score);
      const away = Number(saved.predicted_away_score);
      const scorers = saved.predicted_scorers ?? [];
      const assists = saved.predicted_assists ?? [];
      const take = (from, count) => Array.from({ length: count }, (_, i) => ({ scorer: scorers[from + i] ?? '', assist: assists[from + i] ?? 'Unassisted' }));
      setScore({ home: String(home), away: String(away) });
      setGoals({ home: take(0, home), away: take(home, away) });
    } else if (saved.predicted_outcome) setOutcome(saved.predicted_outcome);
    setChanging(true);
  };

  if (started) return <Note>This match has started, so predictions are closed.</Note>;
  if (existing.loading) return <div className="p-3"><Skeleton shape="card" count={1} label="Checking your prediction" /></div>;
  if (existing.failed) return <ErrorState thing="your prediction" onRetry={check} />;
  if (status.done) return <p role="status" className="m-0 p-3 text-base text-accent">Prediction locked in. Points follow once the match is graded.</p>;
  if (existing.data && !changing) {
    const said = callText(match, existing.data, settings);
    return (
      <div className="grid gap-3 p-3">
        <p className="m-0 max-w-[60ch] text-base text-fg-muted">You have predicted this match{said ? `: ${said}` : ''}. You can change it until kick-off.</p>
        <Button onClick={change} className="justify-self-start">Change prediction</Button>
      </div>
    );
  }

  const setSide = (side, value) => {
    setScore((s) => ({ ...s, [side]: value }));
    setGoals((g) => ({ ...g, [side]: rowsFor(g[side], Math.min(MAX_GOALS, Number(value) || 0)) }));
    setStatus((s) => ({ ...s, error: '' }));
  };
  const rows = [...goals.home, ...goals.away];
  const missing = !byScore ? (outcome ? '' : 'Pick a home win, a draw or an away win.')
    : score.home === '' || score.away === '' ? 'Enter both scores.'
    : rows.some((r) => !r.scorer || !r.assist) ? 'Choose a scorer and an assist for every goal.' : '';

  const submit = async (event) => {
    event.preventDefault();
    if (status.busy) return;
    if (missing) { setStatus({ busy: false, done: false, error: missing }); return; }
    setStatus({ busy: true, error: '', done: false });
    try {
      await fetchApi(`/predictions/${match.id}`, { method: 'POST', body: JSON.stringify(byScore ? {
        predicted_home_score: Number(score.home), predicted_away_score: Number(score.away),
        predicted_scorers: rows.map((r) => r.scorer), predicted_assists: rows.map((r) => r.assist).filter((a) => a !== 'Unassisted'),
      } : { predicted_outcome: outcome }) });
      setStatus({ busy: false, error: '', done: true });
      onSaved?.();
    } catch (failure) {
      setStatus({ busy: false, done: false, error: failure.message || 'Your prediction was not saved. Try again.' });
    }
  };
  const squad = (teamId) => players.filter((p) => (p.team_id || p.teams?.id) === teamId);

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-3">
      {!byScore && <Choices label="Your call" hideLabel value={outcome} onChange={(v) => { setOutcome(v); setStatus((x) => ({ ...x, error: '' })); }}
        choices={[{ value: 'home', label: 'Home win' }, { value: 'draw', label: 'Draw' }, { value: 'away', label: 'Away win' }]} />}
      {byScore && <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
        <ScoreInput team={match.home.name} value={score.home} onChange={(v) => setSide('home', v)} />
        <span aria-hidden="true" className="display mb-6 text-xl text-fg-secondary">–</span>
        <ScoreInput team={match.away.name} value={score.away} onChange={(v) => setSide('away', v)} />
      </div>}
      {byScore && <Goals team={match.home.name} rows={goals.home} players={squad(match.home.id)} onChange={(next) => setGoals((g) => ({ ...g, home: next }))} />}
      {byScore && <Goals team={match.away.name} rows={goals.away} players={squad(match.away.id)} onChange={(next) => setGoals((g) => ({ ...g, away: next }))} />}
      {status.error && <p role="alert" className="m-0 text-cell text-danger">{status.error}</p>}
      <Button type="submit" variant="primary" loading={status.busy} className="justify-self-stretch sm:justify-self-start">{existing.data ? 'Save change' : 'Lock in prediction'}</Button>
    </form>
  );
}
