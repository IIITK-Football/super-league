/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The parts every dictator page is made of: a header with its sub-pages, compact rows that open one thing, facts read
// at a glance, and the one panel where anything is edited or added. Built from the design system (Sheet, controls,
// row-hover), so every page reads and behaves the same.
import { Link, NavLink } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Sheet } from '../../ui/Sheet';
import { errorClass, noticeClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { useConfirm } from './confirm';

export { ConfirmProvider, useConfirm } from './confirm';

// Title, one line of context, the page's one action, and its sub-pages as tabs.
export function PageHeader({ title, meta, action, tabs }) {
  return (
    <header className={cn('grid gap-3 border-b border-rule', !tabs && 'pb-4')}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="grid min-w-0 gap-1">
          <h1 className="display m-0 text-[1.75rem] leading-none [overflow-wrap:anywhere] laptop:text-[2rem]">{title}</h1>
          {meta && <p className="m-0 text-cell text-fg-secondary">{meta}</p>}
        </div>
        {action && <div className="flex flex-wrap gap-2">{action}</div>}
      </div>
      {tabs && (
        <nav aria-label={`${title} pages`} className="-mb-px flex flex-wrap gap-x-6">
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end ?? true}
              className={({ isActive }) => cn('display flex min-h-target items-center gap-2 border-b-2 text-pill no-underline transition-colors duration-(--duration-fast)',
                isActive ? 'border-accent text-fg' : 'border-transparent text-fg-secondary hover:text-fg')}>
              {tab.label}
              {tab.badge ? <span className="grid min-w-5 place-items-center rounded-pill bg-accent px-1.5 text-note font-bold tabular-nums text-fg-on-accent">{tab.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  );
}

// A titled part of a page.
export function Section({ title, action, children, className, label }) {
  return (
    <section aria-label={label ?? title} className={cn('grid grid-cols-1 gap-3', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="m-0 text-label font-bold uppercase tracking-[0.04em] text-fg-secondary">{title}</h2>}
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

// One line of a list. With `onOpen` or `to` the whole row opens its thing; `aside` holds a status or a figure and
// `actions` holds row buttons (they stay outside the opening control).
export function Row({ title, meta, aside, onOpen, to, actions, label }) {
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
  const open = 'row-hover flex min-h-[56px] min-w-0 flex-1 items-center gap-4 px-2 py-2 text-left text-fg no-underline';
  return (
    <li className="flex items-center gap-2 border-b border-rule">
      {to ? <Link to={to} aria-label={label} className={open}>{body}</Link>
        : onOpen ? <button type="button" aria-label={label} onClick={onOpen} className={open}>{body}</button>
          : <div className="flex min-h-[56px] min-w-0 flex-1 items-center gap-4 px-2 py-2">{body}</div>}
      {actions && <span className="flex shrink-0 gap-1 pr-1">{actions}</span>}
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

// The one place anything is edited or added: a panel on the right from tablet width, the whole screen on a phone.
// `footer` holds its actions. Closing with unsaved changes (`dirty`) asks first.
export function EditPanel({ open, title, onClose, dirty, error, notice, footer, children, id }) {
  const confirm = useConfirm();
  const close = async () => {
    if (dirty && !(await confirm({ title: 'Discard your changes?', confirmLabel: 'Discard', danger: true }))) return;
    onClose();
  };
  return (
    <Sheet id={id} label={title} open={open} onClose={close} className="gap-0 pb-0">
      <h2 className="display m-0 pb-4 text-card-title">{title}</h2>
      <div className="grid grid-cols-1 content-start gap-5 pb-6">
        <Notice tone="bad">{error}</Notice>
        <Notice>{notice}</Notice>
        {children}
      </div>
      {footer && <div className="sticky bottom-0 mt-auto flex flex-wrap gap-3 border-t border-rule bg-surface-sheet py-4">{footer}</div>}
    </Sheet>
  );
}
