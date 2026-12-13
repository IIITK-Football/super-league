/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The season's player and team boards, shown by the home page's Stats centre and by the Statistics page.
import { useCallback, useEffect, useState } from 'react';
import { playerPath, teamPath } from '../../../lib/routes';
import { supabase } from '../../../lib/supabase';
import { Crest, ErrorState, Leaderboard, Spotlight } from '../../../components/ui';
import { fairPlay } from '../divisionData';

function useCards(seasonId) {
  const [state, setState] = useState({ loading: true, rows: [], error: null, attempt: 0 });
  useEffect(() => {
    if (!seasonId) return undefined;
    let cancelled = false;
    supabase.from('match_events').select('kind, team_id, matches!inner(season_id)')
      .eq('matches.season_id', seasonId).is('voided_at', null).in('kind', ['yellow', 'red'])
      .then(({ data, error }) => { if (!cancelled) setState((s) => ({ ...s, loading: false, rows: data || [], error })); });
    return () => { cancelled = true; };
  }, [seasonId, state.attempt]);
  return { ...state, refetch: () => setState((s) => ({ ...s, loading: true, attempt: s.attempt + 1 })) };
}

// Goals and assists, each a list of players who open into their card. `limit` rows per board; `more` links onwards.
export function PlayerBoards({ leaders, seasonId, clubs, scope, limit = 5, more, titleAs }) {
  const load = useCallback((id) => fetch(`/api/players/${id}?season_id=${seasonId}`)
    .then((r) => (r.ok ? r.json() : null)).then((r) => r?.data ?? null).catch(() => null), [seasonId]);
  const rows = (list, key) => (list ?? []).filter((p) => p[key] > 0).slice(0, limit).map((p) => {
    const club = p.teamId ? clubs.byId.get(p.teamId) : clubs.byName.get(p.club);
    return {
      key: p.id, title: p.name, sub: p.club, stat: p[key],
      // The leaders' cards arrive with the board; anyone below them is read when opened.
      ...(p.card ? { player: p.card } : {}),
      club: { name: p.club, logoUrl: club?.logoUrl, color: club?.color },
      // The player, open on their club's squad.
      href: playerPath(scope?.division, scope?.season, p.teamId, p.id),
      crest: <Crest name={p.club} logoUrl={club?.logoUrl} color={club?.color} size={35} />,
    };
  });
  return (
    <div className="grid items-start gap-4 laptop:grid-cols-2">
      <Spotlight key={`goals-${seasonId}`} title="Goals" titleAs={titleAs} more={more} statLabel="goals" loadPlayer={load} rows={rows(leaders?.topScorers, 'goalsScored')} empty="No goals recorded yet." />
      <Spotlight key={`assists-${seasonId}`} title="Assists" titleAs={titleAs} more={more} statLabel="assists" loadPlayer={load} rows={rows(leaders?.topAssists, 'assists')} empty="No assists recorded yet." />
    </div>
  );
}

// Goals scored, fewest conceded and fair play, from the table and the season's cards.
export function TeamBoards({ table = [], seasonId, clubs, scope, more, titleAs }) {
  const cards = useCards(seasonId);
  const played = table.filter((r) => r.stats.matchesPlayed > 0);
  // While a division switches, the table can arrive before its clubs; the table's own name stands in.
  const clubOf = (teamId) => clubs.byId.get(teamId) ?? { id: teamId, name: table.find((r) => r.teamId === teamId)?.teamName ?? '' };
  const row = (teamId, stat, sub) => {
    const team = clubOf(teamId);
    return { key: team.id, title: team.name, sub, stat, href: teamPath(scope?.division, scope?.season, team.id), crest: <Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={35} /> };
  };
  const by = (read, ascending) => [...played].sort((a, b) => (ascending ? read(a) - read(b) : read(b) - read(a))).slice(0, 5);
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2 laptop:grid-cols-3">
      <Leaderboard title="Goals scored" titleAs={titleAs} more={more} statLabel="goals" empty="No goals recorded yet."
        rows={by((r) => r.stats.goalsFor).map((r) => row(r.teamId, r.stats.goalsFor, `${r.stats.matchesPlayed} played`))} />
      <Leaderboard title="Fewest conceded" titleAs={titleAs} more={more} statLabel="conceded" empty="No completed matches yet."
        rows={by((r) => r.stats.goalsAgainst, true).map((r) => row(r.teamId, r.stats.goalsAgainst, `${r.stats.matchesPlayed} played`))} />
      {cards.error ? <ErrorState thing="the cards" onRetry={cards.refetch} /> : (
        <Leaderboard title="Fair play" titleAs={titleAs} more={more} statLabel="penalty points" empty="No completed matches yet." className="sm:col-span-2 laptop:col-span-1"
          rows={fairPlay(played.map((r) => r.teamId), cards.rows).slice(0, 5).map((f) => row(f.teamId, f.points, `${f.yellow} yellow · ${f.red} red`))} />
      )}
    </div>
  );
}
