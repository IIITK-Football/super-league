/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { Home, LogOut } from 'lucide-react';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { cn } from '../../utils/cn';

const cell = 'grid min-h-[52px] min-w-[52px] shrink-0 place-items-center border-l-2 border-fg-on-chrome bg-surface-chrome px-3 text-fg-on-chrome no-underline hover:bg-surface-chrome-hover';

// The dictator, scorer, captain and editor workspaces share one frame: the site's light bar with the workspace's name,
// the way home and sign out; the sections as pills; the work in one column. `nav`: [{ id, label }].
export function WorkspaceShell({ title, nav, value, onChange, onSignOut, homeLink = true, children }) {
  useImmersiveMeta();
  return (
    <div className="sl-root min-h-screen bg-surface-page">
      <header className="sticky top-0 z-(--z-chrome) flex border-2 border-fg-on-chrome bg-surface-chrome [&_:focus-visible]:-outline-offset-4 [&_:focus-visible]:outline-fg-on-chrome">
        <p className="display m-0 flex min-h-[52px] min-w-0 flex-1 items-center truncate bg-surface-chrome px-3 text-base text-fg-on-chrome">{title}</p>
        {homeLink && <Link to="/" aria-label="Home" className={cell}><Home aria-hidden="true" className="size-6" /></Link>}
        {onSignOut && (
          <button type="button" onClick={onSignOut} aria-label="Sign out" className={cell}><LogOut aria-hidden="true" className="size-6" /></button>
        )}
      </header>
      <div className="mx-auto grid w-full max-w-content grid-cols-[minmax(0,1fr)] gap-4 px-gutter py-5 sm:px-gutter-md laptop:px-gutter-lg">
        {nav?.length > 0 && (
          <nav aria-label="Sections" className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
            {nav.map((item) => {
              const on = item.id === value;
              return (
                <button key={item.id} type="button" aria-current={on ? 'page' : undefined} onClick={() => onChange(item.id)}
                  className={cn('display min-h-target shrink-0 rounded-pill border px-4 text-pill transition-colors duration-100',
                    on ? 'border-accent bg-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}
        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
