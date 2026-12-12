/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The Table tab (SL-124): where the two teams stand. In a league or group stage, the table that holds them with both
// rows marked; in a knockout, the bracket. The season's own standings read, so it matches the Standings page.
import { useApi } from '../../hooks/useApi';
import { clubPath, sectionPath } from '../../lib/routes';
import { Button, ErrorState, LeagueTable, Skeleton } from '../ui';
import { StageBracket } from '../../pages/Standings';

// The season's standings, read once by the page so it knows whether the tab has anything to show.
export function useMatchStandings(division, season) {
  return useApi(division && season ? `/standings?division=${division}&season=${season}` : null);
}

// What the tab would show for these two teams: the table that holds them, else the knockout bracket, else nothing.
export function matchTableContent(competition, home, away) {
  if (!competition) return null;
  const both = [home.id, away.id];
  const holds = (table) => (table ?? []).some((row) => both.includes(row.teamId));
  const stages = competition.stages ?? [];
  const groups = stages.filter((s) => s.kind === 'groups').flatMap((s) => s.groups ?? []);
  const table = stages.find((s) => s.kind === 'league' && holds(s.table))?.table ?? groups.find((g) => holds(g.table))?.table;
  const knockout = stages.find((s) => s.kind === 'knockout' && (s.slots ?? []).length > 0);
  if (table) return { table };
  if (knockout) return { knockout };
  return null;
}

// `read`: the page's standings read.
export function MatchTable({ division, season, home, away, read }) {
  const competition = read.data?.data?.competition;
  if (read.failure && !competition) return <ErrorState thing="the table" onRetry={read.refetch} />;
  if (!competition) return <Skeleton shape="table" label="Loading the table" />;
  const both = [home.id, away.id];
  const { table, knockout } = matchTableContent(competition, home, away) ?? {};
  const href = (row) => clubPath(division, season, row.teamId);
  return (
    <div className="grid gap-3">
      {table
        ? <LeagueTable rows={table} mine={both} href={href} caption={`Table with ${home.name} and ${away.name}`} />
        : knockout
          ? <StageBracket slots={knockout.slots ?? []} teams={new Map((competition.teams ?? []).map((t) => [t.id, t]))} />
          : null}
      <Button className="justify-self-start" href={sectionPath(division, season, 'standings')}>Full standings</Button>
    </div>
  );
}
