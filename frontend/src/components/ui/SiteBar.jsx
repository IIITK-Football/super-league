/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { Menu as MenuIcon, User, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import FutCard from '../players/FutCard';
import { Crest } from './Crest';
import { Menu } from './Menu';

// The cell shared by every button at the bar's right-hand end.
export const barCell = 'grid h-[52px] w-[44px] shrink-0 sm:w-[52px] place-items-center border-l border-chrome-rule bg-surface-chrome px-0 text-fg-on-chrome/85 no-underline hover:bg-surface-chrome-hover aria-expanded:bg-surface-chrome-hover';

// The one bar at the top of every page, public and workspace: a lead (the division picker, or a workspace's name) and
// then its cells. Pages decide what the cells do; the look, the order and the safe-area handling live only here.
export function SiteBar({ lead, children, className }) {
  return (
    <header className={cn('font-body flex border-b border-chrome-rule bg-surface-chrome pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] [&_:focus-visible]:outline-fg-on-chrome [&_:focus-visible]:-outline-offset-4', className)}>
      {lead}
      {children}
    </header>
  );
}

// The division drop-down, plain on the light bar: the current division's crest, its name in the display face and the
// arrow beside it. Each division in the list is shown by its crest; `onChoose` gets its slug.
export function DivisionPicker({ divisions, currentSlug, onChoose, className }) {
  return (
    <div className="flex min-w-0 flex-1">
      <Menu label="Division" tone="chrome" arrowBeside value={currentSlug || ''} placeholder="Division"
        className={cn('display flex-1 text-pill text-fg sm:text-base', className)}
        options={divisions.map((d) => ({
          value: d.slug, label: d.name, note: d.visibility && d.visibility !== 'public' ? (d.visibility === 'registration' ? 'Link only' : 'Hidden') : null,
          icon: <Crest name={d.name} logoUrl={d.logo_url} size={28} className="bg-surface-chrome-hover text-fg-on-chrome" />,
        }))}
        onChange={onChoose} />
    </div>
  );
}

// Signed out there is one thing to do, so the cell goes straight to sign-in. `account` is null when signed out, or
// { player } for a signed-in viewer.
export function AccountCell({ account }) {
  if (!account) return <Link to="/login" className={barCell} aria-label="Sign in"><User aria-hidden="true" className="size-6" /></Link>;
  if (account.player) return <Link to="/profile#player-card" className={barCell} aria-label="Your player card"><span aria-hidden="true"><FutCard player={account.player} size={28} /></span></Link>;
  return <Link to="/profile" className={barCell} aria-label="Account"><User aria-hidden="true" className="size-6" /></Link>;
}

// The button that opens a sheet. `label` is what the sheet is called ("Menu", "Sections").
export function SheetCell({ open, onToggle, label = 'Menu', closeLabel, controls, dialog = false, className }) {
  return (
    <button type="button" className={cn(barCell, className)} aria-expanded={open} aria-controls={controls} aria-haspopup={dialog ? 'dialog' : undefined}
      aria-label={open ? closeLabel ?? `Close ${label.toLowerCase()}` : label} onClick={onToggle}>
      {open ? <X aria-hidden="true" className="size-6" /> : <MenuIcon aria-hidden="true" className="size-6" strokeWidth={2} />}
    </button>
  );
}
