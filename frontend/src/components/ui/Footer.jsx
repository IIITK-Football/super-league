/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';

// teams: [{ id, name, logoUrl, color, href }]; links: the enabled sections from sectionLinks(); homeHref leads back to
// the division's home (left out on the home page itself). On phones the links stand in two left-aligned columns of
// full-height targets; from tablet width they sit in one centred row.
export function Footer({ teams = [], divisionName, links = [], homeHref, className }) {
  const all = homeHref ? [{ key: 'home', href: homeHref, label: 'Home' }, ...links] : links;
  return (
    <footer className={cn('font-body grid justify-items-center gap-5 bg-surface-footer px-gutter pb-[calc(56px+env(safe-area-inset-bottom))] pt-10 text-center', className)}>
      <ul className="m-0 flex max-w-[420px] list-none flex-wrap justify-center gap-1 p-0 laptop:max-w-none">
        {teams.map((team) => (
          <li key={team.id}>
            <Link to={team.href || '#'} aria-label={team.name} className="group grid size-[52px] place-items-center rounded-card hover:bg-surface-row-hover">
              <span className="block transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.08]"><Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={36} /></span>
            </Link>
          </li>
        ))}
      </ul>
      {divisionName && <p className="display-italic m-0 max-w-full text-balance text-h1 text-fg [overflow-wrap:anywhere]">{divisionName}</p>}
      <nav aria-label="Sections" className="grid w-full max-w-[420px] grid-cols-2 gap-x-4 text-left sm:flex sm:max-w-none sm:flex-wrap sm:justify-center">
        {all.map((link) => <Link key={link.key} to={link.href} className="inline-flex min-h-target min-w-target items-center text-cell text-fg-secondary no-underline hover:text-fg sm:justify-center">{link.label}</Link>)}
      </nav>
      <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-4">
        {[['/privacy', 'Privacy'], ['/terms', 'Terms']].map(([href, label]) => <Link key={href} to={href} className="inline-flex min-h-target min-w-target items-center justify-center text-note text-fg-secondary no-underline hover:text-fg">{label}</Link>)}
      </nav>
    </footer>
  );
}
