import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { useLeague } from '../context/LeagueContext';
import { Crest, EmptyState, ErrorState, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import { clubPath, sectionPath } from '../lib/routes';
import { ClubPage } from './club/ClubPage';

// The season's clubs; /teams/<club> opens one (and /teams/<club>/<player> a player in its squad), so both can be linked to
// and the browser's back button works.
export function Teams() {
  const { seasonScope } = useLeague();
  const { team: teamId, player: playerId } = useParams();
  const navigate = useNavigate();
  const teamsRequest = useApi('/teams');
  const playersRequest = useApi('/players');
  const standings = useApi('/standings');
  const teams = useMemo(() => (teamsRequest.data?.data || []).filter((t) => t.name), [teamsRequest.data]);
  const players = playersRequest.data?.data || [];
  const selected = teams.find((t) => t.id === teamId);
  const open = (id) => navigate(id ? clubPath(seasonScope.division, seasonScope.season?.slug, id) : sectionPath(seasonScope.division, seasonScope.season?.slug, 'teams'));

  if (selected) {
    return <ClubPage key={selected.id} team={selected} players={players.filter((p) => p.team_id === selected.id)} standings={standings.data?.data?.standings} playerId={playerId} onBack={() => open(null)} />;
  }

  let body;
  if (teamsRequest.loading) body = <Skeleton shape="clubs" label="Loading clubs" />;
  else if (teamsRequest.failure) body = <ErrorState thing="the clubs" onRetry={teamsRequest.refetch} />;
  else if (!teams.length) body = <EmptyState body="No teams found." />;
  else {
    body = (
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 laptop:grid-cols-4">
        {teams.map((team) => {
          const count = players.filter((p) => p.team_id === team.id).length;
          return (
            <li key={team.id}>
              <button type="button" onClick={() => open(team.id)} className="group row-hover grid h-full w-full content-start overflow-hidden rounded-card bg-surface-card text-left">
                <span className="stage grid h-[160px] w-full place-items-center laptop:h-[220px]">
                  <span className="block transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.08]"><Crest name={team.name} logoUrl={team.logo_url} color={team.team_color} size={96} /></span>
                </span>
                <span className="grid gap-1 p-3">
                  <b className="display text-balance text-name">{team.name}</b>
                  {count > 0 && <span className="text-label text-fg-secondary">{count} players</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <>
      <PageHead season title={seasonScope.sections?.find((s) => s.key === 'teams')?.label ?? 'Clubs'} />
      {body}
    </>
  );
}
