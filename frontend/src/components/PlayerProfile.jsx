/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState } from 'react';
import { useLeague } from '../context/LeagueContext';
import { API_BASE_URL } from '../lib/api';
import { canonicalAttributes, catalogStyle } from '../lib/playerCard';
import { ErrorState, Skeleton } from './ui';

const Figure = ({ label, value, gold = false }) => (
  <div className="grid content-end gap-1">
    <dd className={`display-italic m-0 text-stat leading-none ${gold ? 'text-accent' : 'text-fg'}`}>{value}</dd>
    <dt className="order-last text-label font-bold uppercase text-fg-secondary">{label}</dt>
  </div>
);

// What a player's card does not already say: their season in numbers, how they play, and every season before. It is
// the other half of the open card in the squad, with no box of its own.
// `summary` is what the squad already knows: it is shown at once, so the card opens without a jump, and the rest
// (play style, foot, history) joins it.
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
  if (loading && !summary) return <div className="self-center p-5"><Skeleton shape="card" count={2} label="Loading the player" /></div>;
  if (!loading && !state.player) return <ErrorState thing="the player" onRetry={load} className="self-center bg-transparent" />;
  const player = loading ? summary : state.player;

  const attributes = canonicalAttributes(player.attributes);
  const style = catalogStyle(attributes.playStyle);
  const foot = attributes.bio?.preferredFoot;

  return (
    <div className="grid min-w-0 content-center gap-5 p-5 laptop:py-8 laptop:pr-8">
      <div className="min-w-0 pr-8">
        <h2 className="display-italic m-0 break-words text-h1 leading-none laptop:text-h1-lg">{player.name}</h2>
        <p className="m-0 mt-2 text-cell text-fg-muted">{[player.position, player.jersey_number != null && `#${player.jersey_number}`, foot && `${foot} foot`].filter(Boolean).join(' · ')}</p>
      </div>
      <dl className="m-0 flex gap-8">
        <Figure label="Goals" value={player.goals ?? 0} gold />
        <Figure label="Assists" value={player.assists ?? 0} gold />
        <Figure label={player.career?.seasons === 1 ? 'Season' : 'Seasons'} value={player.career?.seasons ?? '–'} />
      </dl>
      {style && (
        <p className="m-0 flex items-center gap-3">
          <img src={style.imageUrl} alt="" className="size-10 object-contain" />
          <span><b className="display block text-name">{style.name}</b>{style.description && <span className="block max-w-[60ch] text-cell text-fg-muted">{style.description}</span>}</span>
        </p>
      )}
      {/* The history keeps its room while it loads, so nothing below moves when it arrives. */}
      <div className="min-h-[134px]">
        {loading ? <Skeleton shape="row" count={2} label="Loading season history" /> : <SeasonHistory player={player} />}
      </div>
    </div>
  );
}

// One line per season (team, number, position, goals, assists) and a career line that adds them up. Goals and
// assists always belong to a season; the career line is computed, never stored.
export function SeasonHistory({ player }) {
  const seasons = player?.seasons || [];
  const cell = 'py-3 pr-4';
  const narrow = `hidden sm:table-cell ${cell}`; // the card already shows these

  return (
    <section aria-label="Season history" className="min-w-0">
      {seasons.length === 0 ? (
        <p className="m-0 py-3 text-cell text-fg-muted">No seasons played yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-cell">
            <thead>
              <tr className="border-b border-rule text-left text-label uppercase text-fg-secondary">
                <th className={cell}>Season</th><th className={cell}>Team</th><th className={narrow}>No.</th><th className={narrow}>Pos.</th>
                <th className={`${cell} text-right`}>Goals</th><th className="py-3 text-right">Assists</th>
              </tr>
            </thead>
            <tbody>
              {seasons.map((line) => (
                <tr key={line.season.id} className="border-b border-row-line">
                  <td className={`${cell} font-bold`}>{line.division?.name ? `${line.division.name} ` : ''}{line.season.name}</td>
                  <td className={`${cell} text-fg-muted`}>{line.team?.name || '—'}</td>
                  <td className={`${narrow} tabular-nums`}>{line.jersey_number ?? '—'}</td>
                  <td className={narrow}>{line.position || '—'}</td>
                  <td className={`${cell} text-right tabular-nums`}>{line.goals}</td>
                  <td className="py-3 text-right tabular-nums">{line.assists}</td>
                </tr>
              ))}
            </tbody>
            {player.career && (
              <tfoot>
                <tr className="font-bold text-accent">
                  <td className={cell} colSpan={2}>Career ({player.career.seasons} {player.career.seasons === 1 ? 'season' : 'seasons'})</td>
                  <td className={narrow} colSpan={2} />
                  <td className={`${cell} text-right tabular-nums`}>{player.career.goals}</td>
                  <td className="py-3 text-right tabular-nums">{player.career.assists}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
