/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A small number typed on the phone's number pad: a rating, a stat, a jersey. It is a text field that takes digits only
// (never a number field: a stray wheel or trackpad scroll would change it, and it accepts "e" and "-"), the value set
// large and centred, and clamped into range when the visitor leaves it. No steppers: these numbers jump by a lot.
// onChange receives the digits typed, as a string ('' when empty).
import { useId } from 'react';
import { cn } from '../../utils/cn';

export function StatField({ label, value, onChange, onBlur, min = 1, max = 99, error, hideLabel = false, className, ...props }) {
  const id = useId();
  const noteId = `${id}-note`;
  const digits = String(max).length;
  const leave = (event) => {
    const text = String(value ?? '').trim();
    if (text !== '') {
      const clamped = Math.min(max, Math.max(min, Number(text)));
      if (String(clamped) !== text) onChange(String(clamped));
    }
    onBlur?.(event);
  };
  return (
    <div className={cn('font-body grid content-start gap-2', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-label font-bold uppercase text-fg-secondary'}>{label}</label>
      <input id={id} type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="next" autoComplete="off" maxLength={digits}
        value={value ?? ''} onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, digits))} onBlur={leave}
        aria-invalid={error ? true : undefined} aria-describedby={error ? noteId : undefined}
        className="display h-[56px] w-full rounded-input border border-surface-input bg-surface-input px-2 text-center text-[24px] tabular-nums text-fg placeholder:text-fg-muted aria-[invalid=true]:border-danger"
        {...props} />
      {error && <p id={noteId} className="m-0 flex items-center gap-2 text-note text-fg"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
    </div>
  );
}
