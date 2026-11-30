/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState } from 'react';
import { useLeague } from '../context/LeagueContext';
import { API_BASE_URL } from '../lib/api';
import { canonicalAttributes, catalogStyle, statValue, CARD_STATS } from '../lib/playerCard';
import { ErrorState, Skeleton } from './ui';
import FutCard from './players/FutCard';

// One player, shown in place under their name: the FUT card, the attributes, the play style and the season history.
export default function PlayerProfile({ playerId }) {
  // The card shows the season being browsed; the history lists every season.
  const { seasonScope } = useLeague();
  const seasonId = seasonScope?.season?.id || '';
  const [state, setState] = useState({ key: null, player: null });
  const key = `${playerId}/${seasonId}`;

  const load = useCallback(async () => {
    const player = await fetch(`${API_BASE_URL}/players/${playerId}${seasonId ? `?season_id=${seasonId}` : ''}`)
      .then((response) => response.json())
      .then((result) => (result.success ? result.data : null))
      .catch(() => null);
    setState({ key: `${playerId}/${seasonId}`, player });
  }, [playerId, seasonId]);
  useEffect(() => { load(); }, [load]);

  if (state.key !== key) return <Skeleton shape="card" label="Loading the player" />;
  const { player } = state;
  if (!player) return <ErrorState thing="the player" onRetry={load} />;

  // The canonical card fields (stats, preferred foot, the one play style); empty stays empty.
  const attributes = canonicalAttributes(player.attributes);
  const style = catalogStyle(attributes.playStyle);

  return (
    <div className="grid gap-5 rounded-card bg-surface-card p-4 sm:grid-cols-[auto_minmax(0,1fr)]">
      <div className="justify-self-center"><FutCard player={player} position={player.position || 'RES'} size={220} /></div>
      <div className="grid content-start gap-4">
        <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2">
          {[['Position', player.position || '—'], ['Preferred foot', attributes.bio?.preferredFoot || '—'], ['Number', player.jersey_number ?? '—']].map(([term, value]) => (
            <div key={term}><dt className="text-label font-bold uppercase text-fg-secondary">{term}</dt><dd className="display m-0 text-xl">{value}</dd></div>
          ))}
        </dl>
        <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3">
          {CARD_STATS.map(({ key: stat }) => {
            const total = statValue(attributes, stat);
            return (
              <div key={stat}>
                <div className="flex justify-between text-label font-bold uppercase text-fg-secondary"><dt>{stat}</dt><dd className="m-0 tabular-nums text-fg">{total ?? '—'}</dd></div>
                <span aria-hidden="true" className="mt-1 block h-[3px] bg-rule"><span className="block h-full bg-accent" style={{ width: `${total ?? 0}%` }} /></span>
              </div>
            );
          })}
        </dl>
        {style && (
          <div className="flex items-center gap-3 border-t border-rule pt-3">
            <img src={style.imageUrl} alt="" className="size-11 object-contain" />
            <div><b className="display block text-name">{style.name}</b>{style.description && <p className="m-0 text-cell text-fg-muted">{style.description}</p>}</div>
          </div>
        )}
      </div>
      <SeasonHistory player={player} />
    </div>
  );
}

// One line per season (team, number, position, goals, assists) and a career line that adds them up. Goals and
// assists always belong to a season; the career line is computed, never stored.
export function SeasonHistory({ player }) {
  const seasons = player?.seasons || [];
  const cell = 'py-2 pr-4';
  return (
    <section aria-label="Season history" className="col-span-full min-w-0 border-t border-rule pt-4">
      <h3 className="display m-0 mb-2 text-card-title">Season history</h3>
      {seasons.length === 0 ? (
        <p className="m-0 text-cell text-fg-muted">No seasons played yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-cell">
            <thead>
              <tr className="text-left text-label uppercase text-fg-secondary">
                <th className={cell}>Season</th><th className={cell}>Team</th><th className={cell}>No.</th><th className={cell}>Pos.</th>
                <th className={`${cell} text-right`}>Goals</th><th className="py-2 text-right">Assists</th>
              </tr>
            </thead>
            <tbody>
              {seasons.map((line) => (
                <tr key={line.season.id} className="border-t border-row-line">
                  <td className={`${cell} font-bold`}>{line.division?.name ? `${line.division.name} ` : ''}{line.season.name}</td>
                  <td className={`${cell} text-fg-muted`}>{line.team?.name || '—'}</td>
                  <td className={`${cell} tabular-nums`}>{line.jersey_number ?? '—'}</td>
                  <td className={cell}>{line.position || '—'}</td>
                  <td className={`${cell} text-right tabular-nums`}>{line.goals}</td>
                  <td className="py-2 text-right tabular-nums">{line.assists}</td>
                </tr>
              ))}
            </tbody>
            {player.career && (
              <tfoot>
                <tr className="border-t border-rule font-bold text-accent">
                  <td className={cell} colSpan={4}>Career ({player.career.seasons} {player.career.seasons === 1 ? 'season' : 'seasons'})</td>
                  <td className={`${cell} text-right tabular-nums`}>{player.career.goals}</td>
                  <td className="py-2 text-right tabular-nums">{player.career.assists}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
