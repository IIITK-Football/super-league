// One match on a phone that records it: the read, the queue kept on the phone, and the requests to the live route.
// The scorer workspace uses it, and so will the referee's screen (SL-125). Every change is one request with its own
// action id; after it, accepted or not, the match is read again so the screen shows what the server holds.
//
// Offline (no connection, or changes already waiting) a change is queued on the phone instead, shown at once on the
// last copy of the match, and sent in order when the connection returns (offlineQueue.js). The queue and the copy
// survive a reload. A queued edit that meets a newer server version is a conflict to settle; a refusal because the
// person is no longer assigned keeps the unsent changes as a read-only list.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { failureText, postLive, readScorer } from './scorerApi';
import { conflicts, loadStore, pendingCount, queued, saveStore, syncQueue, withQueue } from './offlineQueue';

const REFRESH_MS = 15000; // the match is read again this often while open, so another person's change shows
const STALE_MS = 15000; // live data older than this stops recording (DESIGN.md, States)
export const PARKED = 'Saved on this phone. It is sent when the connection returns.';

export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

function useNow(ms) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

// `readPath`: the read this screen uses. `paused`: true while a sheet holds a change (no refresh then). `describe(body)`:
// how a queued change reads in the list.
export function useScorerMatch(matchId, { readPath = `/scorer/matches/${matchId}`, paused = false, describe = () => 'Change' } = {}) {
  const { user } = useAuth() ?? {};
  const uid = user?.id ?? 'signed-in';
  const [state, setState] = useState({ status: 'loading', data: null, syncedAt: 0, failedAt: 0 });
  const [store, setStoreState] = useState(() => loadStore(uid, matchId));
  const storeRef = useRef(store);
  const setStore = useCallback((next) => { storeRef.current = next; saveStore(uid, matchId, next); setStoreState(next); }, [uid, matchId]);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(null); // the area whose request is in flight
  const [notice, setNotice] = useState(null); // { area, ok, text }
  const now = useNow(5000);
  const describeRef = useRef(describe);
  describeRef.current = describe;

  const load = useCallback(async (quiet = false) => {
    const r = await readScorer(readPath);
    if (r.ok) setStore({ ...storeRef.current, snapshot: r.data });
    setState((s) => {
      if (r.ok) return { status: 'ready', data: r.data, syncedAt: Date.now(), failedAt: 0 };
      // No connection and nothing on screen yet (a reload offline): show the copy kept on this phone.
      if (r.status === 0 && (!s.data || s.offline) && storeRef.current.snapshot) return { status: 'ready', data: storeRef.current.snapshot, syncedAt: 0, failedAt: Date.now(), offline: true };
      // A failed refresh keeps what is shown (marked stale); a refusal replaces it.
      if (quiet && s.data && (r.status === 0 || r.status >= 500)) return { ...s, failedAt: Date.now() };
      const status = { 401: 'signed-out', 403: 'denied', 404: 'missing' }[r.status] ?? 'error';
      return { status, data: null, syncedAt: 0, failedAt: Date.now() };
    });
    return r;
  }, [readPath, setStore]);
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
  // Read again every 15 s while the page is in view and nothing holds a change.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (state.status !== 'ready' || paused) return undefined;
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (pendingCount(storeRef.current)) syncRef.current();
      else loadRef.current(true);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [state.status, paused]);

  const ready = state.status === 'ready';
  const view = ready ? withQueue(state.data, store) : null;
  const readOnly = store.readOnly;
  const stale = ready && (state.offline || (state.failedAt > state.syncedAt && now - state.syncedAt > STALE_MS));
  const staleFor = state.syncedAt ? `${Math.round((now - state.syncedAt) / 1000)}s ago` : 'before this page opened';
  // Recording waits while a request is in flight. Offline it goes on: changes are queued on the phone. Someone no
  // longer assigned records nothing.
  const blocked = (area) => (readOnly ? { disabled: true, 'aria-describedby': 'scorer-readonly' } : { loading: busy === area, disabled: Boolean(busy) && busy !== area });

  const identifyKickoff = (body) => {
    const undoneAt = storeRef.current.snapshot?.match?.kickoff_undone_at;
    return undoneAt ? { ...body, kickoff_undone_at: undoneAt } : body;
  };

  // Queue a change on the phone (no connection, or earlier changes still waiting, so the order holds).
  const enqueue = (body, area) => {
    const item = queued(identifyKickoff(body), describeRef.current(body));
    setStore({ ...storeRef.current, actions: [...storeRef.current.actions, item] });
    if (area) setNotice({ area, ok: true, text: PARKED });
    return item;
  };
  const mustQueue = () => isOffline() || pendingCount(storeRef.current) > 0 || stale;

  // One request to the live route. A request that never reached the server (status 0) is queued with the same action
  // id, so a delivery that did arrive is not applied twice.
  const send = async (body, { onlineOnly = false } = {}) => {
    const item = queued(identifyKickoff(body), describeRef.current(body));
    const answer = await postLive(matchId, { ...item.body, action_id: item.id });
    if (answer.status === 0 && !onlineOnly) setStore({ ...storeRef.current, actions: [...storeRef.current.actions, item] });
    return answer;
  };
  // A change from a control: queued when it must be, sent otherwise; the answer is said beside the control (`area`).
  const run = async (area, body, { okText, onlineOnly = false } = {}) => {
    if (mustQueue() && onlineOnly) return { ok: false };
    if (mustQueue()) { enqueue(body, area); return { ok: true, queued: true }; }
    setBusy(area);
    setNotice(null);
    const answer = await send(body, { onlineOnly });
    if (answer.status === 0 && onlineOnly) {
      setNotice({ area, ok: false, text: "Could not confirm the undo. Check your connection and reload the match." });
      await load(true);
      setBusy(null);
      return answer;
    }
    if (answer.status === 0) { setNotice({ area, ok: true, text: PARKED }); setBusy(null); return { ok: true, queued: true }; }
    if (answer.ok) setNotice({ area, ok: true, text: okText?.(answer) ?? answer.message });
    else if (!(answer.status === 409 && answer.candidates)) setNotice({ area, ok: false, text: failureText(answer) });
    await load(true);
    setBusy(null);
    return answer;
  };

  return {
    state, setState, store, storeRef, setStore, view, load, sync, syncing, busy, setBusy, notice, setNotice,
    readOnly, stale, staleFor, blocked, enqueue, mustQueue, send, run,
    waiting: pendingCount(store), clashes: conflicts(store), refused: store.actions.filter((a) => a.state === 'rejected'),
  };
}
