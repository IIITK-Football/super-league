/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState } from 'react';
import { useLeague } from '../context/LeagueContext';
import { API_BASE_URL } from '../lib/api';
import { canonicalAttributes, catalogStyle } from '../lib/playerCard';
import { ErrorState } from './ui';

const Figure = ({ label, value }) => (
  <div className="flex items-baseline gap-2">
    <dd className="display-italic m-0 text-score leading-none text-accent sm:text-stat">{value}</dd>
    <dt className="text-label font-bold uppercase text-fg-secondary">{label}</dt>
  </div>
);

// What the card beside it does not already say: the season's goals and assists, the play style, the preferred foot,
// and earlier seasons when there are any. `summary` is what the list already knows, shown at once.
export default function PlayerProfile({ playerId, summary }) {
  // The numbers are the season being browsed; the history lists every season.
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

  const loading = state.key !== key;
  if (!loading && !state.player) return <ErrorState thing="the player" onRetry={load} className="bg-transparent p-0" />;
  const player = loading ? summary : state.player;
  if (!player) return null;

  const attributes = canonicalAttributes(player.attributes);
  const style = catalogStyle(attributes.playStyle);
  const foot = attributes.bio?.preferredFoot;

  return (
    <div className="grid min-w-0 gap-3">
      <div className="min-w-0">
        <h2 className="display-italic m-0 break-words text-xl leading-tight sm:text-h1">{player.name}</h2>
        <p className="m-0 text-label text-fg-muted sm:text-cell">{[player.position, player.jersey_number != null && `#${player.jersey_number}`, foot && `${foot} foot`].filter(Boolean).join(' · ')}</p>
      </div>
      <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1"><Figure label="Goals" value={player.goals ?? 0} /><Figure label="Assists" value={player.assists ?? 0} /></dl>
      {style && (
        <p className="m-0 flex items-center gap-2">
          <img src={style.imageUrl} alt="" className="size-8 object-contain" />
          <b className="display text-cell">{style.name}</b>
          {style.description && <span className="hidden text-cell text-fg-muted laptop:inline">{style.description}</span>}
        </p>
      )}
      {(player.seasons?.length ?? 0) > 1 && <SeasonHistory player={player} />}
    </div>
  );
}

// One line per season (team, number, position, goals, assists) and a career line that adds them up. Goals and
// assists always belong to a season; the career line is computed, never stored.
export function SeasonHistory({ player }) {
  const seasons = player?.seasons || [];
  const cell = 'py-1.5 pr-3';
  const narrow = `hidden laptop:table-cell ${cell}`;
  return (
    <section aria-label="Season history" className="min-w-0">
      {seasons.length === 0 ? (
        <p className="m-0 text-cell text-fg-muted">No seasons played yet.</p>
      ) : (
        <table className="w-full border-collapse text-label sm:text-cell">
          <thead>
            <tr className="border-b border-rule text-left text-note uppercase text-fg-secondary">
              <th className={cell}>Season</th><th className={`hidden sm:table-cell ${cell}`}>Team</th><th className={narrow}>No.</th><th className={narrow}>Pos.</th>
              <th className={`${cell} text-right`}>Goals</th><th className="py-1.5 text-right">Assists</th>
            </tr>
          </thead>
          <tbody>
            {seasons.map((line) => (
              <tr key={line.season.id} className="border-b border-row-line">
                <td className={`${cell} font-bold`}>{line.division?.name ? `${line.division.name} ` : ''}{line.season.name}</td>
                <td className={`hidden sm:table-cell ${cell} text-fg-muted`}>{line.team?.name || '—'}</td>
                <td className={`${narrow} tabular-nums`}>{line.jersey_number ?? '—'}</td>
                <td className={narrow}>{line.position || '—'}</td>
                <td className={`${cell} text-right tabular-nums`}>{line.goals}</td>
                <td className="py-1.5 text-right tabular-nums">{line.assists}</td>
              </tr>
            ))}
          </tbody>
          {player.career && (
            <tfoot>
              <tr className="font-bold text-accent">
                <td className={cell}>Career ({player.career.seasons} {player.career.seasons === 1 ? 'season' : 'seasons'})</td>
                <td className={`hidden sm:table-cell ${cell}`} /><td className={narrow} /><td className={narrow} />
                <td className={`${cell} text-right tabular-nums`}>{player.career.goals}</td>
                <td className="py-1.5 text-right tabular-nums">{player.career.assists}</td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </section>
  );
}
