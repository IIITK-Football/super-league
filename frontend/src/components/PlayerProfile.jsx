/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { useLeague } from '../context/LeagueContext';
import { fetchApi } from '../hooks/useApi';
import { cardStats, canonicalAttributes, catalogStyle, shortPosition, statValue } from '../lib/playerCard';
import { ErrorState, TeamLink } from './ui';

const Figure = ({ label, value }) => (
  <div className="flex items-baseline gap-2">
    <dd className="display-italic m-0 text-score leading-none text-accent sm:text-stat">{value}</dd>
    <dt className="text-label font-bold uppercase text-fg-secondary">{label}</dt>
  </div>
);

const Fact = ({ label, children }) => (
  <div className="flex min-w-0 flex-wrap justify-between gap-x-3 border-b border-row-line py-1">
    <dt className="text-note font-bold uppercase text-fg-secondary">{label}</dt>
    <dd className="m-0 min-w-0 text-label font-bold text-fg [overflow-wrap:anywhere]">{children}</dd>
  </div>
);

const Part = ({ title, className, children }) => (
  <div className={`min-w-0 ${className || ''}`}>
    <h3 className="display m-0 mb-2 text-label text-fg-secondary">{title}</h3>
    {children}
  </div>
);

// A player in full, on a wide PlayerStage. Beside the card: the name, the season's goals and assists, position, number
// and preferred foot. Under both on phones, beside the card on laptops: the six core attributes as tiles, the play style
// on one line and every season with the career line. What is not set says so. `summary` is what the list already knows,
// shown at once.
export default function PlayerProfile({ playerId, summary }) {
  // The numbers are the season being browsed; the history lists every season.
  const { seasonScope } = useLeague();
  const seasonId = seasonScope?.season?.id || '';
  const [state, setState] = useState({ key: null, player: null });
  const key = `${playerId}/${seasonId}`;

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetchApi(`/players/${playerId}${seasonId ? `?season_id=${seasonId}` : ''}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setState({ key, player: result.success ? result.data : null });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, player: null, status: error.status });
      });
    return () => controller.abort();
  }, [key, playerId, seasonId, attempt]);

  const loading = state.key !== key;
  const denied = state.status === 401 || state.status === 403;
  const failure = !loading && !state.player && (
    <ErrorState thing="the player" problem={denied ? 'Sign in with an eligible account to view player details.' : undefined}
      onRetry={denied ? undefined : () => { setState({ key: null, player: null }); setAttempt((n) => n + 1); }} className="bg-transparent p-0" />
  );
  const player = (!loading && state.player) || summary;
  if (!player) return failure || null;

  const attributes = canonicalAttributes(player.attributes);
  const style = catalogStyle(attributes.playStyle);
  const foot = attributes.bio?.preferredFoot;

  const first = player.first_name?.trim();
  const last = player.last_name?.trim();

  return (
    <>
      <div className="grid min-w-0 content-center gap-3 self-stretch laptop:content-start">
        <h2 className="display-italic m-0 leading-none [overflow-wrap:anywhere] text-[clamp(1.25rem,6.5vw,2rem)] laptop:text-h1">
          {first && last ? <><span className="block text-[0.6em] text-fg-muted">{first} </span><span className="block">{last}</span></> : player.name}
        </h2>
        <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1"><Figure label="Goals" value={player.goals ?? 0} /><Figure label="Assists" value={player.assists ?? 0} /></dl>
        <dl className="m-0 grid max-w-[420px]">
          <Fact label="Position">{player.position || 'Not set'}</Fact>
          <Fact label="Number">{player.jersey_number != null ? `#${player.jersey_number}` : 'Not set'}</Fact>
          <Fact label="Preferred foot">{foot || 'Not set'}</Fact>
        </dl>
      </div>
      <div className="col-span-full grid min-w-0 gap-4 laptop:col-span-1 laptop:col-start-2">
        <Part title="Core attributes">
          <ul aria-label="Attributes" className="m-0 grid list-none grid-cols-2 gap-2 p-0 min-[360px]:grid-cols-3">
            {cardStats(player.position).map(({ key: stat }) => {
              const total = statValue(attributes, stat);
              return (
                <li key={stat} className="flex min-w-0 flex-col rounded-card bg-surface-page/60 px-2 pb-2 pt-1.5">
                  <span className="truncate text-note font-bold uppercase text-fg-secondary">{stat}</span>
                  <b className="display-italic text-score leading-tight">{total ?? '—'}</b>
                  <span aria-hidden="true" className="mt-1 h-1 overflow-hidden rounded-pill bg-surface-hover">
                    <span className="block h-full rounded-pill bg-accent" style={{ width: `${total ?? 0}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        </Part>
        <Part title="Play style">
          {style ? (
            <p className="m-0 flex items-center gap-3">
              <img src={style.imageUrl} alt="" loading="lazy" decoding="async" className="size-10 shrink-0 object-contain" />
              <span className="min-w-0"><b className="display block text-cell">{style.name}</b>
                {style.description && <span className="block text-label text-fg-muted">{style.description}</span>}</span>
            </p>
          ) : <p className="m-0 text-cell text-fg-muted">Not set</p>}
        </Part>
        {failure}
        {player.seasons && <Part title="Season history"><SeasonHistory player={player} /></Part>}
      </div>
    </>
  );
}

// One line per season (team, number, position, goals, assists) and a career line that adds them up. Goals and
// assists always belong to a season; the career line is computed, never stored.
export function SeasonHistory({ player }) {
  const seasons = player?.seasons || [];
  const cell = 'py-1.5 pr-2 sm:pr-3';
  return (
    <section aria-label="Season history" className="min-w-0">
      {seasons.length === 0 ? (
        <p className="m-0 text-cell text-fg-muted">No seasons played yet.</p>
      ) : (
        // Every column on every screen: the team's name gives way, cut short, so nothing scrolls sideways.
        <table className="w-full border-collapse text-label sm:text-cell">
          <thead>
            <tr className="border-b border-rule text-left text-note uppercase text-fg-secondary">
              <th className={cell}>Season</th><th className={`w-full ${cell}`}>Team</th><th className={cell}>No.</th><th className={cell}>Pos.</th>
              <th className={`${cell} text-right`}><abbr title="Goals" className="no-underline">G</abbr></th>
              <th className="py-1.5 text-right"><abbr title="Assists" className="no-underline">A</abbr></th>
            </tr>
          </thead>
          <tbody>
            {seasons.map((line) => (
              <tr key={line.season.id} className="border-b border-row-line">
                <td className={`${cell} whitespace-nowrap font-bold`}>{line.division?.name ? <span className="block text-note font-bold text-fg-secondary">{line.division.name} </span> : null}{line.season.name}</td>
                <td className={`${cell} w-full max-w-0 truncate text-fg-muted`} title={line.team?.name}><TeamLink scope={{ division: line.division?.slug, season: line.season.slug }} team={line.team?.id}>{line.team?.name || '—'}</TeamLink></td>
                <td className={`${cell} tabular-nums`}>{line.jersey_number ?? '—'}</td>
                <td className={cell} title={line.position || undefined}>{shortPosition(line.position) || line.position || '—'}</td>
                <td className={`${cell} text-right tabular-nums`}>{line.goals}</td>
                <td className="py-1.5 text-right tabular-nums">{line.assists}</td>
              </tr>
            ))}
          </tbody>
          {player.career && (
            <tfoot>
              <tr className="font-bold text-accent">
                <td className={cell} colSpan={4}>Career ({player.career.seasons} {player.career.seasons === 1 ? 'season' : 'seasons'})</td>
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
