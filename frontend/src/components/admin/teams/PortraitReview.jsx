/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../ui';
import { EmptyState, ErrorState, Skeleton } from '../../ui/states';
import { PageHeader, Section } from '../kit';
import { removePortraitBackground } from '../../../lib/portraitImage';
import { frameReviewPortrait, loadPortraitQueue, reviewPortraitSource, writePortraitReview } from './portraitReviewApi';

const pending = (player) => !player.decision || player.decision === 'original';
const photoKey = (player) => player.id + ' ' + player.imageUrl;
const checkbox = 'size-5 shrink-0 accent-accent';

function Photo({ blob, label }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return (
    <figure className="m-0 grid gap-2">
      {url && <img src={url} alt={label} className="aspect-square w-full max-w-48 rounded-card border border-rule bg-surface-card object-contain" />}
      <figcaption className="text-note text-fg-secondary">{label}</figcaption>
    </figure>
  );
}

function PlayerReview({ player, row, included, busy, onInclude, onOpen, onDecision, onApprove }) {
  const name = player.name;
  const status = row.preview ? 'Preview ready' : player.decision === 'original' ? 'Ready to preview' : 'Needs review';
  return (
    <li className="grid min-w-0 gap-3 border-b border-rule py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <label className="flex min-h-target min-w-0 items-center gap-3">
          <input type="checkbox" aria-label={'Include ' + name} className={checkbox}
            disabled={busy || player.decision !== 'original'} checked={included && player.decision === 'original'} onChange={onInclude} />
          <span className="break-words text-cell font-bold">{name}</span>
        </label>
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-note text-fg-secondary">{status}</span>
          <Button disabled={busy} onClick={onOpen}>{row.open ? 'Close photo' : 'Review photo'}</Button>
        </span>
      </div>
      {row.error && <p role="alert" className="m-0 text-cell text-danger">{row.error}</p>}
      {row.open && row.source && (
        <div className="grid gap-3 pb-3">
          <div className="grid max-w-100 grid-cols-2 gap-3">
            <Photo blob={row.source.blob} label={'Before · ' + name} />
            {row.preview && <Photo blob={row.preview} label={'After · ' + name} />}
          </div>
          {row.preview ? (
            <label className="flex min-h-target items-center gap-3 text-cell">
              <input type="checkbox" className={checkbox} checked={row.approved && included} disabled={busy || !included} onChange={onApprove} />
              {'Approve ' + name}
            </label>
          ) : (
            <div className="flex flex-wrap gap-2">
              {player.decision !== 'original' && <Button variant="primary" disabled={busy} onClick={() => onDecision('original')}>Original background</Button>}
              <Button disabled={busy} onClick={() => onDecision('edited')}>Already edited</Button>
              <Button disabled={busy} onClick={() => onDecision('keep')}>Leave as is</Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export default function PortraitReview({ seasonId, backHref }) {
  const [queue, setQueue] = useState(null);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [teams, setTeams] = useState(new Set());
  const [excluded, setExcluded] = useState(new Set());
  const [rows, setRows] = useState({});
  const work = useRef(null);
  const load = useCallback(async (signal) => {
    try {
      const data = await loadPortraitQueue(seasonId, signal);
      if (!signal.aborted) {
        // Pages and the Worker deploy separately. Older Workers report embedded illustrations as unavailable.
        const players = data.players.map((player) => player.decision === 'unavailable' && /^data:image\/svg\+xml[;,]/i.test(player.imageUrl)
          ? { ...player, decision: 'illustration' } : player);
        setQueue({ ...data, players });
        setProblem('');
      }
    } catch (error) {
      if (!signal.aborted) setProblem(error.message);
    }
  }, [seasonId]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => { controller.abort(); work.current?.abort(); };
  }, [load]);

  const patch = (player, update) => setRows((all) => ({
    ...all, [photoKey(player)]: { ...all[photoKey(player)], ...update },
  }));
  const updatePlayer = (player, update) => setQueue((data) => ({
    ...data, players: data.players.map((item) => photoKey(item) === photoKey(player) ? { ...item, ...update } : item),
  }));
  const run = async (players, task, summary, completed = () => true) => {
    if (work.current) return;
    const controller = new AbortController();
    work.current = controller;
    setBusy(true);
    setNotice('');
    let done = 0, stale = 0, failed = 0;
    try {
      for (const player of players) {
        if (controller.signal.aborted) return;
        patch(player, { error: '' });
        try {
          if (completed(await task(player, controller.signal))) done += 1;
        } catch (error) {
          if (controller.signal.aborted) return;
          if (error.status === 409) {
            stale += 1;
            patch(player, { source: null, open: false, preview: null, approved: false });
          } else {
            failed += 1;
            patch(player, { error: error.message });
          }
        }
      }
      if (stale) await load(controller.signal);
      if (!controller.signal.aborted) setNotice([
        done && summary(done), stale && `${stale} changed or already reviewed.`, failed && `${failed} could not be completed.`,
      ].filter(Boolean).join(' '));
    } finally {
      work.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const decide = async (player, source, action, signal) => {
    await writePortraitReview(player, source.version, action, signal);
    updatePlayer(player, { decision: action, sourceVersion: source.version });
    if (action !== 'original') patch(player, { source: null, open: false, preview: null, approved: false });
  };
  const openSource = async (player, signal) => {
    const source = await reviewPortraitSource(player, signal);
    if (source.transparent) {
      await decide(player, source, 'edited', signal);
      return null;
    }
    patch(player, { source, open: true });
    if (player.decision === 'original' && player.sourceVersion !== source.version) {
      patch(player, { preview: null, approved: false });
      updatePlayer(player, { decision: null, sourceVersion: null });
      return null;
    }
    return source;
  };
  const preview = async (player, signal) => {
    const source = await openSource(player, signal);
    if (!source) return false;
    const framed = await frameReviewPortrait(source.blob);
    const result = await removePortraitBackground(framed, signal);
    patch(player, { preview: result, approved: false });
    return true;
  };
  const save = async (player, signal) => {
    const { source, preview: file } = rows[photoKey(player)];
    const result = await writePortraitReview(player, source.version, 'save', signal, file);
    updatePlayer(player, { decision: 'edited', imageUrl: result.imageUrl });
    patch(player, { source: null, preview: null });
  };

  const remaining = (queue?.players ?? []).filter(pending);
  const unavailable = (queue?.players ?? []).filter((player) => player.decision === 'unavailable').length;
  const illustrations = (queue?.players ?? []).filter((player) => player.decision === 'illustration').length;
  const byTeam = new Map();
  for (const player of remaining) {
    if (!byTeam.has(player.teamId)) byTeam.set(player.teamId, []);
    byTeam.get(player.teamId).push(player);
  }
  const selected = seasonId ? queue?.teams?.filter((team) => teams.has(team.id)) ?? [] : [{ id: null }];
  const included = (player) => !excluded.has(photoKey(player));
  const candidates = selected.flatMap((team) => byTeam.get(team.id) ?? []).filter((p) => p.decision === 'original' && included(p));
  const ready = candidates.filter((p) => !rows[photoKey(p)]?.preview);
  const approved = candidates.filter((p) => rows[photoKey(p)]?.approved);
  const first = queue?.teams?.find((team) => byTeam.has(team.id));
  const toggle = (setter, value) => setter((old) => {
    const next = new Set(old);
    if (next.has(value)) next.delete(value); else next.add(value);
    return next;
  });
  return (
    <div className="grid min-w-0 gap-6">
      {backHref && <div><Button href={backHref}>{seasonId ? 'Back to teams' : 'Back to people'}</Button></div>}
      <PageHeader title={seasonId ? 'Review portraits' : 'Player portraits'} />
      {problem && <ErrorState thing="portrait reviews" problem={problem} onRetry={() => load(new AbortController().signal)} />}
      {!queue && !problem && <Skeleton shape="row" count={5} label="Loading portrait reviews" />}
      {queue && seasonId && (
        <Section title="Teams" action={first && <Button disabled={busy} onClick={() => setTeams(new Set([first.id]))}>Continue review</Button>}>
          <fieldset aria-label="Teams to review" disabled={busy} className="m-0 grid min-w-0 border-0 border-t border-rule p-0">
            {queue.teams.map((team) => (
              <label key={team.id} className="flex min-h-target min-w-0 items-center gap-3 border-b border-rule text-cell">
                <input type="checkbox" className={checkbox} aria-label={team.name} aria-describedby={'portrait-count-' + team.id}
                  checked={teams.has(team.id)} onChange={() => toggle(setTeams, team.id)} />
                <span className="min-w-0 flex-1 break-words">{team.name}</span>
                <span id={'portrait-count-' + team.id} className="text-note text-fg-secondary">{byTeam.get(team.id)?.length ?? 0} remaining</span>
              </label>
            ))}
          </fieldset>
        </Section>
      )}
      {queue && !selected.length && <EmptyState body={remaining.length ? 'Select teams to review their portraits.' : 'No portraits need review.'} />}
      {illustrations > 0 && <p className="m-0 text-note text-fg-secondary">{illustrations === 1 ? '1 illustrated portrait was skipped.' : illustrations + ' illustrated portraits were skipped.'}</p>}
      {unavailable > 0 && <p className="m-0 text-note text-fg-secondary">{unavailable === 1 ? '1 photo is unavailable for review.' : `${unavailable} photos are unavailable for review.`}</p>}
      {selected.map((team) => {
        const players = byTeam.get(team.id) ?? [];
        return (
          <Section key={team.id ?? 'unrostered'} title={team.name ?? 'Players without a team'}>
            {players.length ? (
              <ul className="m-0 grid list-none border-t border-rule p-0">
                {players.map((player) => {
                  const key = photoKey(player);
                  const row = rows[key] ?? {};
                  return <PlayerReview key={key} player={player} row={row} included={included(player)} busy={busy}
                    onInclude={() => toggle(setExcluded, key)} onApprove={() => patch(player, { approved: !row.approved })}
                    onOpen={() => row.open ? patch(player, { open: false }) : run([player], openSource, () => '', () => false)}
                    onDecision={(action) => run([player], (p, signal) => decide(p, row.source, action, signal), () => 'Review saved.')} />;
                })}
              </ul>
            ) : <EmptyState body="No portraits need review here." />}
          </Section>
        );
      })}
      {(ready.length > 0 || approved.length > 0) && (
        <div className="flex flex-wrap gap-3">
          {ready.length > 0 && <Button variant={approved.length ? 'secondary' : 'primary'} disabled={busy}
            onClick={() => run(ready, preview, (count) => `${count} ready to review.`, Boolean)}>Preview background removal ({ready.length})</Button>}
          {approved.length > 0 && <Button variant="primary" disabled={busy}
            onClick={() => run(approved, save, (count) => `${count} portraits saved.`)}>Save approved portraits ({approved.length})</Button>}
        </div>
      )}
      <p role="status" className="m-0 text-cell text-fg-secondary">{busy ? 'Working on portraits…' : notice}</p>
    </div>
  );
}
