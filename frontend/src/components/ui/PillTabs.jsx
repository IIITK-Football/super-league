/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useRef } from 'react';
import { cn } from '../../utils/cn';

// Pills that do not fit wrap onto the next line; they never scroll sideways.
// Tabs: [{ key, label, hidden }]. A section the season does not enable is passed hidden. Panels use the id
// `${idPrefix}-panel-${key}` and are labelled by `${idPrefix}-tab-${key}`.
export function PillTabs({ tabs, value, onChange, label, idPrefix = 'tabs', className }) {
  const list = useRef(null);
  const shown = tabs.filter((tab) => !tab.hidden);
  const selected = shown.some((tab) => tab.key === value) ? value : shown[0]?.key;
  const onKeyDown = (event) => {
    const at = shown.findIndex((tab) => tab.key === selected);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: shown.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = shown[(to + shown.length) % shown.length];
    onChange(next.key);
    list.current.querySelector(`[data-key="${next.key}"]`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn('font-body flex flex-wrap gap-3', className)}>
      {shown.map((tab) => {
        const on = tab.key === selected;
        return (
          <button key={tab.key} type="button" role="tab" data-key={tab.key} id={`${idPrefix}-tab-${tab.key}`}
            aria-selected={on} aria-controls={`${idPrefix}-panel-${tab.key}`} tabIndex={on ? 0 : -1} onClick={() => onChange(tab.key)}
            className={cn('display min-h-target shrink-0 rounded-pill border px-4 text-pill transition-colors duration-100 laptop:text-base',
              on ? 'border-accent bg-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
