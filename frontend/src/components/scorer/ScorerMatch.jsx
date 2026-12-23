/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One match on the scorer's phone, on one screen (SL-123). A sticky bar keeps the score, the period and its seconds
// clock in view; under it the tabs Live (the next whistle, Goal, Card and More for each team, Undo for the last thing
// recorded, the clock's corrections), Events (every event, to correct or remove), Shoot-out (once penalties apply) and
// Result. The read, the phone's queue and the requests are useScorerMatch's; every change is one request to the live
// route, and the match is read again after it. A refused or failed save says so beside the control that sent it.
import { ResultPoster } from '../poster/ResultPoster';
import { MatchScore } from '../ui/MatchScore';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button, Crest, ErrorState, LiveDot, PillTabs, Sheet, Skeleton, StaleNote, clockSpoken, useMatchClock } from '../ui';
import { ScorerEventSheet } from './ScorerEventSheet';
import { ScorerClock } from './ScorerClock';
import { ScorerResultSheet } from './ScorerResultSheet';
import { PERIOD_LABELS, clockAt, clockRequest } from '../../lib/matchClock';
import { ScorerKickSheet, ScorerShootout } from './ScorerShootout';
import { failureText } from './scorerApi';
import { PARKED, useScorerMatch } from './useScorerMatch';
import { discardAction, goalOffline, resubmitAction, takeBackOffline, unsentText } from './offlineQueue';
import {
  DETAILS, KIND_NAMES, countsFor, eventFields, formOf, isGoal, isKick, kickRequest, kicksOf, minuteText, newestFirst, shootoutOf,
} from './scorerModel';

const CLOCK_LABELS = { start: 'Kick-off', pause: 'Clock stopped', resume: 'Clock restarted', set_clock: 'Clock corrected', end: 'Whistle', choose: 'Extra time or penalties', added: 'Added time', half_minutes: 'Half length' };

// What a queued change says in the list.
function labelOf(body, teamName) {
  switch (body.action) {
    case 'add_event':
      if (body.event.kind === 'shootout_kick') return `Kick ${body.event.kick_order ?? ''} for ${teamName(body.event.team_id)}, ${body.event.kick_scored ? 'scored' : 'missed'}`;
      return `${KIND_NAMES[body.event.kind] ?? 'Event'} for ${teamName(body.event.team_id)}${body.event.minute !== undefined && body.event.minute !== null ? `, ${body.event.minute}′` : ''}`;
    case 'edit_event': return 'Event corrected';
    case 'void_event': return 'Event removed';
    case 'clock': return CLOCK_LABELS[body.step] ?? 'Clock';
    case 'half_time': return 'Half time';
    case 'close_match': return 'Final whistle';
    case 'set_penalties': return 'Shootout totals';
    case 'award_result': return 'Result awarded';
    default: return 'Change';
  }
}

const CardGlyph = ({ kind }) => <span aria-hidden="true" className={`inline-block h-4 w-3 rounded-[2px] ${kind === 'red' ? 'bg-danger' : 'bg-card-yellow'}`} />;
// A small mark beside an event that is not a goal: a card, a substitution (⇅) or a missed penalty (✕).
const EventGlyph = ({ kind }) => {
  if (kind === 'yellow' || kind === 'red') return <CardGlyph kind={kind} />;
  if (kind === 'sub') return <span aria-hidden="true" className="text-cell text-accent">⇅</span>;
  if (kind === 'penalty_miss') return <span aria-hidden="true" className="text-cell text-danger">✕</span>;
  return null;
};

export function Notice({ notice, area, children }) {
  if (!notice || notice.area !== area) return null;
  return notice.ok
    ? <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-cell text-fg">{notice.text}{children}</div>
    : <p role="alert" className="m-0 flex items-start gap-2 text-cell text-fg"><span aria-hidden="true" className="mt-[0.45em] size-2 shrink-0 rounded-full bg-danger" />{notice.text}</p>;
}

// `back` ({ label, onClick }) replaces the way back to the scorer's list where the match is shown inside another page
// (the dictator's Matches).
export function ScorerMatch({ matchId, back }) {
  const [lastEvent, setLastEvent] = useState(null); // the event just recorded on this phone: { event, text, unknown }
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [choose, setChoose] = useState(null); // goals to pick from when -1 has no goal without a scorer
  const [result, setResult] = useState(false);
  const [resultError, setResultError] = useState('');
  const [kickForm, setKickForm] = useState(null); // the shoot-out kick being recorded or corrected
  const [kickError, setKickError] = useState('');
  const [tab, setTab] = useState(null);
  const sheetOpen = Boolean(form || choose || result || kickForm);
  const teamNameRef = useRef(() => '');
  const m = useScorerMatch(matchId, { paused: sheetOpen, describe: (body) => labelOf(body, teamNameRef.current) });
  const { state, setState, store, storeRef, setStore, view, load, sync, syncing, busy, setBusy, notice, setNotice, readOnly, stale, staleFor, blocked, enqueue, mustQueue, send, run, waiting, clashes, refused } = m;

  if (state.status === 'loading') return <Skeleton shape="scoreline" label="Loading the match" />;
  if (state.status === 'denied') {
    // Refused: what this phone could not send stays readable, so it can be passed on.
    return (
      <div className="grid gap-3">
        <BackLink back={back} />
        <ErrorState problem="You are not assigned to score this match. A dictator can assign you to it or to its season." />
        {store.readOnly && <SyncPanel store={store} waiting={0} syncing={false} clashes={[]} refused={[]} readOnly={store.readOnly} match={store.snapshot?.match}
          describe={() => ''} onSend={() => {}} onDiscard={() => {}} onResubmit={() => {}} onClear={() => setStore({ ...storeRef.current, readOnly: null })} />}
      </div>
    );
  }
  if (state.status === 'missing') return <><BackLink back={back} /><ErrorState problem="This match does not exist any more." /></>;
  if (state.status === 'signed-out') return <ErrorState problem="Your session has ended. Sign in again to keep scoring." />;
  if (state.status === 'error') return <><BackLink back={back} /><ErrorState thing="the match" onRetry={() => { setState((s) => ({ ...s, status: 'loading' })); load(); }} /></>;

  const { match, events, players } = view;
  const teams = [
    { id: match.home_team_id, side: 'home', name: match.home?.name ?? 'Home', short: match.home?.short_name || match.home?.name || 'Home', logoUrl: match.home?.logo_url, color: match.home?.team_color },
    { id: match.away_team_id, side: 'away', name: match.away?.name ?? 'Away', short: match.away?.short_name || match.away?.name || 'Away', logoUrl: match.away?.logo_url, color: match.away?.team_color },
  ];
  const teamName = (id) => teams.find((t) => t.id === id)?.name ?? '';
  teamNameRef.current = teamName;
  const name = (id) => players.find((p) => p.id === id)?.name ?? 'Unknown player';
  const squad = (teamId) => players.filter((p) => p.team_id === teamId);
  // The minute a new event takes, from the clock at this moment (SL-122); outside a period, the last minute reached.
  const clockNow = clockAt(match);
  const clock = { minute: clockNow.minute ?? 0, added: clockNow.added };
  const done = match.status === 'completed';
  const awarded = match.result_kind && match.result_kind !== 'played';
  const goals = events.filter((e) => isGoal(e.kind));
  const fromEvents = { home: goals.filter((e) => countsFor(e, match) === match.home_team_id).length, away: goals.filter((e) => countsFor(e, match) === match.away_team_id).length };
  const blank = events.filter((e) => e.kind === 'goal' && !e.player_id).length;

  // The last thing recorded on this phone can be taken back in one tap.
  const recorded = (event, text) => setLastEvent({ event, text, unknown: event.kind === 'goal' && !event.player_id });
  const goal = async (team) => {
    setLastEvent(null);
    // A goal is an event with its own id, so a second delivery records nothing more.
    const body = goalOffline(match, team.side, clock.minute, clock.added);
    const answer = await run('score', body, { okText: () => `Goal for ${team.name}. Scorer not known yet.` });
    if (answer.ok) recorded(answer.event ?? { ...body.event, version: 1, player_id: null, assist_player_id: null, added_minute: clock.added ?? null }, `Goal for ${team.name}`);
  };
  const takeBack = async (team) => {
    setLastEvent(null);
    if (mustQueue()) {
      const plan = takeBackOffline({ match, events }, team.side);
      if (plan.body) enqueue(plan.body, 'score');
      else if (plan.candidates.length) setChoose({ team, candidates: plan.candidates });
      return;
    }
    const answer = await run('score', { action: 'score_step', side: team.side, delta: -1 });
    if (answer.status === 409 && answer.candidates) setChoose({ team, candidates: answer.candidates });
  };
  const undo = async () => {
    const { event, text } = lastEvent;
    setLastEvent(null);
    await run('score', { action: 'void_event', event_id: event.id, version: event.version ?? 1, reason: 'Undone straight after it was recorded' }, { okText: () => `${text}: undone.` });
  };
  const removeChosen = async (event) => {
    setChoose(null);
    await run('score', { action: 'void_event', event_id: event.id, version: event.version, reason: 'Score corrected (-1)' }, { okText: () => 'Goal removed.' });
  };

  const openNew = (kind, teamId) => { setFormError(''); setForm({ kind, side: teamId, player_id: '', assist_id: '', minute: String(clock.minute), added: clock.added ? String(clock.added) : '' }); };
  const openEvent = (event) => { setFormError(''); setLastEvent(null); setForm(formOf(event, match)); };
  // A sheet's change. A new event recorded from Live can be undone there; one from Events is said in Events.
  const saveForm = async (body) => {
    const area = form?.from === 'live' ? 'score' : 'events';
    const isNew = body.action === 'add_event';
    const text = isNew ? `${KIND_NAMES[body.event.kind] ?? 'Event'} for ${teamName(body.event.team_id)}` : null;
    if (mustQueue()) {
      enqueue(body);
      setForm(null);
      setNotice({ area, ok: true, text: PARKED });
      if (isNew && area === 'score') recorded({ ...body.event, version: 1 }, text);
      return;
    }
    setBusy('sheet');
    setFormError('');
    const answer = await send(body);
    if (answer.status === 0) {
      setForm(null);
      setNotice({ area, ok: true, text: PARKED });
      if (isNew && area === 'score') recorded({ ...body.event, version: 1 }, text);
    } else if (answer.ok) {
      setForm(null);
      setNotice({ area, ok: true, text: answer.message });
      if (isNew && area === 'score') recorded(answer.event ?? { ...body.event, version: 1 }, text);
    } else if (answer.status === 409 && answer.event) {
      // Someone else changed it: show the saved event, with its version, so the scorer decides again.
      setForm(answer.event.voided_at ? null : formOf(answer.event, match));
      if (answer.event.voided_at) setNotice({ area, ok: false, text: 'That event was already removed.' });
      else setFormError('This event changed since you opened it. It now shows what is saved; make your change again.');
    } else setFormError(failureText(answer));
    await load(true);
    setBusy(null);
  };
  const save = () => {
    const fields = eventFields(form, match);
    saveForm(form.event_id
      ? { action: 'edit_event', event_id: form.event_id, version: form.version, changes: fields }
      : { action: 'add_event', event: { id: crypto.randomUUID(), ...fields } });
  };
  const remove = (reason) => saveForm({ action: 'void_event', event_id: form.event_id, version: form.version, reason });

  // A shoot-out kick: the next turn of a team, or a kick already recorded (its number is its place in the team's row).
  const kickFormOf = (kick) => ({
    event_id: kick.id, version: kick.version, team_id: kick.team_id, player_id: kick.player_id ?? '', scored: kick.kick_scored ? 'scored' : 'missed',
    number: kicksOf(events, kick.team_id).findIndex((k) => k.id === kick.id) + 1 || kick.kick_order,
  });
  const openKick = (team) => { setKickError(''); setLastEvent(null); setKickForm({ team_id: team.id, player_id: '', scored: '', number: kicksOf(events, team.id).length + 1 }); };
  const saveKick = async (body) => {
    if (mustQueue()) { enqueue(body); setKickForm(null); setNotice({ area: 'shootout', ok: true, text: PARKED }); return; }
    setBusy('kick');
    setKickError('');
    const answer = await send(body);
    if (answer.status === 0) { setKickForm(null); setNotice({ area: 'shootout', ok: true, text: PARKED }); }
    else if (answer.ok) { setKickForm(null); setNotice({ area: 'shootout', ok: true, text: answer.message }); }
    else if (answer.status === 409 && answer.event) {
      setKickForm(answer.event.voided_at ? null : kickFormOf(answer.event));
      if (answer.event.voided_at) setNotice({ area: 'shootout', ok: false, text: 'That kick was already removed.' });
      else setKickError('This kick changed since you opened it. It now shows what is saved; make your change again.');
    } else setKickError(failureText(answer));
    await load(true);
    setBusy(null);
  };

  const saveResult = async (requests) => {
    if (mustQueue()) {
      requests.forEach((body) => enqueue(body));
      setResult(false);
      setNotice({ area: 'result', ok: true, text: PARKED });
      return;
    }
    setBusy('result');
    setResultError('');
    let failed = null;
    let last = null;
    for (const [i, body] of requests.entries()) {
      last = await send(body);
      if (last.status === 0) { requests.slice(i + 1).forEach((rest) => enqueue(rest)); last = { ok: true, message: PARKED }; break; }
      if (!last.ok) { failed = last; break; }
    }
    if (failed) setResultError(failureText(failed));
    else { setResult(false); setNotice({ area: 'result', ok: true, text: last?.message ?? 'Saved.' }); setTab(null); }
    await load(true);
    setBusy(null);
  };
  const openResult = () => { setResultError(''); setResult(true); };

  const where = [match.division?.name, match.season?.name].filter(Boolean).join(' · ');
  // The shoot-out: kick by kick once penalties apply (or a kick is already recorded). A match whose totals were typed
  // in before (no kicks) keeps them; the result sheet corrects those.
  const shootout = shootoutOf(events, match);
  const handTotals = !shootout.any && match.home_penalties !== null && match.home_penalties !== undefined;
  const showShootout = !awarded && (shootout.any || match.period === 'penalties' || (done && fromEvents.home === fromEvents.away && !handTotals));
  const pens = shootout.any ? `${shootout.homeScored}–${shootout.awayScored}` : handTotals ? `${match.home_penalties}–${match.away_penalties}` : null;
  const listed = events.filter((e) => !isKick(e));
  const recent = newestFirst(listed).slice(0, 3);
  const tabs = [
    { key: 'live', label: 'Live' },
    { key: 'events', label: listed.length ? `Events · ${listed.length}` : 'Events' },
    { key: 'shootout', label: 'Shoot-out', hidden: !showShootout },
    { key: 'result', label: 'Result' },
  ];
  const defaultTab = showShootout && (match.period === 'penalties' || done) ? 'shootout' : awarded || done ? 'result' : 'live';
  // A manual choice applies until the match moves to a different scoring screen.
  const shown = tab?.defaultTab === defaultTab && (tab.key !== 'shootout' || showShootout) ? tab.key : defaultTab;
  const selectTab = (key) => setTab({ key, defaultTab });
  const live = match.status === 'live';
  const periodText = done ? 'Full time' : awarded ? 'Awarded' : PERIOD_LABELS[match.period] ?? (live ? 'Live' : 'Not started');
  const eventRow = (e) => <EventRow key={e.id} e={e} match={match} name={name} teamName={teamName} disabled={Boolean(readOnly) || Boolean(busy)} onOpen={openEvent} />;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <BackLink back={back} />
      <header className="grid min-w-0 grid-cols-1 gap-1">
        <h1 className="display m-0 [overflow-wrap:anywhere] text-card-title laptop:text-h2">{teams[0].name} v {teams[1].name}</h1>
        {where && <p className="m-0 text-label text-fg-secondary">{where}</p>}
        {stale && !readOnly && <><StaleNote since={staleFor} /><p id="scorer-stale" className="m-0 text-cell text-fg">Offline. Keep recording: changes stay on this phone and are sent when the connection returns.</p></>}
      </header>

      <SyncPanel store={store} waiting={waiting} syncing={syncing} clashes={clashes} refused={refused} readOnly={readOnly} match={match}
        describe={(e) => `${minuteText(e)} ${e.player_id ? name(e.player_id) : isGoal(e.kind) ? 'scorer not known' : ''} · ${KIND_NAMES[e.kind] ?? ''}`}
        onSend={sync} onDiscard={(id) => setStore(discardAction(storeRef.current, id))}
        onResubmit={(id) => { setStore(resubmitAction(storeRef.current, id)); sync(); }}
        onClear={() => setStore({ ...storeRef.current, readOnly: null, actions: storeRef.current.actions.filter((a) => a.state !== 'rejected') })} />

      {done && !readOnly && (
        <ResultPoster matchId={match.id} ready={!stale && !syncing && !busy && !store.actions.some((a) => a.state !== 'rejected')}
          score={`${match.home_score}-${match.away_score}-${match.home_penalties}-${match.away_penalties}`} />
      )}

      {/* The score, the period and its clock stay in view while the rest scrolls under them. */}
      <section aria-label="Score" className="sticky top-(--chrome-y,56px) z-(--z-content) -mx-1 grid gap-1 rounded-card border border-rule bg-surface-sheet px-3 py-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          {[teams[0], null, teams[1]].map((team) => (team === null ? (
            <div key="score" className="grid justify-items-center">
              <p aria-live="polite" aria-label={`Score ${match.home_score ?? 0} to ${match.away_score ?? 0}`} className="display-italic m-0 whitespace-nowrap text-livescore leading-none tabular-nums text-accent">
                <MatchScore home={match.home_score ?? 0} away={match.away_score ?? 0} />
              </p>
              {pens && <p className="m-0 whitespace-nowrap text-note text-fg-secondary">{pens} pens</p>}
            </div>
          ) : (
            <div key={team.id} className={`flex min-w-0 items-center gap-2 ${team.side === 'away' ? 'flex-row-reverse text-right' : ''}`}>
              <span className="shrink-0 max-[359px]:hidden"><Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={28} /></span>
              <p title={team.name} className="display m-0 min-w-0 truncate text-cell">{team.short}</p>
            </div>
          )))}
        </div>
        <p className="m-0 flex items-center justify-center gap-2 text-label font-bold uppercase text-fg-secondary">
          {live && !done && <LiveDot />}
          <span>{periodText}</span>
          {!done && !awarded && <BarClock match={match} />}
        </p>
      </section>

      <PillTabs fit tabs={tabs} value={shown} onChange={selectTab} label="Scoring" idPrefix="scorer" />

      {shown === 'live' && (
        <div role="tabpanel" id="scorer-panel-live" aria-labelledby="scorer-tab-live" className="grid gap-3">
          {!done && !awarded && (
            <ScorerClock match={match} level={fromEvents.home === fromEvents.away} suggestedHalf={state.data.suggested_half_minutes} blocked={blocked} compact
              canUndoKickoff={events.length === 0 && (match.events_version ?? 0) === 0 && !mustQueue() && !syncing && !busy && !readOnly}
              onStep={(step, args, okText) => run('clock', clockRequest(step, args), { okText: () => okText, onlineOnly: step === 'undo_kickoff' })}
              onFinish={openResult}>
              <Notice notice={notice} area="clock" />
            </ScorerClock>
          )}
          {awarded ? <p className="m-0 text-cell text-fg">{match.result_kind === 'walkover' ? 'Walkover' : 'Forfeit'} awarded: {match.result_reason}</p> : (
            <section aria-label="Record" className="grid gap-3 rounded-card bg-surface-card p-3">
              <div className="grid grid-cols-2 gap-3">
                {teams.map((team) => (
                  <div key={team.id} className="grid content-start gap-2">
                    <p className="display m-0 truncate text-center text-label text-fg-secondary">{team.short}</p>
                    <Button variant="primary" className="h-16 w-full px-2" aria-label={`Goal for ${team.name}`} {...blocked('score')} onClick={() => goal(team)}>Goal</Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button className="w-full gap-0.5 px-1" aria-label={`Card for ${team.name}`} {...blocked('score')} onClick={() => { openNew('yellow', team.id); setForm((f) => ({ ...f, from: 'live' })); }}><CardGlyph kind="yellow" /><CardGlyph kind="red" /></Button>
                      <Button className="w-full px-1" aria-label={`Substitution or missed penalty for ${team.name}`} {...blocked('score')} onClick={() => { openNew('sub', team.id); setForm((f) => ({ ...f, from: 'live' })); }}>More</Button>
                    </div>
                    <Button className="min-h-target w-full px-1 text-label" aria-label={`Take a goal from ${team.name}`} {...blocked('score')} onClick={() => takeBack(team)}>−1 goal</Button>
                  </div>
                ))}
              </div>
              <Notice notice={notice} area="score">
                {lastEvent && (
                  <span className="flex gap-2">
                    {lastEvent.unknown && <Button className="min-h-target px-3 text-cell" onClick={() => openEvent(lastEvent.event)}>Add scorer</Button>}
                    <Button className="min-h-target px-3 text-cell" {...blocked('score')} onClick={undo}>Undo</Button>
                  </span>
                )}
              </Notice>
              {blank > 0 && <p className="m-0 text-cell text-accent">{blank === 1 ? 'One goal needs its scorer.' : `${blank} goals need their scorer.`} Open it in Events.</p>}
            </section>
          )}
          {recent.length > 0 && (
            <section aria-label="Latest" className="grid gap-1 rounded-card bg-surface-card p-2">
              <ul className="m-0 list-none p-0">{recent.map(eventRow)}</ul>
              {listed.length > recent.length && <Button className="justify-self-start" onClick={() => selectTab('events')}>All {listed.length} events</Button>}
            </section>
          )}
        </div>
      )}

      {shown === 'events' && (
        <section role="tabpanel" id="scorer-panel-events" aria-labelledby="scorer-tab-events" className="grid gap-1 rounded-card bg-surface-card p-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1">
            <h2 className="display m-0 text-card-title">Timeline</h2>
            {!awarded && <Button {...blocked('events')} onClick={() => openNew('goal', match.home_team_id)}>Add event</Button>}
          </div>
          {blank > 0 && <p className="m-0 px-2 text-cell text-accent">{blank === 1 ? 'One goal needs its scorer.' : `${blank} goals need their scorer.`}</p>}
          <div className="px-2"><Notice notice={notice} area="events" /></div>
          {listed.length === 0 ? <p className="m-0 p-3 text-cell text-fg-muted">Nothing recorded yet. Goals, cards, substitutions and the rest appear here as you record them, newest first.</p>
            : <ul className="m-0 list-none p-0">{newestFirst(listed).map(eventRow)}</ul>}
        </section>
      )}

      {shown === 'shootout' && showShootout && (
        <div role="tabpanel" id="scorer-panel-shootout" aria-labelledby="scorer-tab-shootout">
          <ScorerShootout teams={teams} shootout={shootout} name={name} blocked={blocked} onNew={openKick}
            onOpen={(kick) => { setKickError(''); setLastEvent(null); setKickForm(kickFormOf(kick)); }}>
            <Notice notice={notice} area="shootout" />
          </ScorerShootout>
        </div>
      )}

      {shown === 'result' && (
        <section role="tabpanel" id="scorer-panel-result" aria-labelledby="scorer-tab-result" aria-label="Result" className="grid justify-items-start gap-3 rounded-card bg-surface-card p-3">
          {awarded && <p className="m-0 text-cell text-fg">{match.result_kind === 'walkover' ? 'Walkover' : 'Forfeit'} awarded: {match.result_reason}</p>}
          <p className="m-0 text-cell text-fg-muted">
            {done ? 'Full time. Goals, cards and the result can still be corrected.' : 'End the match here only if the clock was not used, or to award a walkover or forfeit. Otherwise the clock’s full time ends it.'}
          </p>
          <Button variant={done ? 'secondary' : 'danger'} {...blocked('result')} onClick={openResult}>
            {done ? 'Correct the result' : 'Final whistle'}
          </Button>
          <Notice notice={notice} area="result" />
        </section>
      )}

      <ScorerEventSheet key={form?.event_id ?? (form ? 'new' : 'none')} form={form} match={match} teams={teams} squad={squad} busy={busy === 'sheet'} error={formError}
        onChange={(next) => setForm(next && { ...next, from: form?.from })} onClose={() => setForm(null)} onSave={save} onRemove={remove} />
      <Sheet label="Which goal should come off?" open={Boolean(choose)} onClose={() => setChoose(null)} rise>
        {choose && (
          <>
            <h2 data-sheet-grab className="display-italic m-0 text-h1">Which goal should come off?</h2>
            <p className="m-0 text-fg-muted">Every goal for {choose.team.name} has a scorer. Choose the one that was a mistake.</p>
            <ul className="m-0 grid list-none gap-2 p-0">
              {newestFirst(choose.candidates).map((e) => (
                <li key={e.id}>
                  <Button className="w-full justify-start" onClick={() => removeChosen(e)}>{`${minuteText(e)} · ${e.player_id ? name(e.player_id) : 'Scorer not known yet'}${e.kind === 'own_goal' ? ' (own goal)' : ''}`}</Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Sheet>
      <ScorerResultSheet open={result} match={match} teams={teams} goals={goals.length} score={fromEvents} kicks={shootout.any ? shootout : null}
        busy={busy === 'result'} error={resultError} onSave={saveResult} onClose={() => setResult(false)} />
      <ScorerKickSheet key={kickForm?.event_id ?? (kickForm ? `new-${kickForm.team_id}` : 'none')} form={kickForm} team={teams.find((t) => t.id === kickForm?.team_id)}
        squad={squad} busy={busy === 'kick'} error={kickError} onChange={setKickForm} onClose={() => setKickForm(null)}
        onSave={() => saveKick(kickRequest(kickForm, events))}
        onRemove={(reason) => saveKick({ action: 'void_event', event_id: kickForm.event_id, version: kickForm.version, reason })} />
    </div>
  );
}

// The ticking time in the score bar: the period's clock while it is played, otherwise what the period shows.
function BarClock({ match }) {
  const clock = useMatchClock(match);
  return (
    <span className="display-italic text-score normal-case leading-none text-fg">
      <span className="sr-only">{clockSpoken(clock)}</span>
      <time aria-hidden="true" data-testid="scorer-clock" className="tabular-nums">{clock.playing ? clock.display : '00:00'}</time>
    </span>
  );
}

// One event in a list: its minute, the player, what it was; tapping it corrects it.
function EventRow({ e, match, name, teamName, disabled, onOpen }) {
  const unknown = isGoal(e.kind) && !e.player_id;
  const halfTime = e.kind === 'half_time';
  const title = halfTime ? 'Half time' : e.player_id ? name(e.player_id) : unknown ? 'Scorer not known yet' : 'Unknown player';
  const detail = halfTime ? 'The break' : [
    e.kind === 'own_goal' ? `Own goal, counts for ${teamName(countsFor(e, match))}` : `${KIND_NAMES[e.kind]} · ${teamName(e.team_id)}`,
    e.detail ? DETAILS[e.detail] : null,
    e.kind === 'sub' && e.assist_player_id ? `On: ${name(e.assist_player_id)}` : e.assist_player_id ? `Assist: ${name(e.assist_player_id)}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" disabled={disabled || (halfTime && e.pending)} onClick={() => onOpen(e)} aria-label={`${minuteText(e)} ${title}, ${detail}. ${e.kind === 'goal' && !e.player_id ? 'Add the scorer' : 'Correct'}`}
        className="row-hover grid min-h-[56px] w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 border-b border-row-line px-2 py-2 text-left text-fg disabled:opacity-55">
        <span className="display-italic text-lg tabular-nums">{minuteText(e)}</span>
        <span className="min-w-0">
          <b className="flex items-start gap-2 text-name"><span className="mt-1 shrink-0"><EventGlyph kind={e.kind} /></span><span className="min-w-0 break-words">{title}</span></b>
          <span className="block text-label text-fg-secondary">{detail}</span>
        </span>
        <span className={`text-label font-bold uppercase ${unknown ? 'text-accent' : 'text-fg-secondary'}`}>{unknown ? 'Add scorer' : 'Edit'}</span>
      </button>
    </li>
  );
}

// What waits on this phone: changes not sent yet, conflicts to settle, refusals, and, once the scorer is no longer
// assigned, the read-only list of what was never sent.
export function SyncPanel({ store, waiting, syncing, clashes, refused, readOnly, match, describe, onSend, onDiscard, onResubmit, onClear }) {
  const [copied, setCopied] = useState(false);
  if (!waiting && !clashes.length && !refused.length && !readOnly) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(unsentText(store, match)); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <section aria-label="Changes on this phone" className="grid gap-2 rounded-card bg-surface-card p-3">
      {readOnly && (
        <div id="scorer-readonly" role="alert" className="grid gap-2">
          <p className="m-0 text-cell text-fg">{readOnly.reason} {readOnly.actions.length === 1 ? 'One change was not sent.' : `${readOnly.actions.length} changes were not sent.`}</p>
          <ul className="m-0 grid list-none gap-1 p-0">
            {readOnly.actions.map((a) => <li key={a.id} className="text-cell text-fg-secondary">{a.label}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-target px-3 text-cell" onClick={copy}>{copied ? 'Copied' : 'Copy the list'}</Button>
            <Button className="min-h-target px-3 text-cell" onClick={onClear}>Clear</Button>
          </div>
        </div>
      )}
      {waiting > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-cell text-fg">{syncing ? `Sending ${waiting === 1 ? 'one change' : `${waiting} changes`}…` : `${waiting === 1 ? 'One change' : `${waiting} changes`} waiting to send.`}</p>
          {!syncing && <Button className="min-h-target px-3 text-cell" onClick={onSend}>Send now</Button>}
        </div>
      )}
      {clashes.map((a) => (
        <div key={a.id} className="grid gap-2 border-t border-row-line pt-2">
          <p className="m-0 text-cell text-fg"><b>{a.label}</b>: someone changed this event first.</p>
          <p className="m-0 text-cell text-fg-secondary">{a.server.voided_at ? 'It has been removed.' : `Saved now: ${describe(a.server)}.`}</p>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-target px-3 text-cell" onClick={() => onDiscard(a.id)}>Keep the saved one</Button>
            {!a.server.voided_at && <Button variant="primary" className="min-h-target px-3 text-cell" onClick={() => onResubmit(a.id)}>Send mine</Button>}
          </div>
        </div>
      ))}
      {refused.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-row-line pt-2">
          <p className="m-0 text-cell text-fg"><b>{a.label}</b> was refused: {a.message}</p>
          <Button className="min-h-target px-3 text-cell" onClick={() => onDiscard(a.id)}>Dismiss</Button>
        </div>
      ))}
    </section>
  );
}

function BackLink({ back }) {
  if (back) {
    return (
      <button type="button" onClick={back.onClick} className="inline-flex min-h-target items-center gap-2 justify-self-start bg-transparent text-label font-bold uppercase text-fg-secondary hover:text-fg">
        <ArrowLeft aria-hidden="true" className="size-4" />{back.label}
      </button>
    );
  }
  return (
    <Link to="/workspaces/scorer/live" className="inline-flex min-h-target items-center gap-2 justify-self-start text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
      <ArrowLeft aria-hidden="true" className="size-4" />All matches
    </Link>
  );
}

