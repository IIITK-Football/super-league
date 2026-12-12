/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId, useRef } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { cn } from '../../utils/cn';
import { usePillFill } from './pillFill';

// Pills that do not fit wrap onto the next line; they never scroll sideways. The filled pill slides to the new tab (or,
// on another row, fades in there).
// Tabs: [{ key, label, hidden }]. A section the season does not enable is passed hidden. Panels use the id
// `${idPrefix}-panel-${key}` and are labelled by `${idPrefix}-tab-${key}`.
// `fit`: a short set (up to five) that shares one row on a phone instead of wrapping onto a second line.
export function PillTabs({ tabs, value, onChange, label, idPrefix = 'tabs', className, fit = false }) {
  const list = useRef(null);
  const group = useId();
  const shown = tabs.filter((tab) => !tab.hidden);
  const selected = shown.some((tab) => tab.key === value) ? value : shown[0]?.key;
  const fill = usePillFill(list, selected);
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
    <LayoutGroup id={group}>
    <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn('font-body flex gap-2', fit ? 'flex-nowrap gap-1.5 sm:gap-2' : 'flex-wrap', className)}>
      {shown.map((tab) => {
        const on = tab.key === selected;
        return (
          <button key={tab.key} type="button" role="tab" data-key={tab.key} id={`${idPrefix}-tab-${tab.key}`}
            aria-selected={on} aria-controls={`${idPrefix}-panel-${tab.key}`} tabIndex={on ? 0 : -1} onClick={() => onChange(tab.key)}
            className={cn('display press relative isolate min-h-target rounded-pill border text-pill laptop:text-base',
              fit ? 'min-w-0 flex-auto whitespace-nowrap px-2 max-[359px]:px-1.5 max-[359px]:text-note sm:flex-none sm:px-4' : 'shrink-0 px-4',
              on ? 'border-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>
            {on && <motion.span aria-hidden="true" {...fill} className="absolute inset-0 -z-10 rounded-pill bg-accent" />}
            {tab.label}
          </button>
        );
      })}
    </div>
    </LayoutGroup>
  );
}
