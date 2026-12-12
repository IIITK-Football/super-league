/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The final whistle, and the result's corrections after it. A played match ends at the score its events give, with the
// shoot-out, when it is level, recorded kick by kick after the final whistle (the Shoot-out panel): with kicks the sheet
// shows their count and sends no totals. Totals typed in before kicks existed stay correctable here. A walkover or
// forfeit is awarded instead, with its score and a required reason, once no goal stands. After full time the same sheet
// corrects the shoot-out totals typed in or the awarded result.
import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button, Choices, Field, Sheet, Switch } from '../ui';
import { resultRequests } from './scorerModel';

function Stepper({ label, value, onChange }) {
  return (
    <div className="grid gap-2">
      <span className="text-label font-bold uppercase text-fg-secondary">{label}</span>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
        <Button className="px-3" aria-label={`${label}: one fewer`} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}><Minus aria-hidden="true" className="size-4" /></Button>
        <output aria-label={label} className="display-italic text-center text-stat leading-none tabular-nums">{value}</output>
        <Button className="px-3" aria-label={`${label}: one more`} disabled={value >= 99} onClick={() => onChange(Math.min(99, value + 1))}><Plus aria-hidden="true" className="size-4" /></Button>
      </div>
    </div>
  );
}

const startFrom = (match) => {
  const awarded = match.result_kind && match.result_kind !== 'played';
  const shootout = match.home_penalties !== null && match.home_penalties !== undefined;
  return {
    kind: match.result_kind || 'played',
    winner: awarded && match.away_score > match.home_score ? 'away' : 'home',
    home: awarded ? match.home_score : 3,
    away: awarded ? match.away_score : 0,
    reason: match.result_reason ?? '',
    shootout,
    homePens: shootout ? match.home_penalties : 0,
    awayPens: shootout ? match.away_penalties : 0,
  };
};

export function ScorerResultSheet({ open, match, teams, goals, score, kicks = null, busy, error, onSave, onClose }) {
  if (!open) return <Sheet label="Result" open={false} onClose={onClose} rise />;
  return <ResultForm match={match} teams={teams} goals={goals} score={score} kicks={kicks} busy={busy} error={error} onSave={onSave} onClose={onClose} />;
}

function ResultForm({ match, teams, goals, score, kicks, busy, error, onSave, onClose }) {
  const closing = match.status !== 'completed';
  const [draft, setDraft] = useState(() => startFrom(match));
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const awarded = draft.kind !== 'played';
  const level = score.home === score.away;
  const [home, away] = teams;

  let problem = null;
  if (awarded && goals > 0) problem = goals === 1 ? 'One goal stands. Remove it from the timeline before awarding the result.' : `${goals} goals stand. Remove them from the timeline before awarding the result.`;
  else if (awarded && !draft.reason.trim()) problem = 'Give the reason for the awarded result.';
  const requests = problem ? [] : resultRequests(match, draft, closing, Boolean(kicks));
  // Totals by hand only where they were typed in before; a new shoot-out is recorded kick by kick.
  const typedBefore = !kicks && match.home_penalties !== null && match.home_penalties !== undefined;
  if (!problem && !closing && !requests.length) problem = 'Nothing has changed.';

  const pickWinner = (winner) => set({ winner, home: winner === 'home' ? Math.max(draft.home, draft.away) : Math.min(draft.home, draft.away), away: winner === 'away' ? Math.max(draft.home, draft.away) : Math.min(draft.home, draft.away) });

  return (
    <Sheet label={closing ? 'Final whistle' : 'Correct the result'} open onClose={onClose} rise>
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!problem && !busy) onSave(requests); }}>
        <h2 data-sheet-grab className="display-italic m-0 text-h1">{closing ? 'Final whistle' : 'Correct the result'}</h2>
        <Choices label="Result" required value={draft.kind} onChange={(kind) => set({ kind })}
          choices={[{ value: 'played', label: 'Played' }, { value: 'walkover', label: 'Walkover' }, { value: 'forfeit', label: 'Forfeit' }]} />
        {!awarded ? (
          <>
            <p className="m-0 text-base text-fg">
              <span className="text-fg-secondary">{home.name}</span> <b className="display-italic tabular-nums">{score.home}–{score.away}</b> <span className="text-fg-secondary">{away.name}</span>
            </p>
            {kicks && (
              <p className="m-0 text-cell text-fg">
                Shoot-out, from the kicks: <b className="display-italic tabular-nums">{kicks.homeScored}–{kicks.awayScored}</b>. Correct a kick in the Shoot-out panel.
              </p>
            )}
            {!kicks && !typedBefore && level && (
              <p className="m-0 text-cell text-fg-muted">Level. {closing ? 'After the final whistle, record a shoot-out kick by kick.' : 'Record a shoot-out kick by kick in the Shoot-out panel.'}</p>
            )}
            {typedBefore && (
              <Switch checked={draft.shootout} onChange={(e) => set({ shootout: e.target.checked })}>Decided by a penalty shootout</Switch>
            )}
            {draft.shootout && (
              <div className="grid grid-cols-2 gap-4">
                <Stepper label={`${home.name} penalties`} value={draft.homePens} onChange={(homePens) => set({ homePens })} />
                <Stepper label={`${away.name} penalties`} value={draft.awayPens} onChange={(awayPens) => set({ awayPens })} />
              </div>
            )}
          </>
        ) : (
          <>
            <Choices label="Awarded to" required value={draft.winner} onChange={pickWinner}
              choices={[{ value: 'home', label: home.name }, { value: 'away', label: away.name }]} />
            <div className="grid grid-cols-2 gap-4">
              <Stepper label={`${home.name} score`} value={draft.home} onChange={(v) => set({ home: v })} />
              <Stepper label={`${away.name} score`} value={draft.away} onChange={(v) => set({ away: v })} />
            </div>
            <Field label="Reason" value={draft.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="For example: the away side did not turn up" />
          </>
        )}
        {error && <p role="alert" className="m-0 flex items-start gap-2 text-cell text-fg"><span aria-hidden="true" className="mt-[0.45em] size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
        <Button variant="primary" type="submit" loading={busy} disabled={Boolean(problem)} reason={problem ?? ' '}>
          {closing ? (awarded ? 'Award and end the match' : 'End the match') : 'Save the result'}
        </Button>
      </form>
    </Sheet>
  );
}
