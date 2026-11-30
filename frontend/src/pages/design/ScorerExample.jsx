/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A representative phone scorer in the same system. It sends nothing: every action changes this page only. The real
// workspace, its authorization and its requests (/admin/matches/live) are separate work.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLeague } from '../../context/LeagueContext';
import { useApi } from '../../hooks/useApi';
import { Button, Crest, EmptyState, ErrorState, Field, PillTabs, Sheet, Skeleton, StaleNote, minuteLabel } from '../../components/ui';
import { applyScorerAction, initialScorer, scoreOf } from './scorerState';

const STATES = [
  { key: 'live', label: 'Live' }, { key: 'loading', label: 'Loading' }, { key: 'none', label: 'No match' },
  { key: 'denied', label: 'Denied' }, { key: 'offline', label: 'Offline' }, { key: 'conflict', label: 'Conflict' },
  { key: 'success', label: 'Saved' },
];
const KINDS = { goal: 'Goal', own_goal: 'Own goal', yellow: 'Yellow card', red: 'Red card' };
const Card = ({ kind }) => <span aria-hidden="true" className={`inline-block h-4 w-3 rounded-[2px] ${kind === 'red' ? 'bg-card-red' : 'bg-card-yellow'}`} />;

export function ScorerExample() {
  const [params] = useSearchParams();
  const [view, setView] = useState(params.get('state') || 'live');
  const { seasonScope } = useLeague();
  const schedule = useApi('/schedule?limit=100');
  const roster = useApi('/players');
  const all = schedule.data?.data ?? [];
  const match = all.find((m) => m.status === 'live') ?? all[0];

  const [state, setState] = useState(null);
  const current = state?.matchId === match?.id ? state : initialScorer(match);
  const act = (action) => setState(applyScorerAction(current, action));
  const [form, setForm] = useState(null); // { kind, side, minute, playerId, eventId }
  const [reason, setReason] = useState(null);
  const [final, setFinal] = useState(false);
  const conflict = view === 'conflict';
  const offline = view === 'offline';
  const blocked = offline ? { disabled: true, 'aria-describedby': 'scorer-offline' } : {};

  const teamName = (side) => (side === 'home' ? match.home_team : match.away_team);
  const squad = (side) => (roster.data?.data ?? []).filter((p) => p.team_id === (side === 'home' ? match.home_team_id : match.away_team_id));
  const openForm = (kind, side) => { setReason(null); setForm({ kind, side, minute: String(current.minute), playerId: '' }); };
  const save = () => {
    const player = squad(form.side).find((p) => p.id === form.playerId);
    act({ type: form.eventId ? 'edit' : 'add', event: { id: form.eventId, kind: form.kind, side: form.side, minute: Number(form.minute) || current.minute, playerId: form.playerId, name: player?.name ?? null } });
    setForm(null);
  };

  let body;
  if (view === 'loading' || (view === 'live' && schedule.loading)) body = <Skeleton shape="row" count={6} delay={0} label="Loading the match" />;
  else if (view === 'denied') body = <ErrorState problem="You don't have scorer access to this match." />;
  else if (view !== 'none' && schedule.failure) body = <ErrorState thing="the match" onRetry={schedule.refetch} />;
  else if (view === 'none' || !match) body = <EmptyState body="No live or scheduled match is assigned to you." />;
  else {
    const score = scoreOf(current);
    body = (
      <>
        <section aria-label="Clock" className="grid justify-items-center gap-2 rounded-card bg-surface-card p-4">
          <p className="display-italic m-0 text-stat leading-none">{minuteLabel(current.minute)}</p>
          <p className="m-0 text-label font-bold uppercase text-fg-secondary">{current.final ? 'Full time' : current.half}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" {...blocked} onClick={() => act({ type: 'clock' })}>{current.running ? 'Pause' : 'Start'}</Button>
            <Button {...blocked} onClick={() => act({ type: 'half' })}>Half time</Button>
            <Button {...blocked} onClick={() => act({ type: 'minute', delta: -1 })} aria-label="One minute back">−1 min</Button>
            <Button {...blocked} onClick={() => act({ type: 'minute', delta: 1 })} aria-label="One minute on">+1 min</Button>
          </div>
        </section>
        <section aria-label="Score" className="grid grid-cols-2 gap-2">
          {['home', 'away'].map((side) => (
            <div key={side} className="grid justify-items-center gap-3 rounded-card bg-surface-card p-3 text-center">
              <Crest name={teamName(side)} size={44} />
              <p className="display m-0 grid min-h-[3em] content-center text-cell">{teamName(side)}</p>
              <p aria-live="polite" className="display-italic m-0 text-stat leading-none text-accent-text">{score[side]}</p>
              <Button variant="primary" className="h-14 w-full" {...blocked} onClick={() => openForm('goal', side)} aria-label={`Goal for ${teamName(side)}`}>Goal</Button>
              <div className="grid w-full grid-cols-3 gap-1">
                <Button className="w-full px-1" {...blocked} onClick={() => openForm('own_goal', side)} aria-label={`Own goal for ${teamName(side)}`}>OG</Button>
                {['yellow', 'red'].map((kind) => (
                  <Button key={kind} className="w-full px-1" {...blocked} onClick={() => openForm(kind, side)} aria-label={`${KINDS[kind]} for ${teamName(side)}`}><Card kind={kind} /></Button>
                ))}
              </div>
            </div>
          ))}
        </section>
        <section aria-label="Match events" className="rounded-card bg-surface-card p-2">
          {current.events.length === 0 ? <p className="m-0 p-3 text-cell text-fg-muted">Goals and cards you record appear here.</p> : (
            <ul className="m-0 list-none p-0">
              {[...current.events].sort((a, b) => b.minute - a.minute).map((e) => (
                <li key={e.id}>
                  <button type="button" disabled={offline} onClick={() => { setReason(null); setForm({ ...e, eventId: e.id, minute: String(e.minute) }); }}
                    className="row-hover grid min-h-[56px] w-full grid-cols-[48px_1fr_auto] items-center gap-2 border-b border-row-line px-2 text-left text-fg">
                    <span className="display-italic text-lg">{minuteLabel(e.minute)}</span>
                    <span><b className="block text-name">{e.name ?? 'Scorer not known yet'}</b><span className="block text-label text-fg-secondary">{KINDS[e.kind]} · {teamName(e.side)}</span></span>
                    <span className="text-label font-bold uppercase text-fg-secondary">Edit</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {/* Apart from the score controls, and never floating over them. */}
        <footer className="mt-6 grid justify-items-center border-t border-outline pt-6">
          <Button variant="danger" {...blocked} onClick={() => setFinal(true)}>Final whistle</Button>
        </footer>
      </>
    );
  }

  return (
    <div className="bg-surface-page">
      <div className="mx-auto max-w-[480px] px-3 pt-3">
        <PillTabs tabs={STATES} value={view} onChange={setView} label="Scorer state to review" idPrefix="scorer-state" className="flex-wrap sm:flex-wrap" />
        <p className="m-0 py-3 text-cell text-fg-muted">Example: actions here aren&apos;t sent.</p>
      </div>
      <div id={`scorer-state-panel-${view}`} role="tabpanel" aria-labelledby={`scorer-state-tab-${view}`} className="mx-auto grid max-w-[480px] gap-3 pb-6">
        <header className="grid min-h-nowbar content-center gap-1 border-b-2 border-cut-line px-4 py-2">
          <h2 className="display m-0 text-base">{match && view !== 'none' ? `${match.home_team} v ${match.away_team}` : 'Scoring'}</h2>
          <p className="m-0 text-label text-fg-secondary">{[seasonScope.divisionRecord?.name, seasonScope.season?.name].filter(Boolean).join(' · ')}</p>
          {offline && <StaleNote since="40s ago" />}
          {offline && <p id="scorer-offline" className="m-0 text-cell text-fg">Reconnect to record events.</p>}
          {view === 'success' && <p role="status" className="m-0 w-fit rounded-pill bg-success-bg px-3 py-1 text-cell text-success-fg">Goal saved.</p>}
        </header>
        <div className="grid gap-3 px-3">{body}</div>
      </div>

      {match && <>
        <Sheet label="Record an event" open={Boolean(form)} onClose={() => setForm(null)}>
          {form && (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <h2 className="display-italic m-0 text-h1">{KINDS[form.kind]}</h2>
              <p className="m-0 text-fg-muted">{teamName(form.side)}</p>
              <Field label="Player" value={form.playerId || ''} onChange={(e) => setForm({ ...form, playerId: e.target.value })}
                options={[{ value: '', label: 'Not known yet' }, ...squad(form.kind === 'own_goal' ? (form.side === 'home' ? 'away' : 'home') : form.side).map((p) => ({ value: p.id, label: p.name }))]} />
              <Field label="Minute" type="number" inputMode="numeric" min="1" max="130" value={form.minute} onChange={(e) => setForm({ ...form, minute: e.target.value })} />
              <Button variant="primary" type="submit" onClick={(e) => { e.preventDefault(); save(); }}>{form.eventId ? 'Save change' : 'Record'}</Button>
              {form.eventId && (reason === null
                ? <Button variant="danger" onClick={() => setReason('')}>Remove</Button>
                : <>
                  <Field label="Reason for removing" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <Button variant="danger" disabled={!reason.trim()} reason="Give a reason first." onClick={() => { act({ type: 'remove', id: form.eventId }); setForm(null); }}>Remove event</Button>
                </>)}
            </form>
          )}
        </Sheet>
        <Sheet label="Which goal should be removed?" open={conflict} onClose={() => setView('live')}>
          <h2 className="display-italic m-0 text-h1">Which goal should be removed?</h2>
          <p className="m-0 text-fg-muted">More than one goal could be the one you meant.</p>
          {['12′ · Scorer not known yet', '27′ · Scorer not known yet'].map((choice) => <Button key={choice} onClick={() => setView('success')}>{choice}</Button>)}
        </Sheet>
        <Sheet label="Final whistle" open={final} onClose={() => setFinal(false)}>
          <h2 className="display-italic m-0 text-h1">Final whistle</h2>
          <p className="m-0 text-fg-muted">{`${match.home_team} ${scoreOf(current).home}–${scoreOf(current).away} ${match.away_team}`}</p>
          <Button variant="primary" onClick={() => { act({ type: 'final' }); setFinal(false); }}>End match and lock scores</Button>
        </Sheet>
      </>}
    </div>
  );
}
