import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { scopeQuery, useLeague } from '../../context/LeagueContext';
import { fetchApi, useApi } from '../../hooks/useApi';
import { Crest, ErrorState, Leaderboard, Skeleton } from '../../components/ui';
import { PageHead } from '../../components/site/PageHead';
import { teamIndex } from '../home/divisionData';
import { History } from './History';
import { DEFAULT_SETTINGS } from './settings';
import { Persona } from './Persona';
import { Predictor } from './Predictor';

// This season's predictions of the signed-in user.
function useHistory(seasonScope) {
  const [state, setState] = useState({ loading: true, rows: [], failed: false });
  const query = seasonScope.ready ? scopeQuery(seasonScope) : null;
  const reload = useCallback(() => {
    if (!query) return;
    fetchApi(`/predictions/history?${query}`)
      .then((r) => setState({ loading: false, rows: r.data || [], failed: false }))
      .catch(() => setState({ loading: false, rows: [], failed: true }));
  }, [query]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

// The division's prediction game: who you are, what to predict, how you did, and the standings. Predictions are made
// in the current season; the season picker opens earlier seasons as archives (owner, 2026-11-30).
export function Fantasy() {
  const { seasonScope } = useLeague();
  const { user } = useAuth();
  return <SeasonFantasy key={`${user?.id}:${seasonScope.division}:${seasonScope.season?.id}`} seasonScope={seasonScope} user={user} />;
}

function SeasonFantasy({ seasonScope, user }) {
  const board = useApi('/predictions/leaderboard');
  // Earlier seasons, and a season where fantasy was switched off, open read-only: the standings and your own picks.
  const off = board.data?.data?.fantasy?.enabled === false;
  const archive = seasonScope.season?.is_current === false || off;
  const settings = { ...DEFAULT_SETTINGS, ...(board.data?.data?.fantasy?.settings ?? {}) };
  const schedule = useApi(archive ? null : '/schedule?limit=100');
  const players = useApi(archive ? null : '/players');
  const teams = useApi('/teams');
  const history = useHistory(seasonScope);

  const clubs = teamIndex(teams.data?.data, []);
  const overall = board.data?.data?.overall ?? [];
  const at = overall.findIndex((entry) => entry.user_id === user?.id);
  const label = seasonScope.sections?.find((s) => s.key === 'fantasy')?.label ?? 'Fantasy';
  const rows = overall.slice(0, 20).map((entry) => {
    const club = clubs.byName.get(entry.flair);
    return {
      key: entry.user_id, mine: entry.user_id === user?.id, title: entry.user_id === user?.id ? `${entry.username} (you)` : entry.username,
      sub: entry.flair, stat: entry.total_points,
      crest: entry.flair ? <Crest name={entry.flair} logoUrl={club?.logoUrl} color={club?.color} size={35} /> : null,
    };
  });

  return (
    <>
      <PageHead season title={label} />
      {off && <p role="status" className="m-0 mb-4 rounded-card bg-surface-card p-4 text-base text-fg-muted">Predictions are switched off for this season. Your saved picks and the standings stay open.</p>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:grid-cols-2 laptop:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {!archive && <div className="min-w-0 laptop:col-start-1">
          <Persona division={seasonScope.divisionRecord} clubs={clubs} rank={at >= 0 ? at + 1 : null} points={at >= 0 ? overall[at].total_points : 0} onSaved={board.refetch} />
        </div>}
        <div className="order-last min-w-0 sm:order-none laptop:sticky laptop:top-[68px] laptop:col-start-2 laptop:row-span-3 laptop:row-start-1">
          {board.loading ? <Skeleton shape="row" count={5} label="Loading the leaderboard" />
            : board.failure ? <ErrorState thing="the leaderboard" onRetry={board.refetch} />
              : <Leaderboard title="Leaderboard" titleAs="h2" statLabel="points" empty="No predictions graded yet." rows={rows} />}
        </div>
        {!archive && (
          <div className="min-w-0 sm:col-span-2 laptop:col-span-1 laptop:col-start-1">
            <Predictor key={seasonScope.division} request={schedule} clubs={clubs} players={players.data?.data ?? []} onSaved={history.reload} settings={settings} />
          </div>
        )}
        <div className="min-w-0 sm:col-span-2 laptop:col-span-1 laptop:col-start-1">
          <History history={history} archive={archive} />
        </div>
      </div>
    </>
  );
}
