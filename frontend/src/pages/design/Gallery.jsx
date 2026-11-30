/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Tokens and every primitive in its states, side by side. The sample names and numbers here are placeholders to show
// shape; the examples tab uses real data.
import { useState } from 'react';
import {
  Button, DayStepper, EmptyState, ErrorState, Field, LeagueTable, Leaderboard, NewsSlider, NowBar, PillTabs, RegionBar,
  ResultCard, SeasonSelect, SectionHead, Skeleton, Spotlight, StaleNote,
} from '../../components/ui';

const RAMPS = [['grey', 'Surfaces and text'], ['primary', 'Actions, selection, scores'], ['success', 'Wins, positive, saved'], ['danger', 'Losses, errors, removing'], ['warning', 'Draws, stale data'], ['highlight', 'Leader, fantasy, news'], ['live', 'Live matches']];
const SHADES = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const BADGES = [['success', 'Saved'], ['danger', 'Could not save'], ['warning', 'Offline'], ['highlight', 'Fantasy'], ['live', 'Live'], ['accent', 'Selected']];
const TYPE = [['display-italic text-h1 laptop:text-h1-lg', 'Page title'], ['display-italic text-stat', '2 - 1'], ['display text-card-title', 'Card title'], ['text-base', 'Body text for rules, news and forms.'], ['text-label font-bold uppercase text-fg-secondary', 'Label'], ['text-note text-fg-secondary', 'Note']];

const team = (name, shortName) => ({ name, shortName });
const sample = { id: 'm', date: '2026-11-30T12:30:00Z', home: team('Home club', 'HOM'), away: team('Away club', 'AWY'), homeScore: 2, awayScore: 1, minute: 67 };
const stats = { matchesPlayed: 3, won: 2, drawn: 1, lost: 0, goalDifference: 4, points: 7 };
const rows = [1, 2, 3, 4, 5].map((rank) => ({ rank, teamId: String(rank), teamName: `Club ${rank}`, shortName: `C${rank}`, form: ['W', 'D', 'L', 'W', 'W'].slice(rank - 1), stats: { ...stats, goalDifference: 5 - rank * 2, points: 12 - rank } }));
const people = [1, 2, 3].map((n) => ({ key: n, title: `Player ${n}`, sub: `Club ${n}`, stat: 8 - n, href: '#' }));

const Group = ({ title, children }) => (
  <section className="grid gap-4">
    <SectionHead title={title} />
    {children}
  </section>
);

export function Gallery() {
  const [tab, setTab] = useState('a');
  const [day, setDay] = useState(0);
  const [bar, setBar] = useState(null);
  return (
    <div className="mx-auto grid w-full max-w-content gap-12 px-gutter py-8 sm:px-gutter-md laptop:px-gutter-lg">
      <Group title="Colour and type">
        <div className="grid gap-3">
          {RAMPS.map(([job, use]) => (
            <figure key={job} className="m-0 grid gap-1">
              <figcaption className="text-label"><b className="uppercase">{job}</b> <span className="text-fg-secondary">{use}</span></figcaption>
              <ol className="m-0 grid list-none grid-cols-9 gap-0.5 p-0">
                {SHADES.map((shade) => <li key={shade} className="grid gap-0.5 text-center text-note text-fg-secondary"><span className="h-10 rounded-[min(var(--radius-card),6px)] border border-rule" style={{ background: `var(--sl-${job}-${shade})` }} />{shade}</li>)}
              </ol>
            </figure>
          ))}
        </div>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {BADGES.map(([job, text]) => <li key={job} className="rounded-pill px-3 py-1 text-cell" style={{ background: `var(--color-${job}-bg)`, color: `var(--color-${job}-fg)` }}>{text}</li>)}
        </ul>
        <div className="grid gap-3">{TYPE.map(([classes, text]) => <p key={text} className={`m-0 ${classes}`}>{text}</p>)}</div>
      </Group>
      <Group title="Controls">
        <div className="flex flex-wrap items-start gap-3">
          <Button variant="primary" arrow>Primary</Button><Button variant="highlight">Fantasy</Button><Button>Secondary</Button><Button variant="danger">Remove</Button>
          <Button loading>Saving</Button><Button disabled reason="Sign in to predict this match">Predict</Button>
        </div>
        <PillTabs label="Sample tabs" value={tab} onChange={setTab} idPrefix="sample" tabs={[{ key: 'a', label: 'League table' }, { key: 'b', label: 'Fixtures' }, { key: 'c', label: 'Player stats' }]} />
        {['a', 'b', 'c'].map((key) => <div key={key} id={`sample-panel-${key}`} role="tabpanel" aria-labelledby={`sample-tab-${key}`} hidden={key !== tab} />)}
        <DayStepper value={day} onChange={setDay} days={[{ label: 'Sat 28 Nov', note: 'Results' }, { label: 'Mon 30 Nov', note: 'Live' }]} />
        <div className="flex flex-wrap items-center gap-3"><SeasonSelect seasons={[{ id: 1, slug: '1', name: 'Season 1', is_current: true }, { id: 2, slug: '2', name: 'Season 2' }]} value="1" onChange={() => {}} /></div>
        <div className="grid gap-4 sm:grid-cols-2 laptop:grid-cols-4">
          <Field label="Nickname" placeholder="Your name" />
          <Field label="Minute" defaultValue="140" error="Enter a minute from 1 to 130." />
          <Field label="Club" disabled reason="Locked for this season." options={[{ value: '', label: 'Home club' }]} />
          <Field label="Position" options={[{ value: 'mid', label: 'Midfielder' }, { value: 'def', label: 'Defender' }]} />
        </div>
      </Group>
      <Group title="Header and live bar">
        <RegionBar className="relative" account={null} open={bar} onOpen={setBar} currentSlug="one" divisionHref={() => '#'}
          divisions={[{ slug: 'one', name: 'Division one', short_name: 'ONE' }, { slug: 'two', name: 'Division two', short_name: 'TWO', sort_order: 1 }]} />
        <NowBar kind="live" matches={[{ ...sample, status: 'live' }]} allHref="#" />
        <NowBar kind="next" matches={[{ ...sample, status: 'scheduled' }]} allHref="#" />
        <NowBar kind="live" matches={[{ ...sample, status: 'live' }]} allHref="#" staleSince="20s ago" />
      </Group>
      <Group title="Matches and tables">
        <div className="grid gap-2">
          {['live', 'scheduled', 'completed'].map((status) => <ResultCard key={status} match={{ ...sample, status }} />)}
          <ResultCard match={{ ...sample, status: 'scheduled' }} onSelect={() => {}} selected />
        </div>
        <LeagueTable rows={rows} />
      </Group>
      <Group title="Leaderboards">
        <div className="grid gap-4 laptop:grid-cols-2">
          <Spotlight title="Goals" statLabel="goals" rows={[{ ...people[0], color: 'var(--color-division)', player: { first_name: 'Player', overall_rating: 86, attributes: {} } }, ...people.slice(1)]} />
          <Leaderboard title="Top predictors" statLabel="points" tone="highlight" rows={people} more={{ href: '#' }} />
        </div>
      </Group>
      <Group title="News">
        <NewsSlider articleHref={() => '#'} stories={[{ id: 1, title: 'A headline of ordinary length for the lead story', category: 'Match report' }, { id: 2, title: 'A second, much longer headline that has to wrap onto another line and then stop cleanly', category: 'Club news' }]} />
      </Group>
      <Group title="Loading, empty, error and stale">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Skeleton shape="table" delay={0} /><Skeleton shape="card" delay={0} />
          <EmptyState body="No completed matches yet." /><ErrorState thing="the table" onRetry={() => {}} />
          <StaleNote since="20s ago" />
        </div>
      </Group>
    </div>
  );
}
