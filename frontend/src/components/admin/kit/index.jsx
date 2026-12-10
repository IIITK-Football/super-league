/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The parts every dictator page is made of: a header with its sub-pages, compact rows that open one thing, facts read
// at a glance, and the one panel where anything is edited or added. Built from the design system (Sheet, controls,
// row-hover), so every page reads and behaves the same.
import { createContext, useContext, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, CircleAlert, Search } from 'lucide-react';
import { Sheet } from '../../ui/Sheet';
import { errorClass, fieldClass, noticeClass, secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { HeadingDepth } from '../../ui/JumpRail';
import { useConfirm } from './confirm';

export { ConfirmProvider, useConfirm } from './confirm';

// What sits beside every page title: on season pages, the season menu (the dashboard provides it).
export const HeaderLead = createContext(null);

// Title (with the season menu beside it on season pages), one line of context, and the page's one action.
export function PageHeader({ title, meta, action }) {
  const lead = useContext(HeaderLead);
  return (
    <header className="grid gap-3 border-b border-rule pb-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="grid min-w-0 gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3">
            <h1 className="display m-0 text-[1.75rem] leading-none [overflow-wrap:anywhere] laptop:text-[2rem]">{title}</h1>
            {lead}
          </div>
          {meta && <p className="m-0 text-cell text-fg-secondary">{meta}</p>}
        </div>
        {action && <div className="flex flex-wrap gap-2">{action}</div>}
      </div>
    </header>
  );
}

// A titled part of a page.
export function Section({ title, action, children, className, label }) {
  const Heading = useContext(HeadingDepth) > 2 ? 'h3' : 'h2';
  return (
    <section aria-label={label ?? title} className={cn('grid grid-cols-1 gap-3', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {title && <Heading className="m-0 text-label font-bold uppercase tracking-[0.04em] text-fg-secondary">{title}</Heading>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function RowList({ label, children, className }) {
  return <ul aria-label={label} className={cn('m-0 grid list-none grid-cols-1 border-t border-rule p-0', className)}>{children}</ul>;
}

// Each row is one control or read-only information. The aside carries a short status or figure.
export function Row({ title, meta, aside, onOpen, to, label, disabled }) {
  const body = (
    <>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="min-w-0 break-words text-name font-semibold text-fg">{title}</span>
        {meta && <span className="min-w-0 break-words text-note text-fg-secondary">{meta}</span>}
      </span>
      {aside && <span className="shrink-0 text-right text-cell text-fg-secondary">{aside}</span>}
      {(onOpen || to) && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-secondary" />}
    </>
  );
  const line = 'flex min-h-[56px] w-full min-w-0 items-center gap-4 px-2 py-2';
  const open = cn(line, 'text-left text-fg no-underline', disabled ? 'opacity-50' : 'row-hover');
  return (
    <li className="border-b border-rule">
      {to ? <Link to={to} aria-label={label} className={open}>{body}</Link>
        : onOpen ? <button type="button" aria-label={label} onClick={onOpen} disabled={disabled} className={open}>{body}</button>
          : <div className={line}>{body}</div>}
    </li>
  );
}

// Facts in two columns: a label and its value.
export function Facts({ items, className }) {
  return (
    <dl className={cn('m-0 grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-6 border-t border-rule', className)}>
      {items.filter(Boolean).map(([label, value]) => (
        <div key={label} className="col-span-2 grid grid-cols-subgrid items-baseline border-b border-rule">
          <dt className="py-3 text-cell text-fg-secondary">{label}</dt>
          <dd className="m-0 min-w-0 break-words py-3 text-cell text-fg">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

// A count that opens what it counts.
export function Figure({ label, value, on, onClick, to }) {
  const inner = <>
    <span className="display text-[1.75rem] leading-none tabular-nums">{value}</span>
    <span className="text-label font-bold uppercase text-fg-secondary">{label}</span>
  </>;
  const cls = cn('press grid min-w-0 content-start gap-2 rounded-card border bg-surface-card p-3 text-left text-fg no-underline transition-colors duration-(--duration-fast)',
    on ? 'border-accent' : 'border-rule hover:bg-surface-row-hover');
  if (to) return <Link to={to} className={cls}>{inner}</Link>;
  if (!onClick) return <div className={cls}>{inner}</div>;
  return <button type="button" aria-pressed={on} onClick={onClick} className={cls}>{inner}</button>;
}

// A status word. Accent for done and good, red for refused or wrong, plain otherwise.
export function Badge({ tone = 'plain', children }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-label font-bold uppercase',
      tone === 'good' ? 'text-accent' : tone === 'bad' ? 'text-danger' : tone === 'quiet' ? 'text-fg-secondary' : 'text-fg')}>
      {tone !== 'quiet' && <span aria-hidden="true" className={cn('size-1.5 rounded-full', tone === 'good' ? 'bg-accent' : tone === 'bad' ? 'bg-danger' : 'bg-fg')} />}
      {children}
    </span>
  );
}

export function Notice({ tone = 'good', children }) {
  if (!children) return null;
  return tone === 'bad' ? <p role="alert" className={errorClass}>{children}</p> : <p role="status" className={noticeClass}>{children}</p>;
}

// The one place anything is edited or added: a panel on the right from tablet width; on a phone a full-height sheet that
// rises from the bottom and can be dragged down by its title to close. `footer` holds its actions, and the outcome of
// one (saved, or what went wrong) is said beside them, where the finger is. Closing with unsaved changes asks first.
export function EditPanel({ open, title, onClose, dirty, error, notice, footer, children, id }) {
  const confirm = useConfirm();
  const close = async () => {
    if (dirty && !(await confirm({ title: 'Discard your changes?', confirmLabel: 'Discard', danger: true }))) return;
    onClose();
  };
  return (
    <Sheet id={id} label={title} open={open} onClose={close} rise className="gap-0 pb-0">
      <h2 data-sheet-grab="" className="display m-0 touch-none pb-4 text-card-title">{title}</h2>
      <div className="grid grid-cols-1 content-start gap-5 pb-6">
        {children}
      </div>
      {(footer || error || notice) && (
        <div className="sticky bottom-0 mt-auto grid gap-3 border-t border-rule bg-surface-sheet pb-[calc(16px+env(safe-area-inset-bottom))] pt-4">
          <Notice tone="bad">{error}</Notice>
          <Notice>{notice}</Notice>
          {footer && <div className="flex flex-wrap gap-3">{footer}</div>}
        </div>
      )}
    </Sheet>
  );
}

// A list kept short: the first `limit` rows, then "Show all n". Past `searchFrom` items a search field narrows it first.
// items: any array; render(item) returns one <Row>; matches(item, text) says whether an item fits the search.
export function ShortList({ label, items, render, limit = 8, searchFrom = 20, matches, searchLabel = 'Search', empty }) {
  const [all, setAll] = useState(false);
  const [text, setText] = useState('');
  const searching = Boolean(matches) && items.length > searchFrom;
  const found = searching && text.trim() ? items.filter((item) => matches(item, text.trim().toLowerCase())) : items;
  const shown = all || text.trim() ? found : found.slice(0, limit);
  return (
    <div className="grid grid-cols-1 gap-3">
      {searching && (
        <label className="relative block">
          <span className="sr-only">{searchLabel}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-secondary" />
          <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder={searchLabel} className={cn(fieldClass, 'pl-11')} />
        </label>
      )}
      {!found.length ? <p className="m-0 text-cell text-fg-secondary">{text.trim() ? 'Nothing matches.' : empty}</p>
        : <RowList label={label}>{shown.map(render)}</RowList>}
      {!text.trim() && found.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className={cn(secondaryClass, 'justify-self-start')}>
          {all ? 'Show fewer' : `Show all ${found.length}`}
        </button>
      )}
    </div>
  );
}

// A part of a page that starts closed, such as "Archived (4)".
export function Collapsible({ title, count, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="grid grid-cols-1">
      <button type="button" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(!open)}
        className="flex min-h-target items-center gap-2 justify-self-start text-label font-bold uppercase tracking-[0.04em] text-fg-secondary hover:text-fg">
        <ChevronDown aria-hidden="true" className={cn('size-4 transition-transform duration-200 motion-reduce:transition-none', !open && '-rotate-90')} />
        {title}{count != null && <>{' '}<span className="tabular-nums">({count})</span></>}
      </button>
      <div id={contentId} inert={!open} aria-hidden={!open} className={cn('grid transition-[grid-template-rows] duration-200 ease-(--ease-in-out) motion-reduce:transition-none',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="min-h-0 overflow-hidden"><div className="pt-3">{children}</div></div>
      </div>
    </section>
  );
}

// One thing waiting for the dictator: how many (or a mark when it is not a count), what, and the way there.
export function TaskRow({ count, label, to }) {
  return (
    <li className="border-b border-rule">
      <Link to={to} className="row-hover flex min-h-[56px] items-center gap-4 px-2 py-2 text-fg no-underline">
        {count == null
          ? <span className="grid min-w-[2.5ch] justify-items-end text-accent"><CircleAlert aria-hidden="true" className="size-5" /></span>
          : <span className="display min-w-[2.5ch] text-right text-[1.5rem] leading-none tabular-nums text-accent">{count}</span>}{' '}
        <span className="min-w-0 flex-1 break-words text-name font-semibold">{label}</span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-secondary" />
      </Link>
    </li>
  );
}
