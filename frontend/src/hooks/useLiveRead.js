import { useCallback, useEffect, useRef, useState } from 'react';
import { holdInitial } from './requestTiming';

const REFRESH_MS = 15_000;
const MAX_RETRY_MS = 60_000;
const initial = (key) => ({ key, data: null, failure: null, loading: key != null, staleSince: null });
const always = () => true;

export function useLiveRead(key, read, shouldPoll = always) {
  const [state, setState] = useState(() => initial(key));
  const run = useRef(null);
  const refetch = useCallback(() => run.current?.(), []);

  useEffect(() => {
    setState(initial(key));
    if (key == null) return undefined;

    let active = true;
    let inFlight = false;
    let snapshot = null;
    let receivedAt = null;
    let failure = null;
    let retry = REFRESH_MS;
    let pollTimer;
    let staleTimer;
    const abort = new AbortController();
    const reading = () => shouldPoll(snapshot);
    const showStale = () => {
      if (receivedAt === null || !failure) return;
      const age = Date.now() - receivedAt;
      if (age < REFRESH_MS) {
        staleTimer = setTimeout(showStale, REFRESH_MS - age);
        return;
      }
      const seconds = Math.floor(age / 1000);
      const since = seconds < 60 ? `${seconds}s ago` : `${Math.floor(seconds / 60)}m ago`;
      setState((current) => ({ ...current, staleSince: since }));
    };

    const load = async () => {
      if (!active || inFlight) return;
      clearTimeout(pollTimer);
      inFlight = true;
      const started = performance.now();
      setState((current) => ({ ...current, loading: true }));
      try {
        const data = await read(abort.signal);
        if (snapshot === null) await holdInitial(started);
        if (!active) return;
        snapshot = data;
        receivedAt = Date.now();
        failure = null;
        retry = REFRESH_MS;
        clearTimeout(staleTimer);
        setState({ key, data, failure: null, loading: false, staleSince: null });
      } catch (error) {
        if (snapshot === null) await holdInitial(started);
        if (!active) return;
        failure = error;
        setState((current) => ({ ...current, failure: error, loading: false }));
        clearTimeout(staleTimer);
        showStale();
      } finally {
        inFlight = false;
        if (active && !document.hidden && reading()) {
          pollTimer = setTimeout(load, retry);
          if (failure) retry = Math.min(retry * 2, MAX_RETRY_MS);
        }
      }
    };

    const resume = () => { if (!document.hidden && reading()) load(); };
    const visibility = () => { if (document.hidden) clearTimeout(pollTimer); else resume(); };
    run.current = load;
    load();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    return () => {
      active = false;
      run.current = null;
      abort.abort();
      clearTimeout(pollTimer);
      clearTimeout(staleTimer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
    };
  }, [key, read, shouldPoll]);

  const current = state.key === key ? state : initial(key);
  return { ...current, refetch, refreshing: current.loading && current.data !== null };
}
