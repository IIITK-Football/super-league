/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The starting positions on the public match page: each team's formation, or why it is not there yet. A position opens
// the player's FUT card. A signed-in captain or dictator who may edit a team sees a link to its lineup editor.
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Sheet } from '../ui';
import { ErrorState, Skeleton } from '../ui/states';
import CardShowcase from '../players/CardShowcase';
import Pitch from './Pitch';

const MESSAGES = {
  waiting: 'The lineup is shown once both teams have submitted, or at kickoff.',
  missing: 'No lineup was submitted for this match.',
};

export default function PublicLineups({ matchId, teams, active }) {
  const [view, setView] = useState(null);
  const [failed, setFailed] = useState(false);
  const [card, setCard] = useState(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetchApi(`/matches/${matchId}/lineups`, { signal: controller.signal })
      .then((answer) => { if (!controller.signal.aborted) { setView(answer.data); setFailed(false); } })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [matchId, reload, active]);

  if (failed && !view) return <ErrorState thing="the lineups" onRetry={() => { setFailed(false); setReload((n) => n + 1); }} />;
  if (!view) return <Skeleton shape="row" label="Loading the lineups" />;
  const formations = new Map(view.formations.map((f) => [f.key, f]));
  return (
    <section aria-label="Starting positions" className="grid min-w-0 gap-4">
      <h2 className="m-0 text-label font-bold uppercase tracking-[0.04em] text-fg-secondary">Starting positions</h2>
      {view.teams.map((team) => {
        const name = teams[team.side]?.name ?? (team.side === 'home' ? 'Home' : 'Away');
        const formation = formations.get(team.formation);
        return (
          <div key={team.side} className="grid min-w-0 gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-name font-bold">{name}{formation && <span className="font-normal text-fg-secondary"> · {formation.key}</span>}</h3>
              {team.can_edit && <Button href={`/team-builder/lineup/${matchId}/${team.team_entry_id}`}>Edit lineup</Button>}
            </div>
            {team.state === 'published' && formation
              ? <Pitch formation={formation} slots={team.slots} onOpen={setCard} />
              : <p className="m-0 rounded-card border border-rule p-4 text-cell text-fg-secondary">{MESSAGES[team.state] ?? MESSAGES.waiting}</p>}
          </div>
        );
      })}
      <Sheet label={card?.name ?? 'Player'} open={!!card} onClose={() => setCard(null)}>
        {card && <CardShowcase light={false} player={{ display_name: card.name, overall_rating: card.overall_rating, attributes: card.attributes, image_url: card.image_url }}
          position={card.position} jersey={card.jersey_number} />}
      </Sheet>
    </section>
  );
}
