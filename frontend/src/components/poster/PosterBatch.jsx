/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Posters for several fixtures, drawn one after another with progress: "Redraw all stale" on the dictator's and the
// scorer's lists, and the posters for fixtures created in bulk. A failed poster keeps its fixture and offers Try again.
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui';
import { makePosters } from '../../lib/poster/posterFlow';

/**
 * ids:   the fixtures to draw (those that need a poster).
 * auto:  start at once (after bulk creation) instead of waiting for the button.
 * mode:  'keep' redraws stale posters with the same players where they still qualify.
 */
export function PosterBatch({ ids, auto = false, mode = 'keep', label = 'Redraw all stale', onDone }) {
  const [state, setState] = useState({ status: 'idle', done: 0, total: 0, failed: [] });
  const started = useRef(false);

  const run = async (list) => {
    setState({ status: 'running', done: 0, total: list.length, failed: [] });
    const failed = await makePosters(list, { mode, onProgress: ({ done, total }) => setState((s) => ({ ...s, done, total })) });
    setState({ status: 'finished', done: list.length, total: list.length, failed });
    await onDone?.();
  };
  useEffect(() => {
    if (auto && ids.length && !started.current) { started.current = true; run(ids); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, ids.join(',')]);

  if (!ids.length && state.status !== 'finished') return null;
  const running = state.status === 'running';
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        {!auto && state.status !== 'running' && ids.length > 0 && (
          <Button onClick={() => run(ids)}>{label} ({ids.length})</Button>
        )}
        {running && <p role="status" className="m-0 text-cell text-fg-secondary">Making the posters… {Math.min(state.done + 1, state.total)} of {state.total}</p>}
        {state.status === 'finished' && !state.failed.length && <p role="status" className="m-0 text-cell text-accent">{state.total === 1 ? 'The poster is ready.' : `All ${state.total} posters are ready.`}</p>}
      </div>
      {state.status === 'finished' && state.failed.length > 0 && (
        <div role="alert" className="grid justify-items-start gap-2 text-cell text-danger">
          <p className="m-0">{state.failed.length === 1 ? 'One poster' : `${state.failed.length} posters`} could not be made: {state.failed[0].message} The fixtures are saved and share the season&rsquo;s cover until then.</p>
          <Button onClick={() => run(state.failed.map((f) => f.id))}>Try again</Button>
        </div>
      )}
    </div>
  );
}
