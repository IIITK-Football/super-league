/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';

// teams: [{ id, name, logoUrl, color, href }]; links: the enabled sections from sectionLinks().
export function Footer({ teams = [], divisionName, links = [], className }) {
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
      <nav aria-label="Sections" className="flex flex-wrap justify-center gap-x-4">
        {links.map((link) => <Link key={link.key} to={link.href} className="inline-flex min-h-target min-w-target items-center justify-center text-cell text-fg-secondary no-underline hover:text-fg">{link.label}</Link>)}
      </nav>
    </footer>
  );
}
