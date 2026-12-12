/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Under the line-ups, the bench row (owner, 2026-12-12): each side's players who came on, in the order they did, as
// their full-size FUT cards with the ↑ minute badge, and under each card the player they came on for, linked. The
// player who went off carries the ↓ minute badge on their card on the pitch.
import { playerPath } from '../../lib/routes';
import { CardChip } from '../ui/CardChip';
import { PlayerLink } from '../ui/EntityLink';
import { minuteText } from './matchStory';

export function Substitutions({ events, home, away, scope, cards }) {
  const subs = events.filter((e) => e.kind === 'sub' && e.assist_player_id);
  if (!subs.length) return null;
  return (
    <section aria-label="Substitutions" className="grid gap-4 rounded-card bg-surface-card p-4 sm:p-5">
      <h2 className="m-0 text-label font-bold uppercase text-fg-secondary">Came on</h2>
      <div className="grid gap-5 sm:grid-cols-2">
        {[home, away].map((team) => {
          const mine = subs.filter((e) => e.team_id === team.id);
          if (!mine.length) return null;
          return (
            <div key={team.id} className="grid content-start gap-3">
              <p className="m-0 text-note font-bold uppercase text-fg">{team.name}</p>
              <ol className="m-0 flex list-none flex-wrap gap-x-4 gap-y-4 p-0">
                {mine.map((e) => {
                  const card = cards?.[e.assist_player_id];
                  return (
                    <li key={e.id} className="grid w-[5.5rem] justify-items-center gap-1.5 text-center sm:w-24">
                      <CardChip badges={[{ kind: 'on', minute: minuteText(e) }]} href={playerPath(scope?.division, scope?.season, team.id, e.assist_player_id)}
                        player={{ name: e.assistName, overall_rating: card?.overall_rating, position: card?.position, jersey_number: card?.jersey_number, image_url: card?.image_url, attributes: card?.attributes }} />
                      <span className="min-w-0 text-note leading-snug text-fg-secondary [overflow-wrap:anywhere]">
                        <span className="sr-only">{e.assistName} came on {minuteText(e)} </span>for <PlayerLink scope={scope} team={team.id} player={e.player_id}>{e.playerName}</PlayerLink>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
    </section>
  );
}
