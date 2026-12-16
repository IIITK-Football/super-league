/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui';
import { EmptyState, ErrorState, Skeleton } from '../../ui/states';
import { PageHeader, Section } from '../kit';
import { removePortraitBackground } from '../../../lib/portraitImage';
import { frameReviewPortrait, loadPortraitQueue, reviewPortraitSource, writePortraitReview } from './portraitReviewApi';

const pending = (p) => !p.decision || p.decision === 'original';
const reviewable = (p) => !['unavailable', 'illustration'].includes(p.decision);

function Photo({ blob, label }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return (
    <figure className="m-0 grid min-w-0 gap-2">
      <div className="aspect-square w-full max-w-96 overflow-hidden rounded-card border border-rule bg-surface-card bg-[repeating-conic-gradient(var(--color-rule)_0%_25%,transparent_0%_50%)] bg-[length:20px_20px]">
        {url && <img src={url} alt={label} className="size-full object-contain" />}
      </div>
      <figcaption className="text-note text-fg-secondary">{label}</figcaption>
    </figure>
  );
}

export default function PortraitReview({ seasonId, backHref }) {
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState('');
  const [teams, setTeams] = useState([]);
  const [mode, setMode] = useState('pending');
  const [session, setSession] = useState(null);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState('');
  const heading = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    loadPortraitQueue(seasonId, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setError('');
      setQueue({ ...data, players: data.players.map((p) => p.decision === 'unavailable' && /^data:image\/svg\+xml[;,]/i.test(p.imageUrl)
        ? { ...p, decision: 'illustration' } : p) });
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [seasonId, retry]);
  const players = queue?.players ?? [];
  const scoped = players.filter((p) => reviewable(p) && (!seasonId || teams.includes(p.teamId)));
  const eligible = (seasonId ? (queue?.teams ?? []).flatMap((team) => scoped.filter((p) => p.teamId === team.id)) : scoped)
    .filter((p) => mode === 'pending' ? pending(p) : !pending(p));
  const activeId = session?.ids[session.index];
  const active = scoped.find((p) => p.id === activeId);
  const finish = (player, decision, imageUrl) => {
    setQueue((data) => ({ ...data, players: data.players.map((p) => p.id === player.id
      ? { ...p, imageUrl: imageUrl ?? p.imageUrl, decision } : p) }));
    setNotice(decision === 'original' ? 'Portrait returned to review.' : 'Review saved.');
    next();
  };
  const next = () => setSession((old) => ({ ...old, index: old.index + 1 }));
  const start = (at = 0) => {
    setNotice('');
    setSession({ ids: eligible.map((p) => p.id), index: at });
  };
  useEffect(() => { if (session) heading.current?.focus(); }, [session]);

  return (
    <div className="grid min-w-0 gap-5">
      {session ? (
        <>
          <Button className="justify-self-start" onClick={() => setSession(null)}>Back to review queue</Button>
          {active ? <>
            <header className="grid gap-1 border-b border-rule pb-3">
              <h1 ref={heading} tabIndex={-1} className="display m-0 text-2xl">{active.name}</h1>
              <p className="m-0 text-cell text-fg-secondary">{[queue.teams.find((t) => t.id === active.teamId)?.name, `Photo ${session.index + 1} of ${session.ids.length}`].filter(Boolean).join(' · ')}</p>
            </header>
            <ReviewPhoto key={active.id + active.imageUrl} player={active} onDone={finish} onSkip={next}
              onPrevious={session.index > 0 ? () => setSession((old) => ({ ...old, index: old.index - 1 })) : null}
              onStale={() => { setNotice('This portrait changed. Review the latest photo in the queue.'); setSession(null); setRetry((n) => n + 1); }} />
          </> : <EmptyState body="You’ve reached the end of this review." action={<Button onClick={() => setSession(null)}>Return to queue</Button>} />}
        </>
      ) : (
        <>
          <PageHeader title={seasonId ? 'Review portraits' : 'Player portraits'} action={backHref && <Button href={backHref}>{seasonId ? 'Back to teams' : 'Back to people'}</Button>} />
          {error && <ErrorState thing="portrait reviews" problem={error} onRetry={() => setRetry((n) => n + 1)} />}
          {!queue && !error && <Skeleton shape="row" count={4} label="Loading portrait reviews" />}
          {queue && seasonId && <Section title="Choose teams">
            <fieldset aria-label="Teams to review" className="m-0 grid min-w-0 border-0 p-0">
              {queue.teams.map((team) => <label key={team.id} className="flex min-h-target items-center gap-3 border-b border-rule text-cell">
                <input type="checkbox" className="size-5 accent-accent" aria-label={team.name} checked={teams.includes(team.id)}
                  onChange={() => setTeams((old) => old.includes(team.id) ? old.filter((id) => id !== team.id) : [...old, team.id])} />
                <span className="flex-1 break-words">{team.name}</span>
                <span className="text-note text-fg-secondary">{players.filter((p) => p.teamId === team.id && reviewable(p) && pending(p)).length} remaining</span>
              </label>)}
            </fieldset>
          </Section>}
          {queue && (!seasonId || teams.length > 0) && <Section title="Review queue">
            <div className="flex flex-wrap items-center gap-2">
              <Button aria-pressed={mode === 'pending'} onClick={() => setMode('pending')}>Pending ({scoped.filter(pending).length})</Button>
              <Button aria-pressed={mode === 'reviewed'} onClick={() => setMode('reviewed')}>Reviewed ({scoped.filter((p) => !pending(p)).length})</Button>
              {eligible.length > 0 && <Button variant="primary" onClick={() => start()}>{mode === 'pending' ? 'Start review' : 'Review again'}</Button>}
            </div>
            {eligible.length === 0 && <EmptyState body={mode === 'pending' ? 'No portraits need review.' : 'No reviewed portraits here.'} />}
            {mode === 'reviewed' && eligible.length > 0 && <ul className="m-0 grid list-none p-0">
              {eligible.map((p, index) => <li key={p.id} className="flex items-center justify-between gap-3 border-b border-rule py-2">
                <span>{p.name}</span><Button aria-label={'Review again · ' + p.name} onClick={() => start(index)}>Review again</Button>
              </li>)}
            </ul>}
          </Section>}
        </>
      )}
      <p role="status" className="m-0 text-note text-fg-secondary">{notice}</p>
    </div>
  );
}

function ReviewPhoto({ player, onDone, onSkip, onPrevious, onStale }) {
  const [source, setSource] = useState(null);
  const [preview, setPreview] = useState(null);
  const [current, setCurrent] = useState(null);
  const [original, setOriginal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const scope = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    setError('');
    reviewPortraitSource(player, controller.signal).then(async (photo) => {
      if (controller.signal.aborted) return;
      setSource(photo);
      if (!photo.recoverable) return;
      const saved = await reviewPortraitSource(player, controller.signal, true);
      if (!controller.signal.aborted) setCurrent(saved.blob);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [player, retry]);

  const run = async (task) => {
    if (busy) return;
    const { signal } = scope.current;
    setError('');
    setBusy(true);
    try { await task(signal); }
    catch (failure) {
      if (!signal.aborted) {
        if (failure.status === 409) onStale();
        else setError(failure.message);
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const commit = (action, decision) => run(async (signal) => {
    const result = await writePortraitReview(player, source.version, action, signal, action === 'save' ? preview : undefined);
    if (!signal.aborted) onDone(player, decision, result.imageUrl);
  });

  const comparison = preview ?? current;
  const comparisonLabel = preview ? 'Cutout' : 'Current portrait';
  const originalLabel = source?.recoverable ? 'Recovered original' : 'Original';
  const removable = source && !source.transparent && !source.protected;
  return (
    <div className="grid max-w-3xl min-w-0 gap-3">
      {error && <p role="alert" className="m-0 text-cell text-danger">{error}</p>}
      {!source && !error && <Skeleton shape="card" label="Loading portrait" />}
      {!source && error && <Button className="justify-self-start" onClick={() => setRetry((n) => n + 1)}>Retry</Button>}
      {source && <>
        {comparison && <div className="flex gap-2 sm:hidden">
          <Button aria-pressed={original} onClick={() => setOriginal(true)}>Original</Button>
          <Button aria-pressed={!original} onClick={() => setOriginal(false)}>{comparisonLabel}</Button>
        </div>}
        <div className={comparison ? 'hidden gap-4 sm:grid sm:grid-cols-2' : ''}>
          <Photo blob={source.blob} label={originalLabel} />
          {comparison && <Photo blob={comparison} label={comparisonLabel} />}
        </div>
        {comparison && <div className="sm:hidden"><Photo blob={original ? source.blob : comparison} label={original ? originalLabel : comparisonLabel} /></div>}
        {!removable && <p className="m-0 text-cell text-fg-secondary">{source.protected ? 'This cutout is protected. A previous original is unavailable for review.' : 'Transparency detected in this photo.'}</p>}
        <div className="flex flex-wrap gap-2">
          {preview ? <Button variant="primary" disabled={busy} onClick={() => commit('save', 'edited')}>Save &amp; next</Button>
            : removable && <Button variant="primary" disabled={busy} onClick={() => run(async (signal) => {
              const file = await removePortraitBackground(await frameReviewPortrait(source.blob), signal);
              if (!signal.aborted) { setOriginal(false); setPreview(file); }
            })}>Remove background</Button>}
          {source.recoverable && <Button disabled={busy} onClick={() => commit('restore', 'original')}>Restore original &amp; next</Button>}
          {pending(player) ? <>
            <Button disabled={busy} onClick={() => commit('keep', 'keep')}>Keep current photo &amp; next</Button>
            {!preview && <Button disabled={busy} onClick={() => commit('edited', 'edited')}>Already cut out &amp; next</Button>}
          </> : !source.protected && !source.recoverable && <Button disabled={busy} onClick={() => commit('reopen', 'original')}>Return to pending &amp; next</Button>}
        </div>
      </>}
      <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
        {onPrevious && <Button disabled={busy} onClick={onPrevious}>Previous</Button>}
        <Button disabled={busy} onClick={onSkip}>Skip for now</Button>
      </div>
      {busy && <p role="status" className="m-0 text-note text-fg-secondary">Working on this portrait…</p>}
    </div>
  );
}
