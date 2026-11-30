/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A representative public division page built only from the design system, on real local or staging data.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLeague } from '../../context/LeagueContext';
import { API_BASE_URL } from '../../lib/api';
import { useApi } from '../../hooks/useApi';
import { useDivisions } from '../../hooks/useDivisions';
import { supabase } from '../../lib/supabase';
import FutCard from '../../components/players/FutCard';
import {
  Button, Crest, DayStepper, ErrorState, Footer, LeagueTable, Leaderboard, NewsSlider, NowBar, PillTabs, RegionBar,
  ResultCard, SeasonSelect, SectionHead, Sheet, Showcase, Skeleton, Spotlight, EmptyState, matchDays, nowMatches,
  openingDay, sectionLinks, sheetLink,
} from '../../components/ui';
import { fairPlay, shapeMatches, teamIndex } from './divisionData';

// The home video: one stitched HLS file, stored sideways, played on every division, opened at the next of its start
// times. One of today's clips stands in until the stitched file exists; the file and its times become dictator
// settings with the home video item.
const FOOTAGE = {
  src: `${API_BASE_URL}/media/wsl1/master.m3u8`, poster: '/design-footage.avif', alt: 'League match footage',
  sideways: true, timestamps: [0, 2, 4],
};
const Block = ({ children }) => <section className="font-body mx-auto w-full max-w-content px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg">{children}</section>;

const MoreLink = ({ to, children }) => (
  <Link to={to} className="inline-flex min-h-target items-center justify-self-center text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">{children}</Link>
);

// One request's states, inside the frame of what it fills.
function Loaded({ request, thing, shape, children }) {
  if (request.loading) return <Skeleton shape={shape} label={`Loading ${thing}`} />;
  if (request.failure) return <ErrorState thing={thing} onRetry={request.refetch} />;
  return children(request.data?.data);
}

function useFutPlayer(id, seasonId) {
  const [player, setPlayer] = useState({ id: null, value: undefined });
  useEffect(() => {
    if (!id || !seasonId) return undefined;
    let cancelled = false;
    fetch(`/api/players/${id}?season_id=${seasonId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((r) => { if (!cancelled) setPlayer({ id, value: r?.data ?? null }); });
    return () => { cancelled = true; };
  }, [id, seasonId]);
  return player.id === id ? player.value : undefined;
}

function useCards(seasonId) {
  const [state, setState] = useState({ loading: true, rows: [], error: null, attempt: 0 });
  useEffect(() => {
    if (!seasonId) return undefined;
    let cancelled = false;
    supabase.from('match_events').select('kind, team_id, matches!inner(season_id)')
      .eq('matches.season_id', seasonId).is('voided_at', null).in('kind', ['yellow', 'red'])
      .then(({ data, error }) => { if (!cancelled) setState((s) => ({ ...s, loading: false, rows: data || [], error })); });
    return () => { cancelled = true; };
  }, [seasonId, state.attempt]);
  return { ...state, refetch: () => setState((s) => ({ ...s, loading: true, attempt: s.attempt + 1 })) };
}

function useMyPlayer(user) {
  const [player, setPlayer] = useState(null);
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    supabase.rpc('my_player').then(({ data }) => { if (!cancelled) setPlayer(Array.isArray(data) ? data[0] : data); });
    return () => { cancelled = true; };
  }, [user]);
  return user ? player : null;
}

export function DivisionExample() {
  const [params] = useSearchParams();
  const { user, profile } = useAuth();
  const { setDivision, setSeasonSlug, seasonScope } = useLeague();
  const wanted = params.get('division');
  useEffect(() => { if (wanted) setDivision(wanted); }, [wanted, setDivision]);

  const { divisions } = useDivisions({ publicOnly: true });
  const { division, season, seasons, sections, divisionRecord } = seasonScope;
  const dashboard = useApi('/home/dashboard');
  const schedule = useApi('/schedule?limit=100');
  const standings = useApi('/standings');
  const leaders = useApi('/leaderboard');
  const teams = useApi('/teams');
  const news = useApi('/news?limit=5');
  const cards = useCards(season?.id);
  const mine = useMyPlayer(user);

  const [sheet, setSheet] = useState(null);
  const [tab, setTab] = useState('standings');
  const [day, setDay] = useState({ season: null, at: null });

  const clubs = teamIndex(teams.data?.data, standings.data?.data?.standings);
  const matches = shapeMatches(standings.data?.data?.bracketMatches, clubs, dashboard.data?.data?.liveMatch);
  const days = matchDays(matches);
  const dayAt = day.season === season?.id && day.at !== null ? day.at : openingDay(days);
  const now = nowMatches(matches);
  const links = sectionLinks(sections, { division, season: season?.slug });
  const on = (key) => sections.some((s) => s.key === key && s.enabled);
  const labelOf = (key) => sections.find((s) => s.key === key)?.label;
  const href = (key) => links.find((l) => l.key === key)?.href ?? '#';
  const scorers = leaders.data?.data?.topScorers ?? [];
  const assisters = leaders.data?.data?.topAssists ?? [];
  const topScorerCard = useFutPlayer(scorers[0]?.id, season?.id);
  const topAssistCard = useFutPlayer(assisters[0]?.id, season?.id);

  const playerRows = (list, key, card) => list.filter((p) => p[key] > 0).slice(0, 5).map((p, i) => {
    const club = clubs.byName.get(p.club);
    return {
      key: p.id, title: p.name, sub: p.club, stat: p[key], href: href('stats'), color: club?.color,
      player: i === 0 ? card : undefined,
      crest: <Crest name={p.club} logoUrl={club?.logoUrl} color={club?.color} size={35} />,
    };
  });
  const clubRow = (team, stat, sub) => ({
    key: team.id, title: team.name, sub, stat, href: href('teams'),
    crest: <Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={35} />,
  });
  const table = standings.data?.data?.standings ?? [];
  const played = table.filter((r) => r.stats.matchesPlayed > 0);

  if (!seasonScope.ready) return <Block><Skeleton shape="table" label="Loading the division" /></Block>;
  if (seasonScope.error || !divisionRecord) return <Block><ErrorState thing="the division" /></Block>;

  const tabs = [
    { key: 'standings', label: labelOf('standings') ?? 'Table', hidden: !on('standings') },
    { key: 'fixtures', label: labelOf('fixtures') ?? 'Fixtures', hidden: !on('fixtures') },
    { key: 'stats', label: labelOf('stats') ?? 'Players', hidden: !on('stats') },
    { key: 'teams', label: 'Team stats', hidden: !on('stats') },
  ];
  const shownTab = tabs.find((t) => t.key === tab && !t.hidden)?.key ?? tabs.find((t) => !t.hidden)?.key;

  const header = (
    <RegionBar divisions={divisions} currentSlug={division} account={user ? { player: mine } : null} open={sheet} onOpen={setSheet}
      divisionHref={(slug) => `?${new URLSearchParams({ ...Object.fromEntries(params), division: slug })}`} />
  );
  const band = on('fixtures') && <NowBar kind={now.kind} matches={now.matches} allHref={href('fixtures')} matchHref={(m) => `/matches/${m.id}`} loading={standings.loading} />;

  return (
    <div className="bg-surface-page">
      <Showcase footage={FOOTAGE} header={header} band={band}>
        {on('news') && (
          <Block>
            <SectionHead title={labelOf('news')} action={<Button variant="primary" href={href('news')} arrow>View all news</Button>} />
            <Loaded request={news} thing="the news" shape="card">{(data) => <NewsSlider stories={data} />}</Loaded>
          </Block>
        )}
        {shownTab && (
          <Block>
            <SectionHead title="Stats centre" placement="title-block"
              action={seasons.length > 1 ? <SeasonSelect seasons={seasons} value={season?.slug} onChange={(slug) => setSeasonSlug(slug, division)} /> : null} />
            <PillTabs tabs={tabs} value={shownTab} onChange={setTab} label="Season statistics" idPrefix="division" className="mb-5" />
            <div role="tabpanel" id={`division-panel-${shownTab}`} aria-labelledby={`division-tab-${shownTab}`} className="grid gap-4">
              {shownTab === 'standings' && <Loaded request={standings} thing="the table" shape="table">{() => <>
                <LeagueTable rows={table} href={() => href('teams')} />
                {table.length > 4 && <p className="m-0 text-center text-note text-fg-secondary">The gold line marks the top 4.</p>}
                <MoreLink to={href('standings')}>Full table</MoreLink>
              </>}</Loaded>}
              {shownTab === 'fixtures' && (
                <Loaded request={schedule.failure ? schedule : standings} thing="fixtures" shape="card">{() => (days.length ? <>
                  <DayStepper days={days} value={dayAt} onChange={(at) => setDay({ season: season?.id, at })} />
                  {days[dayAt]?.matches.map((m) => <ResultCard key={m.id} match={m} href={`/matches/${m.id}`} />)}
                </> : <EmptyState body="No fixtures this season." />)}</Loaded>
              )}
              {shownTab === 'stats' && (
                <Loaded request={leaders} thing="the leaderboard" shape="row">{() => (
                  <div className="grid gap-4 laptop:grid-cols-2">
                    <Spotlight title="Goals" statLabel="goals" rows={playerRows(scorers, 'goalsScored', topScorerCard)} empty="No goals recorded yet." />
                    <Spotlight title="Assists" statLabel="assists" rows={playerRows(assisters, 'assists', topAssistCard)} empty="No assists recorded yet." />
                  </div>
                )}</Loaded>
              )}
              {shownTab === 'teams' && (
                <Loaded request={standings} thing="the leaderboard" shape="row">{() => (
                  <div className="grid gap-4 sm:grid-cols-2 laptop:grid-cols-3">
                    <Leaderboard title="Goals scored" statLabel="goals" empty="No goals recorded yet."
                      rows={[...played].sort((a, b) => b.stats.goalsFor - a.stats.goalsFor).slice(0, 5).map((r) => clubRow(clubs.byId.get(r.teamId), r.stats.goalsFor, `${r.stats.matchesPlayed} played`))} />
                    <Leaderboard title="Fewest conceded" statLabel="conceded" empty="No completed matches yet."
                      rows={[...played].sort((a, b) => a.stats.goalsAgainst - b.stats.goalsAgainst).slice(0, 5).map((r) => clubRow(clubs.byId.get(r.teamId), r.stats.goalsAgainst, `${r.stats.matchesPlayed} played`))} />
                    {cards.error ? <ErrorState thing="the cards" onRetry={cards.refetch} /> : (
                      <Leaderboard title="Fair play" statLabel="penalty points" empty="No completed matches yet." className="sm:col-span-2 laptop:col-span-1"
                        rows={fairPlay(played.map((r) => r.teamId), cards.rows).slice(0, 5).map((f) => clubRow(clubs.byId.get(f.teamId), f.points, `${f.yellow} yellow · ${f.red} red`))} />
                    )}
                  </div>
                )}</Loaded>
              )}
            </div>
          </Block>
        )}
        {on('fantasy') && (
          <Block>
            <SectionHead title={labelOf('fantasy')} action={<Button variant="primary" href={href('fantasy')} arrow>Play</Button>} />
            <div className="grid items-center gap-5 laptop:grid-cols-2 laptop:gap-8">
            <Loaded request={dashboard} thing="the leaderboard" shape="row">{(data) => (
              <Leaderboard title="Top predictors" statLabel="points" empty="No predictions graded yet."
                rows={(data?.fantasyTop ?? []).map((u) => ({
                  key: u.id, title: u.name, sub: u.flair, stat: u.points,
                  crest: u.flair ? <Crest name={u.flair} logoUrl={clubs.byName.get(u.flair)?.logoUrl} color={clubs.byName.get(u.flair)?.color} size={35} /> : null,
                }))} />
            )}</Loaded>
            <p className="m-0 max-w-[40ch] text-lg text-fg-muted">Predict every score, scorer and assist. Pick your club, set your nickname and climb the season&apos;s table.</p>
            </div>
          </Block>
        )}
        <Footer divisionName={divisionRecord.name} links={links}
          teams={[...clubs.byId.values()].map((t) => ({ ...t, href: href('teams') }))} />
      </Showcase>

      <Sheet id="sl-sheet-menu" label="Menu" open={sheet === 'menu'} onClose={() => setSheet(null)}>
        <nav aria-label="Menu" className="grid">
          <a className={sheetLink} href={`/${division}`}>Home</a>
          {links.map((l) => <a key={l.key} className={sheetLink} href={l.href}>{l.label}</a>)}
        </nav>
      </Sheet>
      <Sheet id="sl-sheet-account" label="Account" open={sheet === 'account'} onClose={() => setSheet(null)}>
        {user ? (
          <div className="grid justify-items-start gap-4">
            {mine && <FutCard player={mine} size={150} />}
            <p className="display-italic m-0 text-h1">{profile?.nickname}</p>
            <nav aria-label="Account" className="grid">
              <a className={sheetLink} href={href('fantasy')}>{labelOf('fantasy') ?? 'Fantasy'}</a>
              <a className={sheetLink} href="/profile">Profile</a>
            </nav>
          </div>
        ) : (
          <div className="grid justify-items-start gap-4">
            <p className="m-0 text-fg-muted">Sign in to predict matches and manage your profile.</p>
            <Button variant="primary" href="/login" arrow>Sign in</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
