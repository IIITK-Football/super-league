/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId, useRef } from 'react';
import { cn } from '../../utils/cn';
import { Menu } from './Menu';

const caption = 'text-label font-bold uppercase text-fg-secondary';

// Which drawing suits a set of choices. Nothing in any of them moves or changes size when picked: only the fill of the
// chosen cell, or the tick of the chosen row, changes.
//   segmented: two or three short answers side by side in one bar of equal cells (foot, yes or no)
//   groups:    fixed tiles under captions, for answers that come in families (positions by line)
//   menu:      one answer from a longer list: the site's drop-down Menu (hostels, a custom question's options)
//   tiles:     several answers: fixed tiles in two columns, each filled when picked
function choiceLayout({ choices, multiple, groups }) {
  if (groups) return 'groups';
  if (multiple) return 'tiles';
  if (choices.length <= 3 && choices.every((c) => String(c.label).length <= 16)) return 'segmented';
  return 'menu';
}

// A question with set answers. One answer is a radio group (arrows move the choice, tapping the chosen one keeps it, an
// optional question offers Clear); `multiple` toggles several, up to `max`. `groups` ([{ label, values }]) lays the
// choices out as tiles under captions.
export function Choices({ label, choices, value, onChange, multiple = false, max, error, help, required, hideLabel = false, groups }) {
  const picked = multiple ? value || [] : value;
  const listId = useId();
  const list = useRef(null);
  const layout = choiceLayout({ choices, multiple, groups });
  const choose = (v) => {
    if (!multiple) { onChange(v); return; }
    onChange(picked.includes(v) ? picked.filter((x) => x !== v) : (max && picked.length >= max ? [...picked.slice(1), v] : [...picked, v]));
  };
  const onKeyDown = multiple ? undefined : (event) => {
    const at = Math.max(0, choices.findIndex((c) => c.value === picked));
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: choices.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = choices[(to + choices.length) % choices.length];
    onChange(next.value);
    list.current.querySelector(`[data-key="${CSS.escape(String(next.value))}"]`)?.focus();
  };
  const button = (c, i, className) => {
    const on = multiple ? picked.includes(c.value) : picked === c.value;
    const reachable = on || (!picked && i === 0);
    return (
      <button key={c.value} type="button" data-key={c.value} onClick={() => choose(c.value)}
        {...(multiple ? { 'aria-pressed': on } : { role: 'radio', 'aria-checked': on, tabIndex: reachable ? 0 : -1 })}
        className={className(on)}>
        {c.label}
      </button>
    );
  };
  const cell = (on) => cn('display press grid min-h-target min-w-0 place-items-center px-2 text-pill transition-colors duration-(--duration-fast) laptop:text-base',
    on ? 'bg-accent text-fg-on-accent' : 'text-fg-secondary hover:text-fg');
  const index = (v) => choices.findIndex((c) => c.value === v);
  let body;
  if (layout === 'segmented') {
    body = (
      <div ref={list} role={multiple ? undefined : 'radiogroup'} aria-label={multiple ? undefined : label} onKeyDown={onKeyDown}
        className="grid overflow-hidden rounded-input border border-rule divide-x divide-rule" style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}>
        {choices.map((c, i) => button(c, i, cell))}
      </div>
    );
  } else if (layout === 'groups') {
    const byValue = new Map(choices.map((c) => [c.value, c]));
    body = (
      <div ref={list} role={multiple ? undefined : 'radiogroup'} aria-label={multiple ? undefined : label} onKeyDown={onKeyDown} className="grid gap-4">
        {groups.map((g) => {
          const items = g.values.map((v) => byValue.get(v)).filter(Boolean);
          if (!items.length) return null;
          return (
            <div key={g.label} className="grid gap-2">
              <span aria-hidden="true" className={caption}>{g.label}</span>
              <div className="grid grid-cols-5 gap-2">
                {items.map((c) => button(c, index(c.value), (on) => cn(cell(on), 'rounded-input border', on ? 'border-accent' : 'border-rule')))}
              </div>
            </div>
          );
        })}
      </div>
    );
  } else if (layout === 'menu') {
    body = <Menu label={label} options={choices} value={picked || ''} onChange={onChange} placeholder="Choose one" className="justify-self-start" />;
  } else {
    body = (
      <div ref={list} className="grid grid-cols-2 gap-2">
        {choices.map((c, i) => button(c, i, (on) => cn(cell(on), 'rounded-input border px-3 text-center', on ? 'border-accent' : 'border-rule')))}
      </div>
    );
  }
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" aria-describedby={listId}>
      <legend className={hideLabel ? 'sr-only' : cn(caption, 'mb-2 p-0')}>{label}{required ? '' : ' (optional)'}</legend>
      {body}
      <span id={listId} className="sr-only">{multiple && max ? `Choose up to ${max}.` : ''}</span>
      {!multiple && !required && picked ? <button type="button" onClick={() => onChange('')} className="justify-self-start text-label font-bold uppercase text-fg-secondary hover:text-fg min-h-target">Clear</button> : null}
      {help && !error && <p className="m-0 text-note text-fg-secondary">{help}</p>}
      {error && <p role="alert" className="m-0 flex items-center gap-2 text-cell text-fg"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
    </fieldset>
  );
}
