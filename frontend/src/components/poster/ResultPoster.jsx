/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The result poster, drawn on the scorer's phone once the server has the full-time score (also after an offline spell:
// `ready` is false until everything recorded on the phone has been sent). A corrected score draws it again. A failure
// keeps the result and offers Try again.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../ui';
import { drawMatchPoster, readPosterMatches, uploadMatchPoster } from '../../lib/poster/posterFlow';

export function ResultPoster({ matchId, ready, score }) {
  const [state, setState] = useState({ status: 'idle', message: '' });
  const running = useRef(false);
  const make = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const [match] = await readPosterMatches([matchId]);
      if (match?.status !== 'completed' || !match.poster_needed) return;
      setState({ status: 'drawing', message: '' });
      const drawn = await drawMatchPoster(match, { mode: 'keep', freshRosters: true });
      try { await uploadMatchPoster(matchId, drawn); } finally { URL.revokeObjectURL(drawn.previewUrl); }
      setState({ status: 'done', message: '' });
    } catch (failure) {
      setState({ status: 'failed', message: failure.message });
    } finally { running.current = false; }
  }, [matchId]);
  useEffect(() => { if (ready) make(); }, [ready, score, make]);

  if (state.status === 'drawing') return <p role="status" className="m-0 text-cell text-fg-secondary">Making the result poster&hellip;</p>;
  if (state.status === 'done') return <p role="status" className="m-0 text-cell text-accent">The result poster is ready to share.</p>;
  if (state.status !== 'failed') return null;
  return (
    <div role="alert" className="grid justify-items-start gap-2 text-cell text-danger">
      <p className="m-0">The result is saved, but its poster was not made: {state.message}</p>
      <Button onClick={make}>Try again</Button>
    </div>
  );
}
