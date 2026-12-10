/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Tokens and every primitive in its states, side by side. The sample names and numbers here are placeholders to show
// shape; the examples tab uses real data.
import { useState } from 'react';
import {
  Button, DayStepper, EmptyState, ErrorState, Field, Footer, LeagueTable, Leaderboard, NewsSlider, NowBar, PillTabs,
  ResultCard, SeasonSelect, SectionHead, Sheet, SheetCell, AccountCell, DivisionPicker, SiteBar, Skeleton, Spotlight, StaleNote, sheetLink,
} from '../../components/ui';
import CardShowcase from '../../components/players/CardShowcase';

const COLOURS = ['surface-page', 'surface-card', 'surface-hover', 'surface-chrome', 'fg', 'fg-secondary', 'accent', 'danger'];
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
  const close = () => setBar(null);
  return (
    <div className="mx-auto grid w-full max-w-content gap-12 px-gutter py-8 sm:px-gutter-md laptop:px-gutter-lg">
      <Group title="Card tilt">
        <p className="m-0 max-w-[65ch] text-fg-secondary">On a phone the card leans as you tilt the phone (tap it once if asked to allow motion); a finger or mouse leans it too.</p>
        <CardShowcase player={{ first_name: 'Sample', last_name: 'Player', overall_rating: 88, position: 'ST', attributes: {} }} size={260} />
      </Group>

      <Group title="Colour and type">
        <ul className="m-0 grid list-none grid-cols-4 gap-2 p-0 laptop:grid-cols-8">
          {COLOURS.map((name) => <li key={name} className="grid gap-1 text-note"><span className="h-14 rounded-card border border-rule" style={{ background: `var(--color-${name})` }} />{name}</li>)}
        </ul>
        <div className="grid gap-3">{TYPE.map(([classes, text]) => <p key={text} className={`m-0 ${classes}`}>{text}</p>)}</div>
      </Group>
      <Group title="Controls">
        <div className="flex flex-wrap items-start gap-3">
          <Button variant="primary" arrow>Primary</Button><Button>Secondary</Button><Button variant="danger">Remove</Button>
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
        <SiteBar className="relative" lead={<DivisionPicker currentSlug="one" onChoose={() => {}} divisions={[{ slug: 'one', name: 'Division one' }, { slug: 'two', name: 'Division two', primary_color: '#8fd3c8' }]} />}>
          <AccountCell account={null} />
          <SheetCell open={bar === 'menu'} onToggle={() => setBar(bar === 'menu' ? null : 'menu')} controls="gallery-menu" />
        </SiteBar>
        <NowBar kind="live" matches={[{ ...sample, status: 'live' }]} allHref="#" />
        <NowBar kind="next" matches={[{ ...sample, status: 'scheduled' }]} allHref="#" />
        <NowBar kind="live" matches={[{ ...sample, status: 'live' }]} allHref="#" staleSince="20s ago" />
      </Group>
      <Group title="Sheets">
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setBar('menu')}>Open menu</Button>
          <Button onClick={() => setBar('account')}>Open account</Button>
        </div>
        <Sheet id="sl-sheet-menu" label="Menu" open={bar === 'menu'} onClose={close}>
          <nav aria-label="Menu" className="grid">
            <a className={sheetLink} href="#" aria-current="page">Home</a>
            <a className={sheetLink} href="#">Fixtures</a>
            <a className={sheetLink} href="#">Standings</a>
          </nav>
        </Sheet>
        <Sheet id="sl-sheet-account" label="Account" open={bar === 'account'} onClose={close}>
          <div className="grid justify-items-start gap-4"><Button variant="primary" arrow>Sign in</Button></div>
        </Sheet>
      </Group>
      <Group title="Home opening">
        {/* It takes over the page's scroll, so it is reviewed on its own page. */}
        <div><Button href="/design?view=division&embed=1" arrow>Open the home opening</Button></div>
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
          <Leaderboard title="Top predictors" statLabel="points" rows={people} more={{ href: '#' }} />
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
      <Group title="Footer">
        <Footer divisionName="Division one" teams={rows.map((r) => ({ id: r.teamId, name: r.teamName, href: '#' }))}
          links={[{ key: 'fixtures', label: 'Fixtures', href: '#' }, { key: 'standings', label: 'Standings', href: '#' }]} />
      </Group>
    </div>
  );
}
