/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Button, Choices, Field, Sheet, clockSpoken, useMatchClock } from '../ui';
import { nextStep } from './scorerModel';

// The scorer's clock (SL-122): the period and its ticking time, one button for the next whistle, and the corrections
// (pause, a minute either way, the board's added time). Before kick-off the scorer sets the half length; at a level
// full time they choose what follows. On the one-screen scorer (SL-123) the time sits in the sticky score bar; the steps are the ones the database allows.
// `compact`: the time itself is shown elsewhere (the scorer's sticky score bar), so only the period and its state are.
// `canFinish`: false for the referee (SL-125), who never ends the match: at full time the screen says the scorer confirms
// the result (or, at a level score, chooses extra time or penalties).
export function ScorerClock({ match, level, suggestedHalf, blocked, onStep, onFinish, compact = false, canFinish = true, canUndoKickoff = false, children }) {
  const clock = useMatchClock(match);
  const next = nextStep(clock, { level, afterLevel: match.after_level });
  const initialHalf = match.period === 'not_started' && !match.kickoff_undone_at ? suggestedHalf ?? match.half_minutes : match.half_minutes;
  const [half, setHalf] = useState(String(initialHalf ?? 45));
  const [choosing, setChoosing] = useState(false);
  const [undoing, setUndoing] = useState(null);
  // The referee stops at full time: the scorer ends the match or chooses extra time or penalties (then the referee runs
  // those periods too).
  const waitsForScorer = !canFinish && Boolean(next?.finish || next?.choose);
  const halfProblem = !/^\d+$/.test(half) || Number(half) < 1 || Number(half) > 60 ? 'Enter a half from 1 to 60 minutes.' : null;

  const press = () => {
    if (!next) return;
    if (next.choose) { setChoosing(true); return; }
    if (next.finish) { onFinish(); return; }
    if (next.step === 'start' && clock.period === 'not_started') onStep('start', { half_minutes: Number(half) }, 'Kick-off. The clock is running.');
    else onStep(next.step, undefined, `${next.label}.`);
  };
  const shift = (seconds) => onStep('set_clock', { seconds: Math.max(0, Math.round(clock.elapsed + seconds)) }, 'Clock corrected.');

  if (clock.expired) return (
    <section aria-label="Clock" className="grid gap-3 rounded-card bg-surface-card p-3">
      <p role="status" className="m-0">Match time limit reached. Awaiting result.</p>
      {canFinish && <Button variant="primary" {...blocked('clock')} onClick={onFinish}>Confirm result</Button>}
    </section>
  );

  return (
    <section aria-label="Clock" className="grid gap-3 rounded-card bg-surface-card p-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid">
          {compact ? (clock.playing && !clock.running && <p className="m-0 text-label font-bold uppercase text-accent">Clock stopped</p>) : (
            <p className="m-0 text-label font-bold uppercase text-fg-secondary">
              {clock.label}{clock.playing && !clock.running && ' · stopped'}
            </p>
          )}
          {!compact && (
            <p className="display-italic m-0 text-stat leading-none">
              <span className="sr-only">{clockSpoken(clock)}</span>
              <time aria-hidden="true" data-testid="scorer-clock" className="tabular-nums">{clock.playing ? clock.display : clock.short || '00:00'}</time>
            </p>
          )}
          {clock.playing && match.added_minutes != null && <p className="m-0 text-label font-bold text-fg-secondary">Board: +{match.added_minutes}</p>}
        </div>
        {clock.period === 'not_started' && (
          <Field className="w-24" label="Half (min)" inputMode="numeric" value={half} error={halfProblem} onChange={(e) => setHalf(e.target.value.replace(/\D/g, '').slice(0, 2))} />
        )}
      </div>
      {waitsForScorer && <p role="status" className="m-0 text-cell text-fg">Full time. The scorer confirms the result.</p>}
      {next && !waitsForScorer && (
        <Button variant={next.finish ? 'danger' : 'primary'} {...blocked('clock')} disabled={blocked('clock').disabled || (clock.period === 'not_started' && Boolean(halfProblem))} onClick={press}>
          {next.choose ? `${next.label}: what next?` : next.label}
        </Button>
      )}
      {clock.playing && (
        <div className="flex flex-wrap gap-2">
          <Button className="px-4" {...blocked('clock')} onClick={() => onStep(clock.running ? 'pause' : 'resume', undefined, clock.running ? 'Clock stopped.' : 'Clock running.')}>
            {clock.running ? 'Stop clock' : 'Restart clock'}
          </Button>
          <Button className="px-4" aria-label="One minute back" {...blocked('clock')} onClick={() => shift(-60)}>−1 min</Button>
          <Button className="px-4" aria-label="One minute on" {...blocked('clock')} onClick={() => shift(60)}>+1 min</Button>
          <Button className="px-4" aria-label="Board shows one more added minute" {...blocked('clock')}
            onClick={() => onStep('added', { minutes: Math.min(30, (match.added_minutes ?? 0) + 1) }, 'Added time shown.')}>Board +1</Button>
        </div>
      )}
      {clock.period === 'first_half' && match.live_deadline_at && canUndoKickoff && (
        <Button onClick={() => setUndoing(match.live_deadline_at)}>Undo kickoff</Button>
      )}
      <Sheet label="Undo kickoff" open={Boolean(undoing)} onClose={() => setUndoing(null)} rise>
        <div className="grid gap-4">
          <h2 data-sheet-grab className="display-italic m-0 text-h1">Undo kickoff?</h2>
          <p className="m-0 text-fg-secondary">The match will return to its scheduled state. Fantasy picks and team lineups stay locked.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" disabled={!canUndoKickoff} onClick={() => {
              setUndoing(null);
              onStep('undo_kickoff', { expected_deadline: undoing }, 'Kick-off undone.');
            }}>Confirm undo</Button>
            <Button onClick={() => setUndoing(null)}>Cancel</Button>
          </div>
        </div>
      </Sheet>
      {children}
      <AfterLevelSheet open={choosing} extraPlayed={Boolean(next?.extraPlayed)} onClose={() => setChoosing(false)}
        onChoose={(choice, extra) => {
          setChoosing(false);
          if (choice === 'finish') onFinish();
          else onStep('choose', choice === 'penalties' ? { choice } : { choice, extra_half_minutes: extra }, choice === 'penalties' ? 'Penalties. Record each kick below.' : 'Extra time. Kick it off when ready.');
        }} />
    </section>
  );
}

// At a level full time: extra time (then a shoot-out if still level), a shoot-out straight away, or a draw.
function AfterLevelSheet({ open, extraPlayed, onClose, onChoose }) {
  const [choice, setChoice] = useState(null);
  const [extra, setExtra] = useState('15');
  const choices = [
    ...(extraPlayed ? [] : [{ value: 'extra_time_then_penalties', label: 'Extra time, then penalties' }, { value: 'extra_time', label: 'Extra time only' }]),
    { value: 'penalties', label: 'Penalties' },
    { value: 'finish', label: 'End as a draw' },
  ];
  const needsExtra = choice === 'extra_time' || choice === 'extra_time_then_penalties';
  const extraProblem = needsExtra && (!/^\d+$/.test(extra) || Number(extra) < 1 || Number(extra) > 30) ? 'Enter a half of extra time from 1 to 30 minutes.' : null;
  const problem = !choice ? 'Choose what follows.' : extraProblem;
  return (
    <Sheet label="Level: what next?" open={open} onClose={onClose} rise>
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!problem) onChoose(choice, Number(extra)); }}>
        <h2 data-sheet-grab className="display-italic m-0 text-h1">{extraPlayed ? 'Level after extra time' : 'Level at full time'}</h2>
        <Choices label="What follows" required value={choice} onChange={setChoice} choices={choices} />
        {needsExtra && <Field label="Each half of extra time (minutes)" inputMode="numeric" value={extra} error={extraProblem} onChange={(e) => setExtra(e.target.value.replace(/\D/g, '').slice(0, 2))} />}
        <Button variant="primary" type="submit" disabled={Boolean(problem)} reason={problem ?? ' '}>Go on</Button>
      </form>
    </Sheet>
  );
}
