/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId, useRef } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { cn } from '../../utils/cn';
import { usePillFill } from './pillFill';

const caption = 'text-label font-bold uppercase text-fg-secondary';

// A set of choices drawn as pills. `multiple` toggles several (each fill fades in where it is). Otherwise it is a radio
// group: one is chosen, arrows move the choice, the filled pill slides to it, and tapping the chosen pill keeps it; an
// optional question offers Clear instead.
export function Choices({ label, choices, value, onChange, multiple = false, max, error, help, required, hideLabel = false }) {
  const picked = multiple ? value || [] : value;
  const group = useId();
  const list = useRef(null);
  const fill = usePillFill(list, multiple ? null : picked || null);
  const choose = (v) => {
    if (!multiple) { onChange(v); return; }
    onChange(picked.includes(v) ? picked.filter((x) => x !== v) : (max && picked.length >= max ? [...picked.slice(1), v] : [...picked, v]));
  };
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className={hideLabel ? 'sr-only' : cn(caption, 'mb-2 p-0')}>{label}{required ? '' : ' (optional)'}</legend>
      <LayoutGroup id={group}>
        <div ref={list} role={multiple ? undefined : 'radiogroup'} aria-label={multiple ? undefined : label} onKeyDown={multiple ? undefined : (event) => {
          const at = Math.max(0, choices.findIndex((c) => c.value === picked));
          const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: choices.length - 1 }[event.key];
          if (to === undefined) return;
          event.preventDefault();
          const next = choices[(to + choices.length) % choices.length];
          onChange(next.value);
          list.current.querySelector(`[data-key="${CSS.escape(String(next.value))}"]`)?.focus();
        }} className="flex flex-wrap gap-2">
          {choices.map((c, i) => {
            const on = multiple ? picked.includes(c.value) : picked === c.value;
            const reachable = on || (!picked && i === 0);
            return (
              <button key={c.value} type="button" data-key={c.value} onClick={() => choose(c.value)}
                {...(multiple ? { 'aria-pressed': on } : { role: 'radio', 'aria-checked': on, tabIndex: reachable ? 0 : -1 })}
                className={cn('display press relative isolate min-h-target rounded-pill border px-4 text-pill laptop:text-base',
                  on ? 'border-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>
                {/* One choice: the fill slides to the new pill. Several: each fill fades in where it is, never grows. */}
                {on && <motion.span aria-hidden="true" {...(multiple ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.12, ease: 'easeOut' } } : fill)}
                  className="absolute inset-0 -z-10 rounded-pill bg-accent" />}
                {c.label}
              </button>
            );
          })}
        </div>
      </LayoutGroup>
      {!multiple && !required && picked ? <button type="button" onClick={() => onChange('')} className="justify-self-start text-label font-bold uppercase text-fg-secondary hover:text-fg min-h-target">Clear</button> : null}
      {help && !error && <p className="m-0 text-note text-fg-secondary">{help}</p>}
      {error && <p role="alert" className="m-0 flex items-center gap-2 text-cell text-fg"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
    </fieldset>
  );
}
