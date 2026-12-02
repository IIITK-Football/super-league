/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';

const control = 'h-[50px] w-full rounded-input border border-surface-input bg-surface-input px-4 text-base text-fg placeholder:text-fg-muted disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-danger';

// An input, or a select when it has `options` ([{ value, label }]). An error names the problem and the fix.
export function Field({ label, options, error, reason, className, ...props }) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || (props.disabled ? reason : null);
  const shared = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? noteId : undefined, className: control, ...props };
  return (
    <div className={cn('font-body grid gap-2', className)}>
      <label htmlFor={id} className="text-label font-bold uppercase text-fg-secondary">{label}</label>
      {options ? (
        <span className="relative">
          <select {...shared} className={cn(control, 'appearance-none pr-10')}>
            {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" />
        </span>
      ) : <input {...shared} />}
      {note && (
        <p id={noteId} className="m-0 flex items-center gap-2 text-cell text-fg">
          {error && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />}
          {note}
        </p>
      )}
    </div>
  );
}
