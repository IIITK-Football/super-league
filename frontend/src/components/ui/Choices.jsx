/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { cn } from '../../utils/cn';
import { SPRING } from './motion/presets';

const caption = 'text-label font-bold uppercase text-fg-secondary';

// A set of choices drawn as pills. `multiple` toggles several; otherwise one is chosen, and the filled pill slides from
// the old choice to the new one.
export function Choices({ label, choices, value, onChange, multiple = false, max, error, help, required, hideLabel = false }) {
  const picked = multiple ? value || [] : value;
  const group = useId();
  const choose = (v) => {
    if (!multiple) { onChange(v === picked ? '' : v); return; }
    onChange(picked.includes(v) ? picked.filter((x) => x !== v) : (max && picked.length >= max ? [...picked.slice(1), v] : [...picked, v]));
  };
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className={hideLabel ? 'sr-only' : cn(caption, 'mb-2 p-0')}>{label}{required ? '' : ' (optional)'}</legend>
      <LayoutGroup id={group}>
        <div className="flex flex-wrap gap-2">
          {choices.map((c) => {
            const on = multiple ? picked.includes(c.value) : picked === c.value;
            return (
              <button key={c.value} type="button" aria-pressed={on} onClick={() => choose(c.value)}
                className={cn('display press relative isolate min-h-target rounded-pill border px-4 text-pill laptop:text-base',
                  on ? 'border-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>
                {/* One choice: the fill slides to the new pill. Several: each fill fades in where it is, never grows. */}
                {on && <motion.span aria-hidden="true" layoutId={multiple ? undefined : 'fill'} transition={multiple ? { duration: 0.12, ease: 'easeOut' } : SPRING}
                  initial={multiple ? { opacity: 0 } : false} animate={{ opacity: 1 }}
                  className="absolute inset-0 -z-10 rounded-pill bg-accent" />}
                {c.label}
              </button>
            );
          })}
        </div>
      </LayoutGroup>
      {help && !error && <p className="m-0 text-note text-fg-secondary">{help}</p>}
      {error && <p role="alert" className="m-0 flex items-center gap-2 text-cell text-fg"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
    </fieldset>
  );
}
