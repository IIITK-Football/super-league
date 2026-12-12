/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';

// One shoot-out kick: a filled disc when it went in, a ring with a cross when it was missed. Decorative: the words around
// it say who took it and how it went. Used on the scorer's panel and the public match page.
export function KickMark({ scored, className }) {
  return (
    <span aria-hidden="true" className={cn('inline-grid size-7 place-items-center rounded-full text-cell font-bold leading-none',
      scored ? 'bg-accent text-fg-on-accent' : 'border-2 border-danger text-danger', className)}>
      {scored ? null : '✕'}
    </span>
  );
}
