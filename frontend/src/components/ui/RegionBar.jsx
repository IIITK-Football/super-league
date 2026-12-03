/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { Menu, User, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import FutCard from '../players/FutCard';
import { orderDivisions, twoLines } from './sectionLinks';

const cell = 'grid h-[52px] w-[44px] shrink-0 sm:w-[52px] place-items-center border-l-2 border-fg-on-chrome bg-surface-chrome text-fg-on-chrome hover:bg-surface-chrome-hover aria-expanded:bg-surface-chrome-hover';

// The only header: the divisions, then the account and menu cells. `account` is null when signed out, or
// { player } for a signed-in viewer; the cell always goes straight to its page. `open` is 'menu' or null.
export function RegionBar({ divisions, currentSlug, account, open, onOpen, divisionHref = (slug) => `/${slug}`, className }) {
  const toggle = (sheet) => onOpen(open === sheet ? null : sheet);
  return (
    <header className={cn('font-body sticky top-0 z-(--z-chrome) flex border-2 border-fg-on-chrome bg-surface-chrome pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] [&_:focus-visible]:outline-fg-on-chrome [&_:focus-visible]:-outline-offset-4', className)}>
      {/* Never scrolls sideways: the other divisions start narrow and cut their code short, and wrap if there are more. */}
      <nav aria-label="Divisions" className="flex min-w-0 flex-1 flex-wrap">
        {orderDivisions(divisions).map((division) => {
          const on = division.slug === currentSlug;
          return (
            <Link key={division.slug} to={divisionHref(division.slug, division)} aria-current={on ? 'page' : undefined} aria-label={on ? undefined : division.name}
              style={on && division.primary_color ? { '--color-division': division.primary_color, '--color-on-division': 'var(--color-fg)' } : undefined}
              className={cn('display flex h-[52px] items-center justify-center gap-2 whitespace-nowrap border-r-2 border-fg-on-chrome px-2 text-pill no-underline sm:px-3 sm:text-base',
                on ? 'shrink-0' : 'min-w-0 max-w-max grow basis-11',
                on ? 'bg-division text-on-division' : 'text-fg-on-chrome hover:bg-surface-chrome-hover')}>
              {on && division.logo_url && <img src={division.logo_url} alt="" className="size-[26px] object-contain" />}
              {/* The selected division shows its full name: on phones over two lines, so the bar needs no scrolling. */}
              {on ? (
                <span>{twoLines(division.name).map((line, i) => <Fragment key={line}>{i > 0 && ' '}<span className="block leading-tight sm:inline">{line}</span></Fragment>)}</span>
              ) : <span className="min-w-0 truncate">{division.short_name || division.slug}</span>}
            </Link>
          );
        })}
      </nav>
      {/* Signed out there is one thing to do, so the cell goes straight there. */}
      {!account ? (
        <Link to="/login" className={cell} aria-label="Sign in"><User aria-hidden="true" className="size-6" /></Link>
      ) : account.player ? (
        <Link to="/profile#player-card" className={cell} aria-label="Your player card"><span aria-hidden="true"><FutCard player={account.player} size={28} /></span></Link>
      ) : (
        <Link to="/profile" className={cell} aria-label="Account"><User aria-hidden="true" className="size-6" /></Link>
      )}
      <button type="button" className={cell} aria-expanded={open === 'menu'} aria-controls="sl-sheet-menu"
        aria-label={open === 'menu' ? 'Close menu' : 'Menu'} onClick={() => toggle('menu')}>
        {open === 'menu' ? <X aria-hidden="true" className="size-6" /> : <Menu aria-hidden="true" className="size-[26px]" strokeWidth={2.4} />}
      </button>
    </header>
  );
}
