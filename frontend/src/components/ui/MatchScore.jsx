/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';
import { Odometer } from './motion/Odometer';

export function MatchScore({ home, away, className }) {
  return (
    <span aria-hidden="true" className={cn('display-italic inline-grid grid-cols-[2ch_auto_2ch] items-center gap-[0.15em] whitespace-nowrap text-accent tabular-nums', className)}>
      <Odometer value={home} className="justify-self-end" />
      <span>–</span>
      <Odometer value={away} className="justify-self-start" />
    </span>
  );
}

export function GoalLabel() {
  return <span aria-hidden="true" className="text-note font-bold leading-tight text-accent">Goal</span>;
}
