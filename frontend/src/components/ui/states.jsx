/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Loading, empty, error and stale states. Each lives inside the frame of the component it stands for.
import { useEffect, useState } from 'react';
import { cn } from '../../utils/cn';
import { Button } from './Button';

// A loading state is the page arriving: each shape is drawn like the content it stands for (a table has its crests
// and numbers, a match its two sides and score), so nothing moves when the answer lands. It never says "loading"
// on screen; the label is for screen readers. Nothing is drawn for the first 300 ms, so a fast answer never
// flashes it; once drawn it stays at least 400 ms (useApi holds the answer), so it never blinks for a frame. The
// shapes breathe together in one slow wave (at most six steps); with less motion they hold still.
function useDue(delay) {
  const [due, setDue] = useState(delay === 0);
  useEffect(() => {
    if (delay === 0) return undefined;
    const timer = setTimeout(() => setDue(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return due;
}

// One mark on a surface: a line of text, a crest, a number.
const Bone = ({ className }) => <i aria-hidden="true" className={cn('block rounded-full bg-white/10', className)} />;
const WIDTHS = ['w-[62%]', 'w-[46%]', 'w-[54%]', 'w-[38%]'];
const line = (i) => WIDTHS[i % WIDTHS.length];

const ranked = (i) => (
  <>
    <Bone className="h-3 w-3" /><Bone className="size-7" /><Bone className={cn('h-3', line(i))} /><Bone className="ml-auto h-4 w-6" />
  </>
);
const sides = (i) => (
  <>
    <Bone className={cn('ml-auto h-3', line(i))} /><Bone className="size-8" /><Bone className="h-5 w-12" />
    <Bone className="size-8" /><Bone className={cn('h-3', line(i + 1))} />
  </>
);
const LIST = {
  row: { count: 4, box: 'flex h-[56px] items-center gap-3 px-3', draw: ranked },
  table: { count: 9, box: 'flex h-[46px] items-center gap-3 px-3', draw: ranked },
  card: { count: 3, box: 'grid h-[92px] grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-3 px-4 laptop:h-[72px]', draw: sides },
  nowbar: { count: 1, box: 'grid h-[80px] grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-3 px-4', draw: sides },
  field: { count: 1, box: 'flex h-[50px] items-center px-4', draw: (i) => <Bone className={cn('h-3', line(i + 3))} /> },
  fut: { count: 1, box: 'h-[220px] w-[150px]', draw: () => null },
};

const surface = (due) => cn('rounded-card bg-surface-card skeleton-breathe', !due && 'invisible');
const wave = (i) => ({ animationDelay: `${Math.min(i, 5) * 110}ms` });
function Box({ due, at = 0, className, children }) {
  return <span data-testid="skeleton-box" style={wave(at)} className={cn(surface(due), className)}>{children}</span>;
}

// Whole arrangements, for the screens whose content is more than a list.
const stack = (i) => <span className="grid flex-1 gap-2"><Bone className={cn('h-4', line(i))} /><Bone className={cn('h-3', line(i + 2))} /></span>;
const ARRANGED = {
  // A match view or club page: the stage with its two sides, then what happened.
  scoreline: (due) => (
    <>
      <Box due={due} className="grid h-[180px] grid-cols-[1fr_auto_1fr] items-center justify-items-center gap-4 px-6">
        <Bone className="size-[72px]" /><Bone className="h-9 w-20" /><Bone className="size-[72px]" />
      </Box>
      {[1, 2, 3].map((i) => <Box key={i} due={due} at={i} className="flex h-[56px] items-center justify-center gap-4"><Bone className="h-3 w-28" /><Bone className="h-4 w-8" /><Bone className="h-3 w-28" /></Box>)}
    </>
  ),
  // The clubs: crest cards.
  clubs: (due) => (
    <span className="grid grid-cols-2 gap-3 laptop:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => <Box key={i} due={due} at={i % 4} className="grid h-[220px] content-between justify-items-center p-4 laptop:h-[280px]"><Bone className="mt-8 size-24" /><Bone className="h-4 w-3/5 justify-self-start" /></Box>)}
    </span>
  ),
  // Leader boards: the leader with their card, then the ranks.
  boards: (due) => (
    <span className="grid gap-3 laptop:grid-cols-2">
      {[0, 1].map((side) => (
        <span key={side} className="grid content-start gap-1">
          <Box due={due} at={side} className="flex h-[190px] items-center gap-4 p-5"><Bone className="h-[150px] w-[104px] rounded-card" />{stack(side)}</Box>
          {[1, 2, 3, 4].map((i) => <Box key={i} due={due} at={side + i} className="flex h-[56px] items-center gap-3 px-3">{ranked(i)}</Box>)}
        </span>
      ))}
    </span>
  ),
  // The newsroom's front: a lead picture and the stories under it.
  news: (due) => (
    <>
      <Box due={due} className="flex h-[260px] items-end p-5 laptop:h-[360px]">{stack(0)}</Box>
      <span className="grid gap-3 sm:grid-cols-3">{[1, 2, 3].map((i) => <Box key={i} due={due} at={i} className="flex h-[180px] items-end p-4">{stack(i)}</Box>)}</span>
    </>
  ),
  // Reading: a headline and its lines.
  article: (due) => (
    <Box due={due} className="grid max-w-[72ch] gap-3 p-5">
      <Bone className="h-8 w-3/4" /><Bone className="mb-4 h-3 w-1/4" />
      {['w-full', 'w-[94%]', 'w-[98%]', 'w-[70%]', 'w-full', 'w-[88%]', 'w-[52%]'].map((w, i) => <Bone key={i} className={cn('h-3', w)} />)}
    </Box>
  ),
};

export function Skeleton({ shape = 'row', count, delay = 300, label = 'Loading', className }) {
  const due = useDue(delay);
  const list = LIST[shape];
  return (
    <div role="status" aria-label={label} className={cn('font-body grid grid-cols-[minmax(0,1fr)]', list ? 'gap-1' : 'gap-3', className)}>
      {list
        ? Array.from({ length: count ?? list.count }, (_, i) => <Box key={i} due={due} at={i} className={list.box}>{list.draw(i)}</Box>)
        : ARRANGED[shape](due)}
    </div>
  );
}

// A whole page on its way, before even its title is known: heading, pills, then a stage and two lists.
export function PageSkeleton({ label = 'Loading the page', delay = 300, className }) {
  const due = useDue(delay);
  return (
    <div role="status" aria-label={label} className={cn('font-body mx-auto grid w-full max-w-content grid-cols-[minmax(0,1fr)] gap-4 px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg', className)}>
      <Box due={due} className="h-[46px] w-[240px] max-w-full" />
      <span className="flex gap-2">{[0, 1, 2].map((i) => <Box key={i} due={due} at={i} className="h-[44px] w-[96px] rounded-pill" />)}</span>
      <Box due={due} at={1} className="flex h-[160px] items-center gap-4 p-5"><Bone className="size-[72px]" />{stack(0)}</Box>
      <span className="grid gap-3 laptop:grid-cols-2">
        {[0, 1].map((side) => <span key={side} className="grid content-start gap-1">{[0, 1, 2, 3].map((i) => <Box key={i} due={due} at={side + i + 2} className="flex h-[56px] items-center gap-3 px-3">{ranked(i)}</Box>)}</span>)}
      </span>
    </div>
  );
}

export function EmptyState({ body, action, className }) {
  return (
    <div className={cn('font-body grid justify-items-start gap-4 rounded-card bg-surface-card p-5', className)}>
      <p className="m-0 max-w-[65ch] text-base text-fg-muted">{body}</p>
      {action}
    </div>
  );
}

// `thing` names what failed ("the table"). Without onRetry (for example "no access") there is no retry.
export function ErrorState({ thing, problem, onRetry, className }) {
  return (
    <div role="alert" className={cn('font-body grid justify-items-start gap-4 rounded-card bg-surface-card p-5', className)}>
      <p className="m-0 flex max-w-[65ch] items-center gap-2 text-base text-fg">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{problem ?? `Couldn't load ${thing}.`}
      </p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function StaleNote({ since, className }) {
  return (
    <p role="status" className={cn('font-body m-0 flex items-center gap-2 text-note font-bold uppercase text-fg-secondary', className)}>
      <span aria-hidden="true" className="size-2 rounded-full bg-fg-secondary" />
      Offline · last updated {since}
    </p>
  );
}
