/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { useLiveApi } from '../hooks/useApi';
import { Crest, DayStepper, EmptyState, ErrorState, LeagueTable, PillTabs, Skeleton, StaleNote } from '../components/ui';
import { staleClass } from '../components/ui/useStaleWhileLoading';
import { cn } from '../utils/cn';
import { PageHead } from '../components/site/PageHead';
import { Champion } from '../components/celebrate/Champion';
import { scopeQuery } from '../context/LeagueContext';
import { clubPath } from '../lib/routes';

const score = (value) => (value === '' || value === undefined || value === null ? '' : value);
// A shown score may carry penalties ("1 (4)"); the side with the greater score, then penalties, won.
const ranked = (value) => String(value).match(/^(\d+)(?: \((\d+)\))?$/)?.slice(1).map((n) => Number(n ?? 0));
export function winnerOf(note1, note2) {
    const a = ranked(note1);
    const b = ranked(note2);
    if (!a || !b) return null;
    const by = a[0] - b[0] || a[1] - b[1];
    return by > 0 ? 0 : by < 0 ? 1 : null;
}

// One tie: both sides with their crests and score, the winner in cyan. It opens its match once there is one; until
// then it is not a control, and a side with no team yet says where it comes from ("Winner of SF1") in quiet grey.
function MatchCard({ title, sides, notes, pending, complete, winnerTo, onClick }) {
    const won = complete ? winnerOf(notes[0], notes[1]) : null;
    const Box = pending ? 'div' : 'button';
    return (
        <Box {...(pending ? {} : { type: 'button', onClick })} className={`${pending ? '' : 'row-hover '}grid w-full rounded-card bg-surface-card px-3 pb-1 pt-3 text-left`}>
            <h3 className="m-0 pb-1 text-label font-bold uppercase text-fg-secondary">{title}</h3>
            {sides.map((team, side) => (
                <span key={side} className="grid min-h-[44px] grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2 border-t border-row-line">
                    {team.known ? <Crest name={team.name} logoUrl={team.logo} size={28} /> : <span aria-hidden="true" className="size-7 rounded-full border border-dashed border-rule" />}
                    <span className={`truncate text-name ${!team.known ? 'text-fg-secondary' : won === null || won === side ? 'font-bold text-fg' : 'text-fg-secondary'}`}>{team.name}</span>
                    <span className={`display-italic whitespace-nowrap text-xl ${won === side ? 'text-accent' : 'text-fg-muted'}`}>{score(notes[side])}</span>
                </span>
            ))}
            {winnerTo && <span className="border-t border-row-line py-2 text-note text-fg-secondary">Winner → {winnerTo}</span>}
        </Box>
    );
}

const finished = (match) => match?.status === 'completed' || match?.status === 'forfeited';
const scoreOf = (value, penalties) => (penalties == null ? value : `${value} (${penalties})`);

// A slot's card: its teams (or where they come from) and, once the match is under way, the score with any penalties.
function cardOf(slot, teams) {
    const match = slot.match;
    const shown = finished(match) || match?.status === 'live';
    const penalties = match?.home_penalties != null && match?.away_penalties != null;
    const side = (s) => {
        const team = s.teamId ? teams.get(s.teamId) : null;
        return team ? { known: true, name: team.name, logo: team.logo_url } : { known: false, name: s.label };
    };
    return {
        title: slot.code,
        sides: [side(slot.home), side(slot.away)],
        notes: shown ? [scoreOf(match.home_score, penalties ? match.home_penalties : null), scoreOf(match.away_score, penalties ? match.away_penalties : null)] : ['', ''],
        pending: !match?.id,
        complete: finished(match),
        winnerTo: slot.winnerTo,
    };
}

// Static so the stylesheet keeps them: a column per round on a laptop.
const COLUMNS = ['laptop:grid-cols-1', 'laptop:grid-cols-1', 'laptop:grid-cols-2', 'laptop:grid-cols-3', 'laptop:grid-cols-4', 'laptop:grid-cols-5', 'laptop:grid-cols-6'];

// A knockout stage, read from its slots: one round at a time on a phone (the round stepper), every round side by side
// on a laptop. It opens on the live round, else the next one to play.
export function StageBracket({ slots, teams = new Map(), refreshing }) {
    const navigate = useNavigate();
    const [chosen, setChosen] = useState(null);
    const byRound = new Map();
    for (const slot of [...slots].sort((a, b) => a.roundOrder - b.roundOrder || a.position - b.position)) {
        if (!byRound.has(slot.roundOrder)) byRound.set(slot.roundOrder, []);
        byRound.get(slot.roundOrder).push(slot);
    }
    const rounds = [...byRound.values()].map((list) => ({
        label: list[0].roundLabel,
        slots: list,
        live: list.some((s) => s.match?.status === 'live'),
        upcoming: list.some((s) => s.match?.status === 'scheduled'),
    }));
    if (!rounds.length) return <EmptyState body="The bracket has not been drawn yet." />;
    const live = rounds.findIndex((round) => round.live);
    const upcoming = rounds.findIndex((round) => round.upcoming);
    const lastCompleted = rounds.findLastIndex((round) => round.slots.some((s) => finished(s.match)));
    const active = Math.min(chosen ?? (live >= 0 ? live : upcoming >= 0 ? upcoming : lastCompleted + 1), rounds.length - 1);
    const openMatch = (match) => {
        sessionStorage.setItem('selectedMatch', JSON.stringify(match));
        sessionStorage.setItem('matchSource', 'standings');
        navigate(`/matches/${match.id}`);
    };
    return (
        <>
            <DayStepper unit="round" days={rounds} value={active} onChange={setChosen} className="mb-4 laptop:hidden" />
            <ol className={cn('m-0 grid list-none items-stretch gap-6 p-0', COLUMNS[Math.min(rounds.length, 6)], staleClass(refreshing))}>
                {rounds.map(({ label, slots: list }, at) => (
                    <li key={`${at}-${label}`} data-current-round={at === active || undefined}
                        className={cn('min-w-0 grid-rows-[auto_1fr] laptop:grid', at === active ? 'grid' : 'hidden')}>
                        <h2 className="display m-0 border-b border-rule pb-3 text-card-title text-fg max-laptop:sr-only">{label}</h2>
                        <div className={cn('relative flex flex-col justify-around gap-3 laptop:pt-3', at > 0 && 'laptop:before:absolute laptop:before:-left-6 laptop:before:top-1/2 laptop:before:h-px laptop:before:w-6 laptop:before:bg-accent')}>
                            {list.map((slot) => <MatchCard key={slot.id} {...cardOf(slot, teams)} onClick={() => openMatch(slot.match)} />)}
                        </div>
                    </li>
                ))}
            </ol>
        </>
    );
}

// A pools stage: every pool's table with the line below the teams that go on, then the best teams placed across the pools.
export function PoolStage({ stage, division, season, refreshing }) {
    const per = Number(stage.rules?.advance_per_group ?? 1);
    const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'}`;
    const groups = stage.groups ?? [];
    if (!groups.length) return <EmptyState body="The pools have not been drawn yet." />;
    return (
        <div className={cn('grid gap-8', staleClass(refreshing))}>
            {groups.map((group) => (
                <section key={group.id} aria-labelledby={`pool-${group.code}`} className="min-w-0">
                    <h2 id={`pool-${group.code}`} className="display m-0 pb-3 text-card-title text-fg">{group.name}</h2>
                    <LeagueTable goals sticky rows={group.table} cut={per} href={(row) => clubPath(division, season, row.teamId)} />
                </section>
            ))}
            {stage.best && (
                <section aria-labelledby="pool-best" className="min-w-0">
                    <h2 id="pool-best" className="display m-0 pb-3 text-card-title text-fg">Best {ordinal(stage.best.rank)}-placed teams</h2>
                    <p className="m-0 pb-3 text-note text-fg-secondary">
                        {stage.rules?.uneven === 'per_game' ? 'Ranked using averages per match.' : 'Results against extra bottom teams are excluded from larger pools.'}
                        {stage.best.needsLots && ' Qualification is pending a tie decision.'}
                    </p>
                    <LeagueTable goals sticky rows={stage.best.rows} pointsPerGame={stage.rules?.uneven === 'per_game'}
                        cut={stage.best.needsLots ? null : stage.best.count} href={(row) => clubPath(division, season, row.teamId)} />
                </section>
            )}
        </div>
    );
}

// The stage a visitor sees first: the one being played (the first that is not complete), else the last.
export const openingStage = (stages) => {
    const knockout = stages.findIndex((stage) => stage.kind === "knockout" && stage.slots?.some(({ match }) =>
        match?.status === "live" || match?.status === "awaiting_result" || finished(match)));
    if (knockout >= 0) return knockout;
    const open = stages.findIndex((stage) => !stage.complete);
    return open >= 0 ? open : stages.length - 1;
};
const stageKey = (stage, at) => stage.id ?? `stage-${at}`;
const titleOf = (stages) => (stages.length > 1 ? 'Standings' : stages[0]?.kind === 'knockout' ? 'Road to Final' : 'League Standings');

export function Standings({ bracketOnly = false }) {
    const { division: divisionParam } = useParams();
    const { setDivision, seasonScope, division: siteDivision } = useLeague();
    const division = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(divisionParam || '') ? divisionParam : siteDivision;
    const [picked, setPicked] = useState(null);

    useEffect(() => {
        setDivision(division);
    }, [division, setDivision]);
    useEffect(() => { setPicked(null); }, [seasonScope.season?.id]);

    // The selected season of this division (its current season unless another was chosen).
    const endpoint = seasonScope.ready && seasonScope.division === division ? `/standings?${scopeQuery(seasonScope)}${bracketOnly ? "&view=bracket" : ""}` : null;
    const read = useLiveApi(endpoint);
    const competition = read.data?.data?.competition;
    if (!competition) {
        return <>
            <PageHead title={bracketOnly ? "Bracket" : "Standings"} season />
            {read.failure ? <ErrorState thing="the standings" onRetry={read.refetch} /> : <Skeleton shape="table" label="Loading the standings" />}
        </>;
    }

    const stages = (competition.stages ?? []).filter((stage) => !bracketOnly || stage.kind === "knockout");
    const teams = new Map((competition.teams ?? []).map((team) => [team.id, team]));
    if (bracketOnly && !stages.length) return <><PageHead title="Bracket" season /><EmptyState body="The bracket has not been drawn yet." /></>;
    const at = Math.min(picked ?? openingStage(stages), stages.length - 1);
    const stage = stages[at];
    // The winner: a knockout's final, or a league season's leader once the season is completed.
    const championId = competition.championId
        ?? (seasonScope.season?.status === 'completed' && stages.length === 1 && stage?.kind === 'league' ? stage.table?.[0]?.teamId : null);
    const champion = championId ? teams.get(championId) : null;

    return (
        <>
            <PageHead title={bracketOnly ? seasonScope.sections?.find((s) => s.key === "bracket")?.label || "Bracket" : titleOf(stages)} season />
            {read.staleSince && <StaleNote since={read.staleSince} className="mb-4" />}
            {champion && <Champion key={`${seasonScope.season?.id}:${champion.id}`} id={`${seasonScope.season?.id}:${champion.id}`} name={champion.name} logoUrl={champion.logo_url} />}
            {stages.length > 1 && (
                <PillTabs tabs={stages.map((s, i) => ({ key: stageKey(s, i), label: s.name }))} value={stageKey(stage, at)} label="Stage" idPrefix="stage"
                    onChange={(key) => setPicked(stages.findIndex((s, i) => stageKey(s, i) === key))} className="mb-6" />
            )}
            <div {...(stages.length > 1 ? { role: 'tabpanel', id: `stage-panel-${stageKey(stage, at)}`, 'aria-labelledby': `stage-tab-${stageKey(stage, at)}` } : {})}>
                {stage?.kind === 'groups'
                    ? <PoolStage stage={stage} division={division} season={seasonScope.season?.slug} refreshing={read.refreshing} />
                    : stage?.kind === 'knockout'
                    ? <StageBracket key={`${seasonScope.season?.id}:${stageKey(stage, at)}`} slots={stage.slots ?? []} teams={teams} refreshing={read.refreshing} />
                    : <LeagueTable goals sticky rows={stage?.table ?? []} cut={stage?.advanceTopN ?? null} className={staleClass(read.refreshing)}
                        href={(row) => clubPath(division, seasonScope.season?.slug, row.teamId)} />}
            </div>
        </>
    );
}
