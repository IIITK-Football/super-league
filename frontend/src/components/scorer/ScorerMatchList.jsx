/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The scorer's matches: every match their live assignments allow, across divisions and seasons, grouped Live,
// Upcoming and Recent. Each row opens the match at its own address (/workspaces/scorer/:matchId), so a link to one
// match can be shared with its scorer. A scorer also keeps the share posters of their own upcoming matches: Poster
// needed on a row, the poster under it (New players, Refresh) and Redraw all stale; the server allows only their own.
import { MatchLink } from '../ui/EntityLink';
import { MatchScore } from '../ui/MatchScore';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crest, EmptyState, ErrorState, LiveDot, Skeleton, dayLabel, timeLabel } from '../ui';
import { readScorer } from './scorerApi';
import { groupMatches } from './scorerModel';
import { PosterBatch } from '../poster/PosterBatch';
import { PosterNeeded, PosterPanel } from '../poster/PosterPanel';

function MatchRow({ match, linkBase, verb, posters, onPoster }) {
  const [posterOpen, setPosterOpen] = useState(false);
  const upcoming = match.status !== 'live' && match.status !== 'completed' && match.status !== 'awaiting_result';
  const where = [match.division?.name, match.season?.name].filter(Boolean).join(' · ');
  return (
    <li>
      <Link to={`${linkBase}/${match.id}`} aria-label={`${verb} ${match.home?.name} v ${match.away?.name}`}
        className="row-hover grid min-h-[64px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card bg-surface-card px-4 py-3 text-fg no-underline">
        <span className="grid min-w-0 gap-1">
          {[match.home, match.away].map((team, i) => (
            <span key={i} className="flex min-w-0 items-center gap-2">
              <Crest name={team?.name ?? ''} logoUrl={team?.logo_url} color={team?.team_color} size={22} />
              <b className="truncate text-name">{team?.name ?? 'Unknown team'}</b>
            </span>
          ))}
          {where && <span className="truncate text-note text-fg-secondary">{where}</span>}
        </span>
        <span className="grid justify-items-end gap-1 text-label text-fg-secondary">
          {upcoming ? (
            <>
              {match.date ? <><span>{dayLabel(match.date)}</span><span className="tabular-nums">{timeLabel(match.date)}</span></> : <span>Date to come</span>}
              {posters && <PosterNeeded match={match} />}
            </>
          ) : (
            <>
              <span><span className="sr-only">{match.home_score ?? 0} to {match.away_score ?? 0}</span><MatchScore home={match.home_score ?? 0} away={match.away_score ?? 0} className="text-score" /></span>
              {match.status === 'awaiting_result' ? 'Awaiting result' : match.status === 'live' ? <span className="flex items-center gap-1 font-bold uppercase"><LiveDot />Live</span>
                : <span className="font-bold uppercase">{match.result_kind && match.result_kind !== 'played' ? match.result_kind : 'Full time'}</span>}
            </>
          )}
        </span>
      </Link>
      <MatchLink match={match.id} label={`View public match: ${match.home?.name ?? 'Unknown team'} v ${match.away?.name ?? 'Unknown team'}`}
        className="inline-flex min-h-target items-center px-4 text-note text-fg-secondary">View public match</MatchLink>
      {posters && upcoming && match.home_team_id && match.away_team_id && (
        <button type="button" aria-expanded={posterOpen} onClick={() => setPosterOpen((v) => !v)}
          className="inline-flex min-h-target items-center px-4 text-note text-fg-secondary">{posterOpen ? 'Hide the poster' : 'Share poster'}</button>
      )}
      {posterOpen && <div className="px-4 pb-3"><PosterPanel matchId={match.id} onChanged={onPoster} /></div>}
    </li>
  );
}

// The referee's list (SL-125) is the same list over their own read: `readPath`, `linkBase`, `verb` and `empty` say whose.
const SCORER_EMPTY = 'No match is assigned to you right now. A dictator assigns scorers to a whole season or to one match; once you are assigned, your matches appear here.';
export function ScorerMatchList({ readPath = '/scorer/matches', linkBase = '/workspaces/scorer', verb = 'Score', empty = SCORER_EMPTY, posters = true }) {
  const [state, setState] = useState({ status: 'loading', matches: [], message: '' });
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setState((s) => ({ ...s, status: 'loading' }));
    const r = await readScorer(readPath);
    setState(r.ok ? { status: 'ready', matches: r.data ?? [], message: '' } : { status: 'error', matches: [], message: r.message ?? '' });
  }, [readPath]);
  useEffect(() => { load(); }, [load]);

  let body;
  if (state.status === 'loading') body = <Skeleton shape="row" count={5} label="Loading your matches" />;
  else if (state.status === 'error') body = <ErrorState thing="your matches" onRetry={load} />;
  else if (!state.matches.length) {
    body = <EmptyState body={empty} />;
  } else {
    body = groupMatches(state.matches).map((group) => (
      <section key={group.key} aria-labelledby={`scorer-group-${group.key}`} className="grid gap-2">
        <h2 id={`scorer-group-${group.key}`} className="display m-0 pt-2 text-card-title">{group.title}</h2>
        <ul className="m-0 grid list-none gap-2 p-0">
          {group.matches.map((m) => <MatchRow key={m.id} match={m} linkBase={linkBase} verb={verb} posters={posters} onPoster={() => load({ quiet: true })} />)}
        </ul>
      </section>
    ));
  }

  return (
    <div className="grid gap-3">
      <h1 className="display-italic m-0 text-h1">Your matches</h1>
      {posters && state.status === 'ready' && <PosterBatch ids={state.matches.filter((m) => m.poster_needed).map((m) => m.id)} onDone={() => load({ quiet: true })} />}
      {body}
    </div>
  );
}
