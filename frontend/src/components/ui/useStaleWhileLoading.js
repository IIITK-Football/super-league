// Load data for a view that changes in place: when its inputs change (another division or season), the last data stays
// on screen, dimmed, until the new data arrives, so nothing flashes to a skeleton or jumps. Only the first load has no
// data to show. An answer that arrives after a newer request is dropped.
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';

export function useStaleWhileLoading(loader, deps) {
  const [state, setState] = useState({ data: undefined, error: '', loading: true });
  const ticket = useRef(0);
  const run = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await loader();
      if (mine === ticket.current) setState({ data, error: '', loading: false });
    } catch (failure) {
      if (mine === ticket.current) setState((s) => ({ ...s, error: failure.message, loading: false }));
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run(); }, [run]);
  return { ...state, refreshing: state.loading && state.data !== undefined, reload: run };
}

// The class that dims stale content while its replacement loads.
export const staleClass = (refreshing) => cn('transition-opacity duration-(--duration-fast)', refreshing && 'opacity-60');
