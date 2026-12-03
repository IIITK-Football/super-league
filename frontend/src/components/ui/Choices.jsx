/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';

const caption = 'text-label font-bold uppercase text-fg-secondary';

// A set of choices drawn as pills. `multiple` toggles several; otherwise one is chosen.
export function Choices({ label, choices, value, onChange, multiple = false, max, error, help, required }) {
  const picked = multiple ? value || [] : value;
  const choose = (v) => {
    if (!multiple) { onChange(v === picked ? '' : v); return; }
    onChange(picked.includes(v) ? picked.filter((x) => x !== v) : (max && picked.length >= max ? [...picked.slice(1), v] : [...picked, v]));
  };
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className={cn(caption, 'mb-2 p-0')}>{label}{required ? '' : ' (optional)'}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((c) => {
          const on = multiple ? picked.includes(c.value) : picked === c.value;
          return <button key={c.value} type="button" aria-pressed={on} onClick={() => choose(c.value)}
            className={cn('display min-h-target rounded-pill border px-4 text-pill transition-colors duration-100 laptop:text-base',
              on ? 'border-accent bg-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>{c.label}</button>;
        })}
      </div>
      {help && !error && <p className="m-0 text-note text-fg-secondary">{help}</p>}
      {error && <p role="alert" className="m-0 flex items-center gap-2 text-cell text-fg"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
    </fieldset>
  );
}
