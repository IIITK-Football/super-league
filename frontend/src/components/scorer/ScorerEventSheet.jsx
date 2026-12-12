/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One event, added or corrected: type, team, the players involved, how a goal was scored, and the minute. Half time is
// corrected by its minute only. Removing it (voiding) needs a reason. A failed
// or refused save is said here, beside Save, and the sheet stays open; a stale version shows the saved event instead.
import { useState } from 'react';
import { Button, Field, Sheet } from '../ui';
import { playerOption } from './playerOption';
import { DETAILS, KINDS, KIND_NAMES, formProblem, isCard, otherTeam } from './scorerModel';

// `kinds`: the types that can be chosen (the referee's sheet offers the two cards only, SL-125).
export function ScorerEventSheet({ form, match, teams, squad, busy, error, onChange, onSave, onRemove, onClose, kinds = KINDS }) {
  const [reason, setReason] = useState(null);
  const close = () => { setReason(null); onClose(); };
  const open = Boolean(form);
  const editing = Boolean(form?.event_id);
  const label = editing ? 'Correct the event' : 'Add an event';
  if (!open) return <Sheet label={label} open={false} onClose={close} rise />;

  const ownGoal = form.kind === 'own_goal';
  const card = isCard(form.kind);
  const sub = form.kind === 'sub';
  const miss = form.kind === 'penalty_miss';
  const halfTime = form.kind === 'half_time';
  // An own goal is scored by a player of the other team; everything else by the side the sheet is about.
  const players = squad(ownGoal ? otherTeam(match, form.side) : form.side);
  const options = (list, none) => [{ value: '', label: none }, ...list.map(playerOption)];
  const problem = formProblem(form);
  // Changing the type or the team changes whose names can be chosen; a yellow turned red keeps its player.
  const keepsPlayer = (patch) => 'kind' in patch && !('side' in patch) && isCard(form.kind) && isCard(patch.kind);
  const set = (patch) => onChange({ ...form, ...patch, ...(('kind' in patch || 'side' in patch) && !keepsPlayer(patch) ? { player_id: '', assist_id: '', detail: '' } : {}) });
  const playerLabel = ownGoal ? 'Own goal by' : card ? 'Player' : sub ? 'Going off' : miss ? 'Taken by' : 'Scorer';

  return (
    <Sheet label={label} open onClose={close} rise>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!problem && !busy) onSave(); }}>
        <h2 data-sheet-grab className="display-italic m-0 text-h1">{editing ? `Correct: ${KIND_NAMES[form.kind]}` : KIND_NAMES[form.kind]}</h2>
        {!halfTime && (
          <>
            <Field label="Type" value={form.kind} onChange={(e) => set({ kind: e.target.value })} options={Object.entries(kinds).map(([value, text]) => ({ value, label: text }))} />
            <Field label={form.kind === 'goal' || ownGoal ? 'Goal for' : 'Team'} value={form.side} onChange={(e) => set({ side: e.target.value })} options={teams.map((t) => ({ value: t.id, label: t.name }))} />
            <Field label={playerLabel} value={form.player_id}
              onChange={(e) => onChange({ ...form, player_id: e.target.value, assist_id: e.target.value === form.assist_id ? '' : form.assist_id })}
              options={options(players, card || sub || miss ? 'Choose a player' : 'Not known yet')} />
            {(form.kind === 'goal' || sub) && (
              <Field label={sub ? 'Coming on' : 'Assist'} value={form.assist_id} onChange={(e) => onChange({ ...form, assist_id: e.target.value })}
                options={options(players.filter((p) => p.id !== form.player_id), sub ? 'Choose a player' : 'No assist')} />
            )}
            {form.kind === 'goal' && (
              <Field label="How" value={form.detail ?? ''} onChange={(e) => onChange({ ...form, detail: e.target.value })}
                options={[{ value: '', label: 'Not said' }, ...Object.entries(DETAILS).map(([value, text]) => ({ value, label: text }))]} />
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Minute" inputMode="numeric" value={form.minute} onChange={(e) => onChange({ ...form, minute: e.target.value.replace(/\D/g, '') })} />
          <Field label="Added time" inputMode="numeric" value={form.added} onChange={(e) => onChange({ ...form, added: e.target.value.replace(/\D/g, '') })} />
        </div>
        {error && <p role="alert" className="m-0 flex items-start gap-2 text-cell text-fg"><span aria-hidden="true" className="mt-[0.45em] size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
        <Button variant="primary" type="submit" loading={busy} disabled={Boolean(problem)} reason={problem ?? ' '}>{editing ? 'Save correction' : 'Record'}</Button>
        {editing && (reason === null
          ? <Button variant="danger" className="justify-self-start" onClick={() => setReason('')}>Remove event</Button>
          : (
            <div className="grid gap-3 border-t border-rule pt-4">
              <Field label="Why is it being removed?" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button variant="danger" className="justify-self-start" loading={busy} disabled={!reason.trim()} reason="Give a reason first."
                onClick={() => onRemove(reason.trim())}>Remove event</Button>
            </div>
          ))}
      </form>
    </Sheet>
  );
}
