/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId, useRef } from 'react';
import { Menu } from './Menu';
import { cn } from '../../utils/cn';

const control = 'h-[50px] w-full rounded-input border border-surface-input bg-surface-input px-4 text-base text-fg placeholder:text-fg-muted disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-danger';

const answer = 'display-italic w-full border-0 border-b-2 border-rule bg-transparent px-0 pb-3 pt-1 text-prompt leading-none text-fg caret-accent outline-none transition-colors duration-(--duration-base) placeholder:text-fg-muted placeholder:opacity-40 focus:border-accent focus-visible:outline-none aria-[invalid=true]:border-danger laptop:text-h1 [&>option]:bg-surface-card [&>option]:text-base [&>option]:not-italic';

// An input, or the drop-down Menu when it has `options` ([{ value, label }]; values are text, and `onChange` still gets an
// event-like `{ target: { value } }`). An error names the problem and the fix. `hideLabel`
// keeps the label for assistive technology only, where a prompt above already says it.
// `big` is an answer typed large on an underline, for one question at a time.
export function Field({ label, options, error, reason, className, hideLabel = false, big = false, ...props }) {
  const id = useId();
  const holder = useRef(null);
  const noteId = `${id}-note`;
  const note = error || (props.disabled ? reason : null);
  const look = big ? answer : control;
  const shared = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? noteId : undefined, className: look, ...props };
  return (
    <div className={cn('font-body grid grid-cols-[minmax(0,1fr)] gap-2', className)}>
      {options
        ? <span id={id} className={hideLabel ? 'sr-only' : 'text-label font-bold uppercase text-fg-secondary'}>{label}</span>
        : <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-label font-bold uppercase text-fg-secondary'}>{label}</label>}
      {options ? (
        <span className="relative block" ref={holder}>
        <Menu label={label} value={String(props.value ?? '')} className={cn('h-[50px] w-full rounded-input bg-surface-input px-4', error ? 'border-danger' : 'border-surface-input')}
          placeholder={props.placeholder ?? 'Choose'} disabled={props.disabled} invalid={Boolean(error)} describedBy={note ? noteId : undefined}
          options={options.map((option) => ({ ...option, value: String(option.value) }))}
          required={props.required} onBlur={props.onBlur}
          onChange={(value) => props.onChange?.({ target: { value, name: props.name } })} />
        {/* A required menu still stops the form: an unseen input holds the answer, and sends focus to the menu. */}
        {props.required && !props.disabled && (
          <input tabIndex={-1} aria-hidden="true" required value={String(props.value ?? '')} onChange={() => {}} onFocus={() => holder.current?.querySelector('button')?.focus()}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0" />
        )}
        </span>
      ) : big ? (
        // A big answer shows a blinking cursor while it waits, so it reads at once as somewhere to type.
        <span className="relative block">
          <input {...shared} className={cn(look, 'peer pl-5')} placeholder={props.placeholder ?? 'Type here'} />
          {!props.value && <span aria-hidden="true" className="pointer-events-none absolute left-0 top-[0.2em] h-[0.85em] w-[3px] rounded-pill bg-accent text-prompt motion-safe:animate-caret peer-focus:hidden laptop:text-h1" />}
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
