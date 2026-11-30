/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { useApi } from '../hooks/useApi';
import { ErrorState, LeagueTable, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import { DEFAULT_STANDINGS_CONFIG, STANDINGS_CONFIG } from '../data/standingsConfig';
import { scopeQuery } from '../context/LeagueContext';

const score = (value) => (value === '' || value === undefined || value === null ? '' : value);

// One bracket tie: the two sides and their score or note. It opens its match once there is one.
function MatchCard({ title, team1, team2, note1, note2, onClick }) {
    return (
        <button type="button" onClick={onClick} className="row-hover grid w-full gap-2 rounded-card bg-surface-card p-4 text-left">
            <h3 className="m-0 text-label font-bold uppercase text-fg-secondary">{title}</h3>
            {[[team1, note1], [team2, note2]].map(([team, note], side) => (
                <span key={side} className="flex items-center justify-between gap-3 border-t border-row-line pt-2">
                    <span className="truncate text-name font-bold text-fg">{team}</span>
                    <span className="display-italic whitespace-nowrap text-xl text-accent">{score(note)}</span>
                </span>
            ))}
        </button>
    );
}

function Bracket({ title, subtitle, columns, rounds }) {
    return (
        <>
            <PageHead title={title} season />
            {subtitle && <p className="mt-0 mb-5 text-base text-fg-muted">{subtitle}</p>}
            <div className={`grid items-start gap-4 sm:grid-cols-2 ${columns}`}>
                {rounds.map(([name, ties]) => (
                    <section key={name} className="grid gap-3">
                        <h2 className="display m-0 text-card-title text-fg">{name}</h2>
                        {ties}
                    </section>
                ))}
            </div>
        </>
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
        if (!m) return { team1: fallbackHome, team2: fallbackAway, note1: fallbackNote1, note2: fallbackNote2 };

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
            note2: awayScoreDisplay
        };
    };

    const q1 = getMatchData(0, "Kulasthree FC", "FAAAH United", "", "");
    const q2 = getMatchData(1, "DILF", "Red Wolves", "", "");
    const e1 = getMatchData(2, "Loser of Q1", "Loser of Q2", "", "");
    const s1 = getMatchData(3, "Fivestars", "Winner of Q1", "", "");
    const s2 = getMatchData(4, "Winner of Q2", "Winner of E1", "", "");
    const final = getMatchData(5, "Winner of Semi 1", "Winner of Semi 2", "Champ", "Runner Up");
    const losers = getMatchData(6, "Loser of Semi 1", "Loser of Semi 2", "3rd", "");

    return (
        <Bracket title={title} subtitle={buttonText} columns="laptop:grid-cols-4" rounds={[
            ['Qualifiers', <><MatchCard title="Qualifier 1" {...q1} onClick={() => openMatch(0)} /><MatchCard title="Qualifier 2" {...q2} onClick={() => openMatch(1)} /></>],
            ['Eliminator', <MatchCard key="e" title="Eliminator 1" {...e1} onClick={() => openMatch(2)} />],
            ['Semifinals', <><MatchCard title="Semifinal 1" {...s1} onClick={() => openMatch(3)} /><MatchCard title="Semifinal 2" {...s2} onClick={() => openMatch(4)} /></>],
            ['Finals', <><MatchCard title="Loser's Final" {...final} onClick={() => openMatch(5)} /><MatchCard title="Final" {...losers} onClick={() => openMatch(6)} /></>],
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
        if (!m) return { team1: fallbackHome, team2: fallbackAway, note1: fallbackNote1, note2: fallbackNote2 };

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
            note2: awayScoreDisplay
        };
    };

    const qf1 = getMatchData(0, "TBD (QF 1)", "TBD (QF 1)", "", "");
    const qf2 = getMatchData(1, "TBD (QF 2)", "TBD (QF 2)", "", "");
    const qf3 = getMatchData(2, "TBD (QF 3)", "TBD (QF 3)", "", "");
    const sf1 = getMatchData(3, "Winner of QF 1", "TBD (SF 1)", "", "");
    const sf2 = getMatchData(4, "Winner of QF 2", "Winner of QF 3", "", "");
    const playoff = getMatchData(5, "Loser of SF 1", "Loser of SF 2", "3rd", "");
    const final = getMatchData(6, "Winner of Semi 1", "Winner of Semi 2", "Champ", "Runner Up");

    return (
        <Bracket title={title} subtitle={buttonText} columns="laptop:grid-cols-3" rounds={[
            ['Quarter Finals', <><MatchCard title="QF 1" {...qf1} onClick={() => openMatch(0)} /><MatchCard title="QF 2" {...qf2} onClick={() => openMatch(1)} /><MatchCard title="QF 3" {...qf3} onClick={() => openMatch(2)} /></>],
            ['Semifinals', <><MatchCard title="Semifinal 1" {...sf1} onClick={() => openMatch(3)} /><MatchCard title="Semifinal 2" {...sf2} onClick={() => openMatch(4)} /></>],
            ['Finals', <><MatchCard title="3rd Place Playoff" {...playoff} onClick={() => openMatch(5)} /><MatchCard title="Final" {...final} onClick={() => openMatch(6)} /></>],
        ]} />
    );
}

export function Standings() {
    const { division: divisionParam } = useParams();
    const { setDivision, seasonScope } = useLeague();
    const division = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(divisionParam || '') ? divisionParam : 'super-league';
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
    let body;
    if (loading) body = <Skeleton shape="table" label="Loading the table" />;
    else if (failure) body = <ErrorState thing="the table" onRetry={refetch} />;
    else body = <LeagueTable goals rows={standings} href={() => `/teams?${scopeQuery(seasonScope)}`} />;

    return (
        <>
            <PageHead title={config.title} season />
            <p className="mt-0 mb-5 text-base text-fg-muted">League leader wins the championship. Top 2 clubs qualify for next edition.</p>
            {body}
        </>
    );
}
