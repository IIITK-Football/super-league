/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One match on the scorer's phone. Top to bottom: the score row with each side's Goal (one tap records a goal whose
// scorer is not known yet), the clock and status under it, then the timeline, where goals get their scorer and every
// event is corrected or removed, and the result at the foot. Every change is one request to the live route, with its
// own action id; after it, accepted or not, the match is read again so the screen shows what the server holds. A
// refused or failed save says so beside the control that sent it; a stale version shows the saved event.
//
// Offline (no connection, or changes already waiting) a change is queued on the phone instead, shown at once on the
// last copy of the match, and sent in order when the connection returns (offlineQueue.js). The queue and the copy
// survive a reload. A queued edit that meets a newer server version is a conflict the scorer settles; a refusal because
// the scorer is no longer assigned keeps the unsent changes as a read-only list.
import { MatchScore } from '../ui/MatchScore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button, Crest, ErrorState, Sheet, Skeleton, StaleNote } from '../ui';
import { ScorerEventSheet } from './ScorerEventSheet';
import { ScorerResultSheet } from './ScorerResultSheet';
import { ScorerKickSheet, ScorerShootout } from './ScorerShootout';
import { failureText, postLive, readScorer } from './scorerApi';
import { useAuth } from '../../context/AuthContext';
import {
  conflicts, discardAction, goalOffline, loadStore, pendingCount, queued, resubmitAction, saveStore, syncQueue, takeBackOffline, unsentText,
  withQueue,
} from './offlineQueue';
import {
  DETAILS, KIND_NAMES, clockOf, countsFor, eventFields, formOf, halfTime, isGoal, isKick, kickRequest, kicksOf, minuteText, newestFirst, nudgeClock,
  pauseClock, shootoutOf, startClock,
} from './scorerModel';

const REFRESH_MS = 15000; // the match is read again this often while open, so another scorer's change shows
const STALE_MS = 15000; // live data older than this stops recording (DESIGN.md, States)

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// What a queued change says in the list.
function labelOf(body, teamName) {
  switch (body.action) {
    case 'add_event':
      if (body.event.kind === 'shootout_kick') return `Kick ${body.event.kick_order ?? ''} for ${teamName(body.event.team_id)}, ${body.event.kick_scored ? 'scored' : 'missed'}`;
      return `${KIND_NAMES[body.event.kind] ?? 'Event'} for ${teamName(body.event.team_id)}${body.event.minute !== undefined && body.event.minute !== null ? `, ${body.event.minute}′` : ''}`;
    case 'edit_event': return 'Event corrected';
    case 'void_event': return 'Event removed';
    case 'update_time': return 'Clock set';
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

function Notice({ notice, area, children }) {
  if (!notice || notice.area !== area) return null;
  return notice.ok
    ? <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-cell text-fg">{notice.text}{children}</div>
    : <p role="alert" className="m-0 flex items-start gap-2 text-cell text-fg"><span aria-hidden="true" className="mt-[0.45em] size-2 shrink-0 rounded-full bg-danger" />{notice.text}</p>;
}

function useNow(ms) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

// `back` ({ label, onClick }) replaces the way back to the scorer's list where the match is shown inside another page
// (the dictator's Matches).
export function ScorerMatch({ matchId, back }) {
  const { user } = useAuth() ?? {};
  const uid = user?.id ?? 'signed-in';
  const [state, setState] = useState({ status: 'loading', data: null, syncedAt: 0, failedAt: 0 });
  const [store, setStoreState] = useState(() => loadStore(uid, matchId));
  const storeRef = useRef(store);
  const setStore = useCallback((next) => { storeRef.current = next; saveStore(uid, matchId, next); setStoreState(next); }, [uid, matchId]);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(null); // the area whose request is in flight
  const [notice, setNotice] = useState(null); // { area, ok, text }
  const [lastGoal, setLastGoal] = useState(null); // the goal just recorded with one tap: { event, teamName }
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [choose, setChoose] = useState(null); // goals to pick from when -1 has no goal without a scorer
  const [result, setResult] = useState(false);
  const [resultError, setResultError] = useState('');
  const [kickForm, setKickForm] = useState(null); // the shoot-out kick being recorded or corrected
  const [kickError, setKickError] = useState('');
  const now = useNow(5000);
  const sheetOpen = Boolean(form || choose || result || kickForm);

  const load = useCallback(async (quiet = false) => {
    const r = await readScorer(`/scorer/matches/${matchId}`);
    if (r.ok) setStore({ ...storeRef.current, snapshot: r.data });
    setState((s) => {
      if (r.ok) return { status: 'ready', data: r.data, syncedAt: Date.now(), failedAt: 0 };
      // No connection and nothing on screen yet (a reload offline): show the copy kept on this phone.
      if (r.status === 0 && (!s.data || s.offline) && storeRef.current.snapshot) return { status: 'ready', data: storeRef.current.snapshot, syncedAt: 0, failedAt: Date.now(), offline: true };
      // A failed refresh keeps what is shown (marked stale below); a refusal replaces it.
      if (quiet && s.data && (r.status === 0 || r.status >= 500)) return { ...s, failedAt: Date.now() };
      const status = { 401: 'signed-out', 403: 'denied', 404: 'missing' }[r.status] ?? 'error';
      return { status, data: null, syncedAt: 0, failedAt: Date.now() };
    });
    return r;
  }, [matchId]);
  useEffect(() => { load(); }, [load]);

  // Send what is waiting, in order. Changes made while it sends are kept after it.
  const syncingRef = useRef(false);
  const sync = useCallback(async () => {
    if (syncingRef.current || !pendingCount(storeRef.current) || isOffline()) return;
    syncingRef.current = true;
    setSyncing(true);
    const started = new Set(storeRef.current.actions.map((a) => a.id));
    const { store: after, outcome } = await syncQueue(storeRef.current, (body) => postLive(matchId, body));
    const added = storeRef.current.actions.filter((a) => !started.has(a.id));
    setStore(outcome === 'revoked'
      ? { ...after, readOnly: { ...after.readOnly, actions: [...after.readOnly.actions, ...added] } }
      : { ...after, actions: [...after.actions, ...added] });
    syncingRef.current = false;
    setSyncing(false);
    if (outcome !== 'offline') await load(true);
  }, [matchId, load, setStore]);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    const online = () => syncRef.current();
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, []);
  useEffect(() => { if (state.status === 'ready' && !state.offline) syncRef.current(); }, [state.status, state.offline]);
  // Read again every 15 s while the page is in view and no sheet is open (a sheet holds the event being changed).
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (state.status !== 'ready' || sheetOpen) return undefined;
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (pendingCount(storeRef.current)) syncRef.current();
      else loadRef.current(true);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [state.status, sheetOpen]);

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

  const { match, events, players } = withQueue(state.data, store);
  const waiting = pendingCount(store);
  const clashes = conflicts(store);
  const refused = store.actions.filter((a) => a.state === 'rejected');
  const readOnly = store.readOnly;
  const teams = [
    { id: match.home_team_id, side: 'home', name: match.home?.name ?? 'Home', short: match.home?.short_name || match.home?.name || 'Home', logoUrl: match.home?.logo_url, color: match.home?.team_color },
    { id: match.away_team_id, side: 'away', name: match.away?.name ?? 'Away', short: match.away?.short_name || match.away?.name || 'Away', logoUrl: match.away?.logo_url, color: match.away?.team_color },
  ];
  const teamName = (id) => teams.find((t) => t.id === id)?.name ?? '';
  const name = (id) => players.find((p) => p.id === id)?.name ?? 'Unknown player';
  const squad = (teamId) => players.filter((p) => p.team_id === teamId);
  const clock = clockOf(match, now);
  const done = match.status === 'completed';
  const awarded = match.result_kind && match.result_kind !== 'played';
  const goals = events.filter((e) => isGoal(e.kind));
  const fromEvents = { home: goals.filter((e) => countsFor(e, match) === match.home_team_id).length, away: goals.filter((e) => countsFor(e, match) === match.away_team_id).length };
  const blank = events.filter((e) => e.kind === 'goal' && !e.player_id).length;
  const stale = state.offline || (state.failedAt > state.syncedAt && now - state.syncedAt > STALE_MS);
  const staleFor = state.syncedAt ? `${Math.round((now - state.syncedAt) / 1000)}s ago` : 'before this page opened';
  // Recording waits while a request is in flight. Offline it goes on: changes are queued on the phone. A scorer who is
  // no longer assigned records nothing.
  const blocked = (area) => (readOnly ? { disabled: true, 'aria-describedby': 'scorer-readonly' } : { loading: busy === area, disabled: Boolean(busy) && busy !== area });

  // Queue a change on the phone (no connection, or earlier changes still waiting, so the order holds).
  const enqueue = (body, area) => {
    const item = queued(body, labelOf(body, teamName));
    setStore({ ...storeRef.current, actions: [...storeRef.current.actions, item] });
    if (area) setNotice({ area, ok: true, text: 'Saved on this phone. It is sent when the connection returns.' });
    return item;
  };
  const mustQueue = () => isOffline() || pendingCount(storeRef.current) > 0 || stale;

  // One request to the live route; whatever the answer, read the match again so the screen is what the server holds.
  // A request that never reached the server (status 0) is queued with the same action id, so a delivery that did
  // arrive is not applied twice.
  const send = async (body) => {
    const item = queued(body, labelOf(body, teamName));
    const answer = await postLive(match.id, { ...item.body, action_id: item.id });
    if (answer.status === 0) setStore({ ...storeRef.current, actions: [...storeRef.current.actions, item] });
    return answer;
  };
  const run = async (area, body, { okText } = {}) => {
    if (mustQueue()) { enqueue(body, area); return { ok: true, queued: true }; }
    setBusy(area);
    setNotice(null);
    const answer = await send(body);
    if (answer.status === 0) { setNotice({ area, ok: true, text: 'Saved on this phone. It is sent when the connection returns.' }); setBusy(null); return { ok: true, queued: true }; }
    if (answer.ok) setNotice({ area, ok: true, text: okText?.(answer) ?? answer.message });
    else if (!(answer.status === 409 && answer.candidates)) setNotice({ area, ok: false, text: failureText(answer) });
    await load(true);
    setBusy(null);
    return answer;
  };

  const goal = async (team) => {
    setLastGoal(null);
    // A goal is an event with its own id, so a second delivery records nothing more.
    const body = goalOffline(match, team.side, clock.minute);
    const answer = await run('score', body, { okText: () => `Goal for ${team.name}. Scorer not known yet.` });
    if (answer.ok) setLastGoal({ event: answer.event ?? { ...body.event, version: 1, player_id: null, assist_player_id: null, added_minute: null }, teamName: team.name });
  };
  const takeBack = async (team) => {
    setLastGoal(null);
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
    const { event } = lastGoal;
    setLastGoal(null);
    await run('score', { action: 'void_event', event_id: event.id, version: event.version, reason: 'Undone straight after it was recorded' }, { okText: () => 'Goal undone.' });
  };
  const removeChosen = async (event) => {
    setChoose(null);
    await run('score', { action: 'void_event', event_id: event.id, version: event.version, reason: 'Score corrected (-1)' }, { okText: () => 'Goal removed.' });
  };

  const openNew = (kind, teamId) => { setFormError(''); setForm({ kind, side: teamId, player_id: '', assist_id: '', minute: String(clock.minute), added: '' }); };
  const openEvent = (event) => { setFormError(''); setLastGoal(null); setForm(formOf(event, match)); };
  const saveForm = async (body) => {
    if (mustQueue()) {
      enqueue(body);
      setForm(null);
      setNotice({ area: 'events', ok: true, text: 'Saved on this phone. It is sent when the connection returns.' });
      return;
    }
    setBusy('sheet');
    setFormError('');
    const answer = await send(body);
    if (answer.status === 0) {
      setForm(null);
      setNotice({ area: 'events', ok: true, text: 'Saved on this phone. It is sent when the connection returns.' });
    } else if (answer.ok) {
      setForm(null);
      setNotice({ area: 'events', ok: true, text: answer.message });
    } else if (answer.status === 409 && answer.event) {
      // Someone else changed it: show the saved event, with its version, so the scorer decides again.
      setForm(answer.event.voided_at ? null : formOf(answer.event, match));
      if (answer.event.voided_at) setNotice({ area: 'events', ok: false, text: 'That event was already removed.' });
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
  const openKick = (team) => { setKickError(''); setLastGoal(null); setKickForm({ team_id: team.id, player_id: '', scored: '', number: kicksOf(events, team.id).length + 1 }); };
  const saveKick = async (body) => {
    const parked = 'Saved on this phone. It is sent when the connection returns.';
    if (mustQueue()) { enqueue(body); setKickForm(null); setNotice({ area: 'shootout', ok: true, text: parked }); return; }
    setBusy('kick');
    setKickError('');
    const answer = await send(body);
    if (answer.status === 0) { setKickForm(null); setNotice({ area: 'shootout', ok: true, text: parked }); }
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
      setNotice({ area: 'result', ok: true, text: 'Saved on this phone. It is sent when the connection returns.' });
      return;
    }
    setBusy('result');
    setResultError('');
    let failed = null;
    let last = null;
    for (const [i, body] of requests.entries()) {
      last = await send(body);
      if (last.status === 0) { requests.slice(i + 1).forEach((rest) => enqueue(rest)); last = { ok: true, message: 'Saved on this phone. It is sent when the connection returns.' }; break; }
      if (!last.ok) { failed = last; break; }
    }
    if (failed) setResultError(failureText(failed));
    else { setResult(false); setNotice({ area: 'result', ok: true, text: last?.message ?? 'Saved.' }); }
    await load(true);
    setBusy(null);
  };

  const where = [match.division?.name, match.season?.name].filter(Boolean).join(' · ');
  // The shoot-out: kick by kick once the match is level at full time (or a kick is already recorded). A match whose
  // totals were typed in before (no kicks) keeps them; the result sheet corrects those.
  const shootout = shootoutOf(events, match);
  const handTotals = !shootout.any && match.home_penalties !== null && match.home_penalties !== undefined;
  const showShootout = !awarded && (shootout.any || (done && fromEvents.home === fromEvents.away && !handTotals));
  const pens = shootout.any ? `${shootout.homeScored}–${shootout.awayScored}` : handTotals ? `${match.home_penalties}–${match.away_penalties}` : null;
  const listed = events.filter((e) => !isKick(e));

  return (
    <div className="grid gap-3">
      <BackLink back={back} />
      <header className="grid gap-1">
        <h1 className="display m-0 break-words text-card-title laptop:text-h2">{teams[0].name} v {teams[1].name}</h1>
        {where && <p className="m-0 text-label text-fg-secondary">{where}</p>}
        {stale && !readOnly && <><StaleNote since={staleFor} /><p id="scorer-stale" className="m-0 text-cell text-fg">Offline. Keep recording: changes stay on this phone and are sent when the connection returns.</p></>}
      </header>

      <SyncPanel store={store} waiting={waiting} syncing={syncing} clashes={clashes} refused={refused} readOnly={readOnly} match={match}
        describe={(e) => `${minuteText(e)} ${e.player_id ? name(e.player_id) : isGoal(e.kind) ? 'scorer not known' : ''} · ${KIND_NAMES[e.kind] ?? ''}`}
        onSend={sync} onDiscard={(id) => setStore(discardAction(storeRef.current, id))}
        onResubmit={(id) => { setStore(resubmitAction(storeRef.current, id)); sync(); }}
        onClear={() => setStore({ ...storeRef.current, readOnly: null, actions: storeRef.current.actions.filter((a) => a.state !== 'rejected') })} />

      <section aria-label="Score" className="grid gap-3 rounded-card bg-surface-card p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2">
          {[teams[0], null, teams[1]].map((team) => (team === null ? (
            <div key="score" className="grid justify-items-center gap-1 pt-1">
              <p aria-live="polite" aria-label={`Score ${match.home_score ?? 0} to ${match.away_score ?? 0}`} className="display-italic m-0 whitespace-nowrap text-stat leading-none tabular-nums text-accent max-[359px]:text-h1">
                <MatchScore home={match.home_score ?? 0} away={match.away_score ?? 0} />
              </p>
              {pens && <p className="m-0 whitespace-nowrap text-note text-fg-secondary">{pens} pens</p>}
            </div>
          ) : (
            <div key={team.id} className="grid min-w-0 content-start justify-items-center gap-2 text-center">
              <Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={36} />
              <p title={team.name} className="display m-0 w-full truncate text-cell">{team.short}</p>
              {!awarded && (
                <>
                  <Button variant="primary" className="h-16 w-full px-2" aria-label={`Goal for ${team.name}`} {...blocked('score')} onClick={() => goal(team)}>Goal</Button>
                  <div className="grid w-full grid-cols-3 gap-1">
                    <Button className="w-full px-1" aria-label={`Take a goal from ${team.name}`} {...blocked('score')} onClick={() => takeBack(team)}>−1</Button>
                    <Button className="w-full gap-0.5 px-1" aria-label={`Card for ${team.name}`} {...blocked('score')} onClick={() => openNew('yellow', team.id)}><CardGlyph kind="yellow" /><CardGlyph kind="red" /></Button>
                    <Button className="w-full px-1" aria-label={`Substitution or missed penalty for ${team.name}`} {...blocked('score')} onClick={() => openNew('sub', team.id)}>⋯</Button>
                  </div>
                </>
              )}
            </div>
          )))}
        </div>
        {awarded && <p className="m-0 text-cell text-fg">{match.result_kind === 'walkover' ? 'Walkover' : 'Forfeit'} awarded: {match.result_reason}</p>}
        <Notice notice={notice} area="score">
          {lastGoal && (
            <span className="flex gap-2">
              <Button className="min-h-target px-3 text-cell" onClick={() => openEvent(lastGoal.event)}>Add scorer</Button>
              <Button className="min-h-target px-3 text-cell" {...blocked('score')} onClick={undo}>Undo</Button>
            </span>
          )}
        </Notice>
      </section>

      <section aria-label="Clock" className="grid gap-3 rounded-card bg-surface-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid">
            {done ? <p className="display-italic m-0 text-stat leading-none">FT</p>
              : <p className="display-italic m-0 text-stat leading-none tabular-nums">{clock.minute}′</p>}
            {!done && <p className="m-0 text-label font-bold uppercase text-fg-secondary">{clock.state}</p>}
          </div>
          {!done && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="primary" {...blocked('clock')} onClick={() => run('clock', clock.running ? pauseClock(clock) : startClock(clock), { okText: () => (clock.running ? 'Clock paused.' : 'Clock running.') })}>
                {clock.running ? 'Pause' : clock.state === 'Half time' ? 'Second half' : 'Start'}
              </Button>
              {clock.state !== 'Half time' && clock.state !== 'Not started' && <Button {...blocked('clock')} onClick={() => run('clock', halfTime(clock), { okText: () => 'Half time.' })}>Half time</Button>}
            </div>
          )}
        </div>
        {!done && (
          <div className="flex flex-wrap gap-2">
            <Button className="px-4" aria-label="One minute back" {...blocked('clock')} onClick={() => run('clock', nudgeClock(clock, -1), { okText: () => 'Clock set.' })}>−1 min</Button>
            <Button className="px-4" aria-label="One minute on" {...blocked('clock')} onClick={() => run('clock', nudgeClock(clock, 1), { okText: () => 'Clock set.' })}>+1 min</Button>
          </div>
        )}
        <Notice notice={notice} area="clock" />
      </section>

      <section aria-labelledby="scorer-events" className="grid gap-1 rounded-card bg-surface-card p-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1">
          <h2 id="scorer-events" className="display m-0 text-card-title">Timeline</h2>
          {!awarded && <Button {...blocked('events')} onClick={() => openNew('goal', match.home_team_id)}>Add event</Button>}
        </div>
        {blank > 0 && <p className="m-0 px-2 text-cell text-accent">{blank === 1 ? 'One goal needs its scorer.' : `${blank} goals need their scorer.`}</p>}
        <div className="px-2"><Notice notice={notice} area="events" /></div>
        {listed.length === 0 ? <p className="m-0 p-3 text-cell text-fg-muted">Nothing recorded yet. Goals, cards, substitutions and the rest appear here as you record them, newest first.</p> : (
          <ul className="m-0 list-none p-0">
            {newestFirst(listed).map((e) => {
              const unknown = isGoal(e.kind) && !e.player_id;
              const halfTime = e.kind === 'half_time';
              const title = halfTime ? 'Half time' : e.player_id ? name(e.player_id) : unknown ? 'Scorer not known yet' : 'Unknown player';
              const detail = halfTime ? 'The break' : [
                e.kind === 'own_goal' ? `Own goal, counts for ${teamName(countsFor(e, match))}` : `${KIND_NAMES[e.kind]} · ${teamName(e.team_id)}`,
                e.detail ? DETAILS[e.detail] : null,
                e.kind === 'sub' && e.assist_player_id ? `On: ${name(e.assist_player_id)}` : e.assist_player_id ? `Assist: ${name(e.assist_player_id)}` : null,
              ].filter(Boolean).join(' · ');
              return (
                <li key={e.id}>
                  <button type="button" disabled={Boolean(readOnly) || Boolean(busy) || (halfTime && e.pending)} onClick={() => openEvent(e)} aria-label={`${minuteText(e)} ${title}, ${detail}. ${e.kind === 'goal' && !e.player_id ? 'Add the scorer' : 'Correct'}`}
                    className="row-hover grid min-h-[56px] w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 border-b border-row-line px-2 py-2 text-left text-fg disabled:opacity-55">
                    <span className="display-italic text-lg tabular-nums">{minuteText(e)}</span>
                    <span className="min-w-0">
                      <b className="flex items-center gap-2 text-name"><EventGlyph kind={e.kind} /><span className="truncate">{title}</span></b>
                      <span className="block text-label text-fg-secondary">{detail}</span>
                    </span>
                    <span className={`text-label font-bold uppercase ${unknown ? 'text-accent' : 'text-fg-secondary'}`}>{unknown ? 'Add scorer' : 'Edit'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {showShootout && (
        <ScorerShootout teams={teams} shootout={shootout} name={name} blocked={blocked} onNew={openKick}
          onOpen={(kick) => { setKickError(''); setLastGoal(null); setKickForm(kickFormOf(kick)); }}>
          <Notice notice={notice} area="shootout" />
        </ScorerShootout>
      )}

      <section aria-label="Result" className="mt-3 grid justify-items-center gap-3 border-t border-outline pt-5">
        {done && <p className="m-0 text-cell text-fg-muted">Full time. Goals, cards and the result can still be corrected.</p>}
        <Button variant={done ? 'secondary' : 'danger'} {...blocked('result')} onClick={() => { setResultError(''); setResult(true); }}>
          {done ? 'Correct the result' : 'Final whistle'}
        </Button>
        <Notice notice={notice} area="result" />
      </section>

      <ScorerEventSheet key={form?.event_id ?? (form ? 'new' : 'none')} form={form} match={match} teams={teams} squad={squad} busy={busy === 'sheet'} error={formError}
        onChange={setForm} onClose={() => setForm(null)} onSave={save} onRemove={remove} />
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

// What waits on this phone: changes not sent yet, conflicts to settle, refusals, and, once the scorer is no longer
// assigned, the read-only list of what was never sent.
function SyncPanel({ store, waiting, syncing, clashes, refused, readOnly, match, describe, onSend, onDiscard, onResubmit, onClear }) {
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

