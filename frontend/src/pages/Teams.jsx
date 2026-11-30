/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useLeague } from '../context/LeagueContext';
import { Button, Crest, EmptyState, ErrorState, PillTabs, ResultCard, SectionHead, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import PlayerProfile from '../components/PlayerProfile';
import { cn } from '../utils/cn';

const LINES = [
  ['Goalkeepers', ['GK', 'GOALKEEPER', 'GOALKEEPERS']],
  ['Defenders', ['CB', 'LB', 'RB', 'LWB', 'RWB', 'DEF', 'DEFENDER', 'DEFENDERS']],
  ['Midfielders', ['CDM', 'CM', 'CAM', 'LM', 'RM', 'MID', 'MIDFIELDER', 'MIDFIELDERS']],
  ['Forwards', ['LW', 'RW', 'CF', 'ST', 'FWD', 'FORWARD', 'FORWARDS', 'ATTACKER', 'ATTACKERS']],
];

// The squad in playing order: the four lines, any other position under its own name, then those without one.
export function squadGroups(players) {
  const groups = new Map(LINES.map(([label]) => [label, []]));
  const unassigned = [];
  for (const player of players) {
    const position = (player.position || '').trim().toUpperCase();
    if (!position || position === 'UNASSIGNED') { unassigned.push(player); continue; }
    const label = LINES.find(([, codes]) => codes.includes(position))?.[0] ?? player.position.trim();
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(player);
  }
  const ranked = [...groups].map(([label, list]) => {
    const codes = LINES.find(([line]) => line === label)?.[1] ?? [];
    return [label, [...list].sort((a, b) => codes.indexOf((a.position || '').toUpperCase()) - codes.indexOf((b.position || '').toUpperCase()))];
  });
  ranked.push(['Unassigned', unassigned.sort((a, b) => (a.name || '').localeCompare(b.name || ''))]);
  return ranked.filter(([, list]) => list.length);
}

// The squad list. The first player's card is open to begin with; one card is open at a time, in place.
function Squad({ players }) {
  const groups = squadGroups(players);
  const [open, setOpen] = useState(undefined);
  const shown = open === undefined ? groups[0]?.[1][0]?.id : open;
  if (!players.length) return <EmptyState body="No players registered yet." />;
  return (
    <div className="grid gap-5">
      {groups.map(([label, list]) => (
        <section key={label} aria-label={label}>
          <h2 className="display m-0 mb-2 text-card-title">{label}</h2>
          <ul className="m-0 grid list-none gap-1 p-0">
            {list.map((player) => {
              const on = player.id === shown;
              return (
                <li key={player.id} className="grid gap-2">
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : player.id)}
                    className={cn('row-hover flex min-h-[56px] w-full items-center gap-3 border-b border-row-line px-2 text-left', on && 'bg-surface-row-hover')}>
                    <span className="display w-8 text-center text-label text-fg-secondary">{player.jersey_number ?? '–'}</span>
                    {player.image_url ? <img src={player.image_url} alt="" className="size-11 rounded-card object-cover" /> : <Crest name={player.name} size={44} />}
                    <b className="min-w-0 flex-1 truncate text-name">{player.name}</b>
                    <span className="text-label font-bold uppercase text-fg-secondary">{player.position}</span>
                    <ChevronDown aria-hidden="true" className={cn('size-5 text-fg-secondary', on && 'rotate-180')} />
                  </button>
                  {on && <PlayerProfile playerId={player.id} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TeamMatches({ team }) {
  const { data, loading, failure, refetch } = useApi(`/teams/${team.id}/matches`);
  if (loading) return <Skeleton shape="card" label="Loading matches" />;
  if (failure) return <ErrorState thing="the matches" onRetry={refetch} />;
  const matches = data?.data || [];
  if (!matches.length) return <EmptyState body="No matches found." />;
  return (
    <div className="grid gap-3">
      {matches.map((match) => (
        <div key={match.id} className="grid gap-1">
          <span className="text-label font-bold uppercase text-fg-secondary">{match.date ? new Date(match.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Date to be set'}</span>
          <ResultCard href={`/matches/${match.id}`} match={{
            id: match.id, date: match.date, minute: match.minute, status: match.status === 'forfeited' ? 'completed' : match.status,
            homeScore: match.home_score ?? 0, awayScore: match.away_score ?? 0,
            home: { name: match.home_team }, away: { name: match.away_team },
          }} />
        </div>
      ))}
    </div>
  );
}

const TABS = [{ key: 'matches', label: 'Matches' }, { key: 'squad', label: 'Squad' }];
const readTab = () => { try { return sessionStorage.getItem('activeTeamTab') || 'matches'; } catch { return 'matches'; } };

function TeamOverview({ team, players, onBack }) {
  const [tab, setTab] = useState(readTab);
  const choose = (next) => { setTab(next); try { sessionStorage.setItem('activeTeamTab', next); } catch { /* the tab is only remembered */ } };
  return (
    <>
      <SectionHead as="h1" placement="title-block"
        title={<span className="flex items-center gap-3"><Crest name={team.name} logoUrl={team.logo_url} color={team.team_color} size={48} />{team.name}</span>}
        action={<Button onClick={onBack}><ArrowLeft aria-hidden="true" className="size-4" />All clubs</Button>} />
      <PillTabs tabs={TABS} value={tab} onChange={choose} label="Club" idPrefix="club" className="mb-5" />
      <div role="tabpanel" id={`club-panel-${tab}`} aria-labelledby={`club-tab-${tab}`}>
        {tab === 'squad' ? <Squad players={players} /> : <TeamMatches team={team} />}
      </div>
    </>
  );
}

// The season's clubs; ?team=<id> opens one, so a club can be linked to and the browser's back button works.
export function Teams() {
  const { seasonScope } = useLeague();
  const [params, setParams] = useSearchParams();
  const teamsRequest = useApi('/teams');
  const playersRequest = useApi('/players');
  const teams = useMemo(() => (teamsRequest.data?.data || []).filter((t) => t.name), [teamsRequest.data]);
  const players = playersRequest.data?.data || [];
  const selected = teams.find((t) => t.id === params.get('team'));
  const open = (id) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set('team', id); else next.delete('team');
    return next;
  });

  if (selected) return <TeamOverview key={selected.id} team={selected} players={players.filter((p) => p.team_id === selected.id)} onBack={() => open(null)} />;

  let body;
  if (teamsRequest.loading) body = <Skeleton shape="card" label="Loading clubs" />;
  else if (teamsRequest.failure) body = <ErrorState thing="the clubs" onRetry={teamsRequest.refetch} />;
  else if (!teams.length) body = <EmptyState body="No teams found." />;
  else {
    body = (
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 laptop:grid-cols-4">
        {teams.map((team) => {
          const count = players.filter((p) => p.team_id === team.id).length;
          return (
            <li key={team.id}>
              <button type="button" onClick={() => open(team.id)} className="group row-hover grid h-full w-full justify-items-center gap-3 rounded-card bg-surface-card p-5 text-center">
                <span className="block transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.08]"><Crest name={team.name} logoUrl={team.logo_url} color={team.team_color} size={72} /></span>
                <b className="display text-balance text-base">{team.name}</b>
                {count > 0 && <span className="text-label font-bold uppercase text-fg-secondary">{count} players</span>}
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
