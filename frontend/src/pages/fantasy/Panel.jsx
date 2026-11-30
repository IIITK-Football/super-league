/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId } from 'react';
import { cn } from '../../utils/cn';

// One titled card of the fantasy page.
export function Panel({ title, action, className, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('min-w-0 rounded-card bg-surface-card p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-3 pt-1">
        <h2 id={id} className="display m-0 text-card-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
