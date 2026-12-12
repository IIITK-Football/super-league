/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Every named player, club and match links to its page (owner, 2026-12-12). These are the one way to write such a
// name: with the ids to build its address it is a link; without them, or inside another link (anchors never nest), it
// is the plain text.
import { createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { matchPath, playerPath, teamPath } from '../../lib/routes';
import { cn } from '../../utils/cn';

const InsideLink = createContext(false);

// Wrap a region that is itself a link (a whole-card link, a button) so the names inside it stay text.
export function LinkScope({ children }) {
  return <InsideLink.Provider value>{children}</InsideLink.Provider>;
}

export function EntityLink({ to, children, className, label }) {
  const inside = useContext(InsideLink);
  if (!to || inside) return <span className={className}>{children}</span>;
  return (
    <InsideLink.Provider value>
      <Link to={to} aria-label={label} className={cn('text-inherit underline-offset-4 hover:underline focus-visible:underline', className)}>{children}</Link>
    </InsideLink.Provider>
  );
}

// `scope`: { division, season } of the mention.
export function PlayerLink({ scope, team, player, children, className, label }) {
  return <EntityLink to={playerPath(scope?.division, scope?.season, team, player)} className={className} label={label}>{children}</EntityLink>;
}

export function TeamLink({ scope, team, children, className, label }) {
  return <EntityLink to={teamPath(scope?.division, scope?.season, team)} className={className} label={label}>{children}</EntityLink>;
}

export function MatchLink({ match, children, className, label }) {
  return <EntityLink to={matchPath(match)} className={className} label={label}>{children}</EntityLink>;
}
