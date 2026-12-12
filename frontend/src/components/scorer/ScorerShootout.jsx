/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The penalty shoot-out on the scorer's phone, kick by kick. Each team has a row of marks in the order taken (● scored,
// ✕ missed) with its count, and a Kick button for its next turn. A mark opens its kick to correct the taker or the
// mark, or to remove it with a reason. The totals come from the kicks; nothing here is typed in.
import { useState } from 'react';
import { Button, Choices, Field, Sheet } from '../ui';
import { cn } from '../../utils/cn';

export function KickMark({ scored, className }) {
  return (
    <span aria-hidden="true" className={cn('inline-grid size-7 place-items-center rounded-full text-cell font-bold leading-none',
      scored ? 'bg-accent text-fg-on-accent' : 'border-2 border-danger text-danger', className)}>
      {scored ? '●' : '✕'}
    </span>
  );
}

export function ScorerShootout({ teams, shootout, name, blocked, onNew, onOpen, children }) {
  const rows = [{ team: teams[0], kicks: shootout.home, scored: shootout.homeScored }, { team: teams[1], kicks: shootout.away, scored: shootout.awayScored }];
  const level = shootout.homeScored === shootout.awayScored;
  return (
    <section aria-labelledby="scorer-shootout" className="grid gap-3 rounded-card bg-surface-card p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="scorer-shootout" className="display m-0 text-card-title">Shoot-out</h2>
        {shootout.any && (
          <p aria-live="polite" className="display-italic m-0 text-h2 leading-none tabular-nums text-accent">
            {shootout.homeScored}–{shootout.awayScored}
          </p>
        )}
      </div>
      {!shootout.any && <p className="m-0 text-cell text-fg-muted">Level at full time. Record each kick as it is taken: who took it, scored or missed.</p>}
      {shootout.any && level && <p className="m-0 text-cell text-fg-muted">Level so far. Keep recording until one side wins.</p>}
      <ul className="m-0 grid list-none gap-3 p-0">
        {rows.map(({ team, kicks, scored }) => (
          <li key={team.id} className="grid gap-2 border-t border-row-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <p title={team.name} className="display m-0 min-w-0 truncate text-cell">{team.short}</p>
              <span className="display-italic text-lg tabular-nums">{scored}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {kicks.map((k, i) => (
                <button key={k.id} type="button" onClick={() => onOpen(k)} {...blocked('shootout')}
                  aria-label={`${team.name} kick ${i + 1}: ${name(k.player_id)}, ${k.kick_scored ? 'scored' : 'missed'}. Correct`}
                  className="grid size-11 place-items-center rounded-full bg-transparent disabled:opacity-55">
                  <KickMark scored={k.kick_scored} />
                </button>
              ))}
              <Button className="min-h-target px-3 text-cell" aria-label={`Next kick for ${team.name}`} {...blocked('shootout')} onClick={() => onNew(team)}>
                Kick {kicks.length + 1}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

// One kick, new or corrected: who took it and whether it went in. Removing it needs a reason.
export function ScorerKickSheet({ form, team, squad, busy, error, onChange, onSave, onRemove, onClose }) {
  const [reason, setReason] = useState(null);
  const close = () => { setReason(null); onClose(); };
  const editing = Boolean(form?.event_id);
  const label = editing ? 'Correct the kick' : 'Record a kick';
  if (!form) return <Sheet label={label} open={false} onClose={close} rise />;
  const players = squad(form.team_id);
  const problem = !form.player_id ? 'Choose who took the kick.' : !form.scored ? 'Say whether it went in.' : null;
  return (
    <Sheet label={label} open onClose={close} rise>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!problem && !busy) onSave(); }}>
        <h2 data-sheet-grab className="display-italic m-0 text-h1">{editing ? `Correct kick ${form.number}` : `Kick ${form.number}`}</h2>
        <p className="m-0 text-cell text-fg-secondary">{team?.name}</p>
        <Field label="Taken by" value={form.player_id} onChange={(e) => onChange({ ...form, player_id: e.target.value })}
          options={[{ value: '', label: 'Choose a player' }, ...players.map((p) => ({ value: p.id, label: p.jersey_number === null || p.jersey_number === undefined ? p.name : `${p.jersey_number} · ${p.name}` }))]} />
        <Choices label="Kick" required value={form.scored} onChange={(scored) => onChange({ ...form, scored })}
          choices={[{ value: 'scored', label: 'Scored' }, { value: 'missed', label: 'Missed' }]} />
        {error && <p role="alert" className="m-0 flex items-start gap-2 text-cell text-fg"><span aria-hidden="true" className="mt-[0.45em] size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
        <Button variant="primary" type="submit" loading={busy} disabled={Boolean(problem)} reason={problem ?? ' '}>{editing ? 'Save correction' : 'Record'}</Button>
        {editing && (reason === null
          ? <Button variant="danger" className="justify-self-start" onClick={() => setReason('')}>Remove kick</Button>
          : (
            <div className="grid gap-3 border-t border-rule pt-4">
              <Field label="Why is it being removed?" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button variant="danger" className="justify-self-start" loading={busy} disabled={!reason.trim()} reason="Give a reason first."
                onClick={() => onRemove(reason.trim())}>Remove kick</Button>
            </div>
          ))}
      </form>
    </Sheet>
  );
}
