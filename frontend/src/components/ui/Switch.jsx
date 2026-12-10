/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';

export function Switch({ children, className, ...props }) {
  return (
    <label className={cn('flex min-h-target cursor-pointer items-center justify-between gap-3 text-cell text-fg has-[:disabled]:cursor-default has-[:disabled]:opacity-50', className)}>
      {children}
      <input {...props} type="checkbox" role="switch" className="peer sr-only" />
      <span aria-hidden="true"
        className="flex h-6 w-10 shrink-0 items-center rounded-pill border border-fg-secondary bg-surface-input p-[3px] peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-checked:[&>span]:translate-x-4 peer-checked:[&>span]:bg-fg-on-accent">
        <span className="size-4 shrink-0 rounded-full bg-fg transition-transform duration-[160ms] ease-(--ease-out) motion-reduce:transition-none" />
      </span>
    </label>
  );
}
