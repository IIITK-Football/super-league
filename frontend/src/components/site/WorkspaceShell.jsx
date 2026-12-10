/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Home, LogOut, Menu } from 'lucide-react';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { cn } from '../../utils/cn';
import { Sheet } from '../ui/Sheet';
import { HidingBar } from './HidingBar';
import { X } from 'lucide-react';

const cell = 'grid min-h-[52px] min-w-[52px] shrink-0 place-items-center border-l-2 border-fg-on-chrome bg-surface-chrome px-3 text-fg-on-chrome no-underline hover:bg-surface-chrome-hover';

// The sections under their group names: the same list in the laptop rail and the phone's sheet. An item with `to` is a
// link (the dashboard's pages have addresses); otherwise it calls `onPick`. `badge` is a small count beside it.
function Sections({ nav, value, onPick }) {
  const groups = [...new Set(nav.map((item) => item.group ?? ''))];
  return groups.map((group) => (
    <div key={group} className="grid content-start">
      {group && <p className="m-0 px-3 pb-1 pt-5 text-note font-bold uppercase tracking-[0.06em] text-fg-secondary">{group}</p>}
      {nav.filter((item) => (item.group ?? '') === group).map((item) => {
        const on = item.id === value;
        const cls = cn('flex min-h-target items-center justify-between gap-2 rounded-input px-3 text-left text-cell font-semibold no-underline transition-colors duration-(--duration-fast)',
          on ? 'bg-surface-row-hover text-fg shadow-[inset_0_-1px_var(--color-accent)]' : 'text-fg-secondary hover:bg-surface-row-hover hover:text-fg');
        const inner = <>
          <span className="min-w-0 truncate">{item.label}</span>
          {item.badge ? <span className="grid min-w-5 place-items-center rounded-pill bg-accent px-1.5 text-note font-bold tabular-nums text-fg-on-accent">{item.badge}</span> : null}
        </>;
        return item.to
          ? <Link key={item.id} to={item.to} aria-current={on ? 'page' : undefined} onClick={() => onPick?.(item.id)} className={cls}>{inner}</Link>
          : <button key={item.id} type="button" aria-current={on ? 'page' : undefined} onClick={() => onPick(item.id)} className={cls}>{inner}</button>;
      })}
    </div>
  ));
}

// The dictator, scorer, captain and editor workspaces share one frame: the site's light bar with the workspace's name,
// the way home and sign out, and the work in one column. A workspace with several sections lists them in grouped rows:
// a rail beside the work on laptops; on phones the menu button in the bar, which opens the same list.
// `nav`: [{ id, label, group }].
// `bar` takes the title's place in the light bar (the dictator's division).
export function WorkspaceShell({ title, nav, value, onChange, onSignOut, homeLink = true, bar, children }) {
  useImmersiveMeta();
  const [open, setOpen] = useState(false);
  const several = nav?.length > 1; // a single section needs no navigation: the bar already names the workspace
  const pick = (id) => { setOpen(false); onChange?.(id); };
  return (
    <div className="sl-root min-h-svh bg-surface-page">
      <HidingBar hold={open} stayFrom="(min-width: 60rem)">
      <header className="flex border-2 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] border-fg-on-chrome bg-surface-chrome [&_:focus-visible]:-outline-offset-4 [&_:focus-visible]:outline-fg-on-chrome">
        {/* With a bar (the dictator's division), the bar leads and the workspace's name is only read aloud. */}
        <p className={cn('display m-0 min-h-[52px] min-w-0 items-center truncate bg-surface-chrome px-3 text-base text-fg-on-chrome',
          bar ? 'sr-only' : 'flex flex-1')}>{title}</p>
        {bar && <div className="flex min-w-0 flex-1">{bar}</div>}
        {homeLink && <Link to="/" aria-label="Home" className={cell}><Home aria-hidden="true" className="size-6" /></Link>}
        {/* With sections, signing out sits at the foot of their list on phones (an action, not a place), so the bar
            keeps only Home and the menu; on laptops it stays in the bar. */}
        {onSignOut && (
          <button type="button" onClick={onSignOut} aria-label="Sign out" className={cn(cell, several && 'max-laptop:hidden')}><LogOut aria-hidden="true" className="size-6" /></button>
        )}
        {several && (
          <button type="button" aria-label={open ? 'Close sections' : 'Sections menu'} aria-haspopup="dialog" aria-expanded={open} aria-controls="workspace-sections"
            onClick={() => setOpen((was) => !was)} className={cn(cell, 'w-[52px] px-0 laptop:hidden')}>
            {open ? <X aria-hidden="true" className="size-6" /> : <Menu aria-hidden="true" className="size-6" />}
          </button>
        )}
      </header>
      </HidingBar>
      <div className={cn('mx-auto grid w-full max-w-content grid-cols-[minmax(0,1fr)] items-start gap-4 px-gutter py-5 sm:px-gutter-md laptop:px-gutter-lg',
        several && 'laptop:grid-cols-[210px_minmax(0,1fr)] laptop:gap-8')}>
        {several && (
          <>
            <nav aria-label="Sections" className="sticky top-[72px] hidden max-h-[calc(100dvh-88px)] content-start overflow-y-auto laptop:grid">
              <Sections nav={nav} value={value} onPick={pick} />
            </nav>
            <Sheet id="workspace-sections" label="Sections" underBar open={open} onClose={() => setOpen(false)}>
              <Sections nav={nav} value={value} onPick={pick} />
              {onSignOut && (
                <button type="button" onClick={() => { setOpen(false); onSignOut(); }}
                  className="mt-2 flex min-h-target items-center gap-2 border-t border-rule px-3 pt-4 text-left text-cell font-semibold text-fg-secondary hover:text-fg">
                  <LogOut aria-hidden="true" className="size-5" /> Sign out
                </button>
              )}
            </Sheet>
          </>
        )}
        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
