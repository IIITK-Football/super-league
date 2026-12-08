/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { createContext, useContext, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { useApi, useLiveApi } from '../hooks/useApi';
import { Crest, DayStepper, ErrorState, LeagueTable, Skeleton, StaleNote } from '../components/ui';
import { staleClass } from '../components/ui/useStaleWhileLoading';
import { cn } from '../utils/cn';
import { PageHead } from '../components/site/PageHead';
import { Champion } from '../components/celebrate/Champion';
import { DEFAULT_STANDINGS_CONFIG, STANDINGS_CONFIG } from '../data/standingsConfig';
import { scopeQuery } from '../context/LeagueContext';
import { clubPath } from '../lib/routes';

const Logos = createContext(new Map());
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
// then it is not a control, and its sides say where they come from ("Winner of Semifinal 1") in quiet grey.
function MatchCard({ title, team1, team2, note1, note2, pending, complete, winnerTo, onClick }) {
    const logos = useContext(Logos);
    const won = complete ? winnerOf(note1, note2) : null;
    const Box = pending ? 'div' : 'button';
    return (
        <Box {...(pending ? {} : { type: 'button', onClick })} className={`${pending ? '' : 'row-hover '}grid w-full rounded-card bg-surface-card px-3 pb-1 pt-3 text-left`}>
            <h3 className="m-0 pb-1 text-label font-bold uppercase text-fg-secondary">{title}</h3>
            {[[team1, note1], [team2, note2]].map(([team, note], side) => (
                <span key={side} className="grid min-h-[44px] grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2 border-t border-row-line">
                    {pending ? <span aria-hidden="true" className="size-7 rounded-full border border-dashed border-rule" /> : <Crest name={team} logoUrl={logos.get(team)} size={28} />}
                    <span className={`truncate text-name ${pending ? 'text-fg-secondary' : won === null || won === side ? 'font-bold text-fg' : 'text-fg-secondary'}`}>{team}</span>
                    <span className={`display-italic whitespace-nowrap text-xl ${won === side ? 'text-accent' : 'text-fg-muted'}`}>{score(note)}</span>
                </span>
            ))}
            {winnerTo && <span className="border-t border-row-line py-2 text-note text-fg-secondary">Winner → {winnerTo}</span>}
        </Box>
    );
}

// The competition's winner, once the final (the seventh bracket match in both formats) has been played.
function FinalWinner({ match, logos }) {
    if (match?.status !== 'completed') return null;
    const side = winnerOf(
        match.home_penalties == null ? match.home_score : `${match.home_score} (${match.home_penalties})`,
        match.away_penalties == null ? match.away_score : `${match.away_score} (${match.away_penalties})`,
    );
    if (side === null) return null;
    const team = [match.home, match.away][side];
    const name = Array.isArray(team) ? team[0]?.name : team?.name;
    return name ? <Champion key={match.id} id={match.id} name={name} logoUrl={logos.get(name)} /> : null;
}

// In each existing format, the ordered match list fills these slots. Empty slots show the teams' sources.
const WOMENS_ROUNDS = [
    ['Qualifiers', [
        ['Qualifier 1', 'To be decided', 'To be decided', 'Semifinal 1'],
        ['Qualifier 2', 'To be decided', 'To be decided', 'Semifinal 2'],
    ]],
    ['Eliminator', [
        ['Eliminator 1', 'Loser of Qualifier 1', 'Loser of Qualifier 2', 'Semifinal 2'],
    ]],
    ['Semifinals', [
        ['Semifinal 1', 'To be decided', 'Winner of Qualifier 1', 'Final'],
        ['Semifinal 2', 'Winner of Qualifier 2', 'Winner of Eliminator 1', 'Final'],
    ]],
    ['Finals', [
        ["Losers' final", 'Loser of Semifinal 1', 'Loser of Semifinal 2'],
        ['Final', 'Winner of Semifinal 1', 'Winner of Semifinal 2'],
    ]],
];
const FRESHERS_ROUNDS = [
    ['Quarter Finals', [
        ['QF 1', 'To be decided', 'To be decided', 'Semifinal 1'],
        ['QF 2', 'To be decided', 'To be decided', 'Semifinal 2'],
        ['QF 3', 'To be decided', 'To be decided', 'Semifinal 2'],
    ]],
    ['Semifinals', [
        ['Semifinal 1', 'Winner of QF 1', 'To be decided', 'Final'],
        ['Semifinal 2', 'Winner of QF 2', 'Winner of QF 3', 'Final'],
    ]],
    ['Finals', [
        ['3rd Place Playoff', 'Loser of Semifinal 1', 'Loser of Semifinal 2'],
        ['Final', 'Winner of Semifinal 1', 'Winner of Semifinal 2'],
    ]],
];

const teamName = (team) => (Array.isArray(team) ? team[0]?.name : team?.name);
const complete = (match) => match?.status === 'completed' || match?.status === 'forfeited';
const scoreOf = (value, penalties) => penalties == null ? value : `${value} (${penalties})`;

function matchData(match, home, away) {
    const finished = complete(match);
    const showScore = finished || match?.status === 'live';
    const penalties = match?.home_penalties != null && match?.away_penalties != null;
    return {
        team1: teamName(match?.home) || home,
        team2: teamName(match?.away) || away,
        note1: showScore ? scoreOf(match.home_score, penalties ? match.home_penalties : null) : '',
        note2: showScore ? scoreOf(match.away_score, penalties ? match.away_penalties : null) : '',
        pending: !match?.id,
        complete: finished,
    };
}

function Bracket({ title, buttonText, columns, slots, matches = [], refreshing, staleSince }) {
    const navigate = useNavigate();
    const teams = useApi('/teams');
    const [chosen, setChosen] = useState(null);
    const logos = new Map((Array.isArray(teams.data?.data) ? teams.data.data : []).map((t) => [t.name, t.logo_url]));
    let index = 0;
    const rounds = slots.map(([label, ties]) => {
        const cards = ties.map(([name, home, away, winnerTo]) => ({ name, home, away, winnerTo, match: matches[index++] }));
        return { label, cards, live: cards.some(({ match }) => match?.status === 'live'), upcoming: cards.some(({ match }) => match?.status === 'scheduled') };
    });
    const live = rounds.findIndex((round) => round.live);
    const upcoming = rounds.findIndex((round) => round.upcoming);
    const lastCompleted = rounds.findLastIndex((round) => round.cards.some(({ match }) => complete(match)));
    const active = chosen ?? (live >= 0 ? live : upcoming >= 0 ? upcoming : Math.min(lastCompleted + 1, rounds.length - 1));
    const openMatch = (match) => {
        sessionStorage.setItem('selectedMatch', JSON.stringify(match));
        sessionStorage.setItem('matchSource', 'standings');
        navigate(`/matches/${match.id}`);
    };
    return (
        <Logos.Provider value={logos}>
            <PageHead title={title} season />
            {buttonText && buttonText !== title && <p className="mt-0 mb-5 text-base text-fg-muted">{buttonText}</p>}
            {staleSince && <StaleNote since={staleSince} className="mb-4" />}
            <FinalWinner match={matches[6]} logos={logos} />
            <DayStepper unit="round" days={rounds} value={active} onChange={setChosen} className="mb-4 laptop:hidden" />
            <ol className={cn('m-0 grid list-none items-stretch gap-6 p-0', columns, staleClass(refreshing))}>
                {rounds.map(({ label, cards }, at) => (
                    <li key={label} data-current-round={at === active || undefined}
                        className={cn('min-w-0 grid-rows-[auto_1fr] laptop:grid', at === active ? 'grid' : 'hidden')}>
                        <h2 className="display m-0 border-b border-rule pb-3 text-card-title text-fg max-laptop:sr-only">{label}</h2>
                        <div className={cn('relative flex flex-col justify-around gap-3 laptop:pt-3', at > 0 && 'laptop:before:absolute laptop:before:-left-6 laptop:before:top-1/2 laptop:before:h-px laptop:before:w-6 laptop:before:bg-accent')}>
                            {cards.map(({ name, home, away, winnerTo, match }) => (
                                <MatchCard key={name} title={name} {...matchData(match, home, away)} winnerTo={winnerTo} onClick={() => openMatch(match)} />
                            ))}
                        </div>
                    </li>
                ))}
            </ol>
        </Logos.Provider>
    );
}

export const WomensBracket = (props) => <Bracket {...props} slots={WOMENS_ROUNDS} columns="laptop:grid-cols-4" />;
export const FreshersBracket = (props) => <Bracket {...props} slots={FRESHERS_ROUNDS} columns="laptop:grid-cols-3" />;

export function Standings() {
    const { division: divisionParam } = useParams();
    const { setDivision, seasonScope, division: siteDivision } = useLeague();
    const division = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(divisionParam || '') ? divisionParam : siteDivision;
    const config = STANDINGS_CONFIG[division] || DEFAULT_STANDINGS_CONFIG;

    useEffect(() => {
        setDivision(division);
    }, [division, setDivision]);

    // The selected season of this division (its current season unless another was chosen).
    const endpoint = seasonScope.ready && seasonScope.division === division ? `/standings?${scopeQuery(seasonScope)}` : null;
    const BracketView = { 'freshers-bracket': FreshersBracket, bracket: WomensBracket }[config.view];
    const table = useApi(BracketView ? null : endpoint);
    const bracket = useLiveApi(BracketView ? endpoint : null);
    if (BracketView) {
        if (!bracket.data && (!endpoint || bracket.loading || bracket.failure)) {
            return <>
                <PageHead title={config.title} season />
                {bracket.failure ? <ErrorState thing="the bracket" onRetry={bracket.refetch} /> : <Skeleton shape="card" label="Loading the bracket" />}
            </>;
        }
        return <BracketView key={seasonScope.season?.id} matches={bracket.data?.data?.bracketMatches}
            title={config.title} buttonText={config.buttonText} refreshing={bracket.refreshing} staleSince={bracket.staleSince} />;
    }

    const { data: apiResponse, loading, failure, refetch } = table;
    const standings = apiResponse?.data?.standings || [];
    // The league's winner is known once its season is completed.
    const leader = seasonScope.season?.status === 'completed' ? standings[0] : null;
    let body;
    if (loading) body = <Skeleton shape="table" label="Loading the table" />;
    else if (failure) body = <ErrorState thing="the table" onRetry={refetch} />;
    else body = <LeagueTable goals sticky rows={standings} href={(row) => clubPath(division, seasonScope.season?.slug, row.teamId)} />;

    return (
        <>
            <PageHead title={config.title} season />
            {leader && !loading && !failure && <Champion key={seasonScope.season.id} id={seasonScope.season.id} name={leader.teamName} logoUrl={leader.logoUrl} />}
            {body}
        </>
    );
}
