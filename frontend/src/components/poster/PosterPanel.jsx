/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One fixture's share poster, for a dictator or the match's scorer: the current poster, "Poster needed" when it is
// missing or stale, and New players (another pair) or Refresh (the same players, after a time or logo change). A redraw
// is shown first and uploaded only when confirmed.
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../ui';
import { drawMatchPoster, readPosterMatches, uploadMatchPoster } from '../../lib/poster/posterFlow';

const ready = (match) => Boolean(match?.home_team_id && match?.away_team_id);

export function PosterNeeded({ match }) {
  if (!match?.poster_needed) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-label font-bold uppercase text-danger">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-danger" />Poster needed
    </span>
  );
}

export function PosterPanel({ matchId, onChanged }) {
  const [match, setMatch] = useState(null);
  const [draft, setDraft] = useState(null); // a drawn poster waiting for confirmation
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try { setMatch((await readPosterMatches([matchId]))[0] ?? null); } catch (failure) { setError(failure.message); }
  }, [matchId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.previewUrl); }, [draft]);

  const draw = async (mode) => {
    setBusy(mode); setError(''); setNotice('');
    try {
      const drawn = await drawMatchPoster(match, { mode, freshRosters: true });
      setDraft((old) => { if (old) URL.revokeObjectURL(old.previewUrl); return drawn; });
    } catch (failure) {
      setError(`The poster could not be drawn: ${failure.message}`);
    } finally { setBusy(''); }
  };
  const save = async () => {
    setBusy('save'); setError('');
    try {
      await uploadMatchPoster(match.id, draft);
      setDraft(null);
      setNotice('Poster saved. New shares of this fixture show it.');
      await load();
      await onChanged?.();
    } catch (failure) {
      setError(failure.message);
    } finally { setBusy(''); }
  };

  if (!match) return error ? <p role="alert" className="m-0 text-cell text-danger">{error}</p> : null;
  if (!ready(match)) return <p className="m-0 text-cell text-fg-secondary">The poster is drawn once both teams are known.</p>;
  const shown = draft?.previewUrl ?? match.share_image_url;
  const players = draft ? draft.slots.layout : match.poster_layout;
  return (
    <section aria-labelledby={`poster-${match.id}`} className="grid gap-3 border-t border-rule pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`poster-${match.id}`} className="display m-0 text-card-title">Share poster</h3>
        {!draft && <PosterNeeded match={match} />}
      </div>
      {shown
        ? <img src={shown} alt={draft ? 'The new poster, not saved yet' : 'The fixture\'s current poster'} width="1200" height="630" className="aspect-[1200/630] h-auto w-full rounded-card bg-surface-card" />
        : <p className="m-0 text-cell text-fg-secondary">This fixture has no poster yet, so a shared link shows the season&rsquo;s cover.</p>}
      {draft && players === 'logos' && <p className="m-0 text-note text-fg-secondary">No player on one of the rosters has a portrait yet, so this poster shows the club logos.</p>}
      {match.poster_stale && !draft && <p className="m-0 text-note text-fg-secondary">Something on the poster has changed since it was drawn. Refresh keeps the same players.</p>}
      <div className="flex flex-wrap gap-2">
        {draft ? <>
          <Button variant="primary" loading={busy === 'save'} disabled={Boolean(busy)} onClick={save}>Use this poster</Button>
          <Button disabled={Boolean(busy)} loading={busy === 'new'} onClick={() => draw('new')}>Draw again</Button>
          <Button disabled={Boolean(busy)} onClick={() => setDraft(null)}>Cancel</Button>
        </> : <>
          <Button variant={match.share_image_url ? undefined : 'primary'} loading={busy === 'new'} disabled={Boolean(busy)} onClick={() => draw('new')}>
            {match.share_image_url ? 'New players' : 'Make poster'}
          </Button>
          {match.share_image_url && <Button loading={busy === 'keep'} disabled={Boolean(busy)} onClick={() => draw('keep')}>Refresh</Button>}
        </>}
      </div>
      {error && <p role="alert" className="m-0 text-cell text-danger">{error}</p>}
      {notice && <p role="status" className="m-0 text-cell text-accent">{notice}</p>}
    </section>
  );
}
