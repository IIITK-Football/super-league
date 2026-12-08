/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { createContext, useContext, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { useApi } from '../hooks/useApi';
import { Crest, ErrorState, LeagueTable, Skeleton } from '../components/ui';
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
function MatchCard({ title, team1, team2, note1, note2, pending = false, onClick }) {
    const logos = useContext(Logos);
    const won = winnerOf(note1, note2);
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

// Rounds side by side, each centred on the one before it and joined by a rule; on phones one round under another.
function Bracket({ title, subtitle, columns, rounds, final }) {
    const teams = useApi('/teams');
    const logos = new Map((Array.isArray(teams.data?.data) ? teams.data.data : []).map((t) => [t.name, t.logo_url]));
    return (
        <Logos.Provider value={logos}>
            <PageHead title={title} season />
            {subtitle && subtitle !== title && <p className="mt-0 mb-5 text-base text-fg-muted">{subtitle}</p>}
            <FinalWinner match={final} logos={logos} />
            <ol className={`m-0 grid list-none items-stretch gap-6 p-0 ${columns}`}>
                {rounds.map(([name, ties], at) => (
                    <li key={name} className="grid min-w-0 grid-rows-[auto_1fr]">
                        <h2 className="display m-0 border-b border-rule pb-3 text-card-title text-fg">{name}</h2>
                        <div className={`relative flex flex-col justify-around gap-3 pt-3 ${at > 0 ? 'laptop:before:absolute laptop:before:-left-6 laptop:before:top-1/2 laptop:before:h-px laptop:before:w-6 laptop:before:bg-accent' : ''}`}>{ties}</div>
                    </li>
                ))}
            </ol>
        </Logos.Provider>
    );
}

// 1. UPDATED BRACKET: Now it reads real data from the database!
export function WomensBracket({ matches = [], title, buttonText }) {
    const navigate = useNavigate();
    const openMatch = (matchIndex) => {
        const match = matches[matchIndex];
        if (!match?.id) return;
        sessionStorage.setItem('selectedMatch', JSON.stringify(match));
        sessionStorage.setItem('matchSource', 'standings');
        navigate(`/matches/${match.id}`);
    };

    // Helper function to safely map chronologically scheduled games to the bracket slots
    const getMatchData = (index, fallbackHome, fallbackAway, fallbackNote1, fallbackNote2) => {
        const m = matches[index];
        if (!m) return { team1: fallbackHome, team2: fallbackAway, note1: fallbackNote1, note2: fallbackNote2, pending: true };

        // If the game is live or finished, show the real score!
        const showScore = m.status === 'live' || m.status === 'completed';

        // Extract team names safely (fixing the TypeScript array issue from earlier!)
        const homeName = Array.isArray(m.home) ? m.home[0]?.name : m.home?.name;
        const awayName = Array.isArray(m.away) ? m.away[0]?.name : m.away?.name;

        let homeScoreDisplay = fallbackNote1;
        let awayScoreDisplay = fallbackNote2;

        if (showScore) {
            homeScoreDisplay = m.home_score;
            awayScoreDisplay = m.away_score;
            if (m.home_penalties !== null && m.home_penalties !== undefined && m.away_penalties !== null && m.away_penalties !== undefined) {
                homeScoreDisplay = `${m.home_score} (${m.home_penalties})`;
                awayScoreDisplay = `${m.away_score} (${m.away_penalties})`;
            }
        }

        return {
            team1: homeName || fallbackHome,
            team2: awayName || fallbackAway,
            note1: homeScoreDisplay,
            note2: awayScoreDisplay,
            pending: false,
        };
    };

    // Until a tie is scheduled its sides say where they come from; no club is named before it is drawn. The seventh
    // match is the final and the sixth the losers' final.
    const q1 = getMatchData(0, "To be decided", "To be decided", "", "");
    const q2 = getMatchData(1, "To be decided", "To be decided", "", "");
    const e1 = getMatchData(2, "Loser of Qualifier 1", "Loser of Qualifier 2", "", "");
    const s1 = getMatchData(3, "To be decided", "Winner of Qualifier 1", "", "");
    const s2 = getMatchData(4, "Winner of Qualifier 2", "Winner of Eliminator 1", "", "");
    const losers = getMatchData(5, "Loser of Semifinal 1", "Loser of Semifinal 2", "", "");
    const final = getMatchData(6, "Winner of Semifinal 1", "Winner of Semifinal 2", "", "");

    return (
        <Bracket title={title} subtitle={buttonText} final={matches[6]} columns="sm:grid-cols-2 laptop:grid-cols-4" rounds={[
            ['Qualifiers', <><MatchCard title="Qualifier 1" {...q1} onClick={() => openMatch(0)} /><MatchCard title="Qualifier 2" {...q2} onClick={() => openMatch(1)} /></>],
            ['Eliminator', <MatchCard key="e" title="Eliminator 1" {...e1} onClick={() => openMatch(2)} />],
            ['Semifinals', <><MatchCard title="Semifinal 1" {...s1} onClick={() => openMatch(3)} /><MatchCard title="Semifinal 2" {...s2} onClick={() => openMatch(4)} /></>],
            ['Finals', <><MatchCard title="Losers' final" {...losers} onClick={() => openMatch(5)} /><MatchCard title="Final" {...final} onClick={() => openMatch(6)} /></>],
        ]} />
    );
}

export function FreshersBracket({ matches = [], title, buttonText }) {
    const navigate = useNavigate();
    const openMatch = (matchIndex) => {
        const match = matches[matchIndex];
        if (!match?.id) return;
        sessionStorage.setItem('selectedMatch', JSON.stringify(match));
        sessionStorage.setItem('matchSource', 'standings');
        navigate(`/matches/${match.id}`);
    };

    const getMatchData = (index, fallbackHome, fallbackAway, fallbackNote1, fallbackNote2) => {
        const m = matches[index];
        if (!m) return { team1: fallbackHome, team2: fallbackAway, note1: fallbackNote1, note2: fallbackNote2, pending: true };

        const showScore = m.status === 'live' || m.status === 'completed';
        const homeName = Array.isArray(m.home) ? m.home[0]?.name : m.home?.name;
        const awayName = Array.isArray(m.away) ? m.away[0]?.name : m.away?.name;

        let homeScoreDisplay = fallbackNote1;
        let awayScoreDisplay = fallbackNote2;

        if (showScore) {
            homeScoreDisplay = m.home_score;
            awayScoreDisplay = m.away_score;
            if (m.home_penalties !== null && m.home_penalties !== undefined && m.away_penalties !== null && m.away_penalties !== undefined) {
                homeScoreDisplay = `${m.home_score} (${m.home_penalties})`;
                awayScoreDisplay = `${m.away_score} (${m.away_penalties})`;
            }
        }

        return {
            team1: homeName || fallbackHome,
            team2: awayName || fallbackAway,
            note1: homeScoreDisplay,
            note2: awayScoreDisplay,
            pending: false,
        };
    };

    const qf1 = getMatchData(0, "To be decided", "To be decided", "", "");
    const qf2 = getMatchData(1, "To be decided", "To be decided", "", "");
    const qf3 = getMatchData(2, "To be decided", "To be decided", "", "");
    const sf1 = getMatchData(3, "Winner of QF 1", "To be decided", "", "");
    const sf2 = getMatchData(4, "Winner of QF 2", "Winner of QF 3", "", "");
    const playoff = getMatchData(5, "Loser of Semifinal 1", "Loser of Semifinal 2", "", "");
    const final = getMatchData(6, "Winner of Semifinal 1", "Winner of Semifinal 2", "", "");

    return (
        <Bracket title={title} subtitle={buttonText} final={matches[6]} columns="sm:grid-cols-3" rounds={[
            ['Quarter Finals', <><MatchCard title="QF 1" {...qf1} onClick={() => openMatch(0)} /><MatchCard title="QF 2" {...qf2} onClick={() => openMatch(1)} /><MatchCard title="QF 3" {...qf3} onClick={() => openMatch(2)} /></>],
            ['Semifinals', <><MatchCard title="Semifinal 1" {...sf1} onClick={() => openMatch(3)} /><MatchCard title="Semifinal 2" {...sf2} onClick={() => openMatch(4)} /></>],
            ['Finals', <><MatchCard title="3rd Place Playoff" {...playoff} onClick={() => openMatch(5)} /><MatchCard title="Final" {...final} onClick={() => openMatch(6)} /></>],
        ]} />
    );
}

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
    const { data: apiResponse, loading, failure, refetch } = useApi(endpoint);

    const bracketMatches = apiResponse?.data?.bracketMatches || [];

    if (config.view === 'freshers-bracket') {
        return <FreshersBracket matches={bracketMatches} title={config.title} buttonText={config.buttonText} />;
    }

    if (config.view === 'bracket') {
        return <WomensBracket matches={bracketMatches} title={config.title} buttonText={config.buttonText} />;
    }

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
