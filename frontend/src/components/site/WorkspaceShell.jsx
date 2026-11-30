/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Home, LogOut, Menu } from 'lucide-react';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { cn } from '../../utils/cn';
import { Sheet } from '../ui/Sheet';

const cell = 'grid min-h-[52px] min-w-[52px] shrink-0 place-items-center border-l-2 border-fg-on-chrome bg-surface-chrome px-3 text-fg-on-chrome no-underline hover:bg-surface-chrome-hover';

// The sections under their group names: the same list in the laptop rail and the phone's sheet.
function Sections({ nav, value, onPick }) {
  const groups = [...new Set(nav.map((item) => item.group ?? ''))];
  return groups.map((group) => (
    <div key={group} className="grid content-start">
      {group && <p className="m-0 px-3 pb-1 pt-4 text-label font-bold uppercase text-fg-secondary">{group}</p>}
      {nav.filter((item) => (item.group ?? '') === group).map((item) => {
        const on = item.id === value;
        return (
          <button key={item.id} type="button" aria-current={on ? 'page' : undefined} onClick={() => onPick(item.id)}
            className={cn('row-hover display flex min-h-target items-center rounded-input px-3 text-left text-base',
              on ? 'bg-surface-card text-accent' : 'text-fg-muted')}>
            {item.label}
          </button>
        );
      })}
    </div>
  ));
}

// The dictator, scorer, captain and editor workspaces share one frame: the site's light bar with the workspace's name,
// the way home and sign out, and the work in one column. A workspace with several sections lists them in grouped rows:
// a rail beside the work on laptops; on phones the menu button in the bar, which opens the same list.
// `nav`: [{ id, label, group }].
export function WorkspaceShell({ title, nav, value, onChange, onSignOut, homeLink = true, children }) {
  useImmersiveMeta();
  const [open, setOpen] = useState(false);
  const several = nav?.length > 1; // a single section needs no navigation: the bar already names the workspace
  const pick = (id) => { setOpen(false); onChange(id); };
  return (
    <div className="sl-root min-h-screen bg-surface-page">
      <header className="sticky top-0 z-(--z-chrome) flex border-2 border-fg-on-chrome bg-surface-chrome [&_:focus-visible]:-outline-offset-4 [&_:focus-visible]:outline-fg-on-chrome">
        <p className="display m-0 flex min-h-[52px] min-w-0 flex-1 items-center truncate bg-surface-chrome px-3 text-base text-fg-on-chrome">{title}</p>
        {homeLink && <Link to="/" aria-label="Home" className={cell}><Home aria-hidden="true" className="size-6" /></Link>}
        {onSignOut && (
          <button type="button" onClick={onSignOut} aria-label="Sign out" className={cell}><LogOut aria-hidden="true" className="size-6" /></button>
        )}
        {several && (
          <button type="button" aria-label="Sections menu" aria-haspopup="dialog" aria-expanded={open} aria-controls="workspace-sections"
            onClick={() => setOpen(true)} className={cn(cell, 'laptop:hidden')}><Menu aria-hidden="true" className="size-6" /></button>
        )}
      </header>
      <div className={cn('mx-auto grid w-full max-w-content grid-cols-[minmax(0,1fr)] items-start gap-4 px-gutter py-5 sm:px-gutter-md laptop:px-gutter-lg',
        several && 'laptop:grid-cols-[210px_minmax(0,1fr)] laptop:gap-8')}>
        {several && (
          <>
            <nav aria-label="Sections" className="sticky top-[72px] hidden max-h-[calc(100dvh-88px)] content-start overflow-y-auto laptop:grid">
              <Sections nav={nav} value={value} onPick={pick} />
            </nav>
            <Sheet id="workspace-sections" label="Sections" open={open} onClose={() => setOpen(false)}>
              <Sections nav={nav} value={value} onPick={pick} />
            </Sheet>
          </>
        )}
        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
