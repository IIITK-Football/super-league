/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The season's fixtures by match day. A row opens the fixture in a sheet to reschedule it or fix the teams; "Add a
// fixture" opens the same sheet empty. A walkover or forfeit is awarded when the fixture is added (it needs a reason).
// Adding a fixture also draws its share poster before success is shown; if that fails the fixture stays saved and the
// sheet offers Try again. A fixture without a poster, or with a stale one, shows Poster needed.
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { API_BASE_URL } from '../../../lib/api';
import { Button, Choices, EmptyState, ErrorState, Field, Skeleton, Switch } from '../../ui';
import { Badge, EditPanel, Row, RowList, Section, useConfirm } from '../kit';
import { useDashboardScope } from '../kit/scope';
import { byDay, teamName, useSeasonMatches } from './useSeasonMatches';
import { PosterBatch } from '../../poster/PosterBatch';
import { PosterNeeded, PosterPanel } from '../../poster/PosterPanel';
import { CustomCover } from '../../poster/CustomCover';
import { makeMatchPoster } from '../../../lib/poster/posterFlow';

const timeOf = (value) => (value ? new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Kickoff to be set');
const local = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const STATUS = { scheduled: ['Scheduled', 'quiet'], live: ['Live', 'good'], awaiting_result: ['Awaiting result', 'plain'], completed: ['Full time', 'plain'] };

async function send(method, path, body) {
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method, credentials: 'include', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `The server refused it (HTTP ${response.status}).`);
  return result;
}

function FixtureSheet({ match, teams, division, season, onClose, onSaved }) {
  const confirm = useConfirm();
  const adding = !match;
  const start = { home: match?.home_team_id ?? '', away: match?.away_team_id ?? '', date: local(match?.date), venue: match?.venue ?? '', award: false, winner: 'home', reason: '' };
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null); // a saved fixture whose poster still has to be made
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(''); };
  const dirty = JSON.stringify(form) !== JSON.stringify(start);
  const options = [{ value: '', label: 'Choose a team' }, ...teams.map((t) => ({ value: t.id, label: t.name }))];

  const save = async (event) => {
    event.preventDefault();
    if (!form.home || !form.away) { setError('Choose both teams.'); return; }
    if (form.home === form.away) { setError('A team cannot play itself. Choose a different away team.'); return; }
    if (adding && form.award && !form.reason.trim()) { setError('Say why the result is awarded.'); return; }
    setBusy('save'); setError('');
    try {
      const date = form.date ? new Date(form.date).toISOString() : null;
      if (adding) {
        const answer = await send('POST', '/admin/matches', { home_team_id: form.home, away_team_id: form.away, date, venue: form.venue.trim() || null, division: division.slug, season: season.id,
          ...(form.award ? { is_walkover: true, walkover_winner: form.winner, walkover_reason: form.reason.trim() } : {}) });
        const id = answer?.data?.id;
        // An awarded result is not a fixture to share.
        if (id && !form.award) { setBusy(''); await poster(id); return; }
      } else {
        await send('PUT', '/admin/matches', { id: match.id, home_team_id: form.home, away_team_id: form.away, date, venue: form.venue.trim() || null });
      }
      await onSaved(adding ? 'Fixture added.' : 'Fixture saved.');
      onClose();
    } catch (failure) {
      setError(`The fixture was not saved: ${String(failure.message).replace(/\.$/, '')}.`);
    } finally { setBusy(''); }
  };
  // Draw and upload the new fixture's poster; success is reported only once it is stored.
  const poster = async (id) => {
    setCreated(id); setBusy('poster'); setError('');
    try {
      await makeMatchPoster(id);
      await onSaved('Fixture added with its share poster.');
      onClose();
    } catch (failure) {
      setError(`The fixture is saved, but its poster was not made: ${String(failure.message).replace(/\.$/, '')}.`);
      setBusy('');
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${teamName(match.home)} vs ${teamName(match.away)}?`, body: 'The fixture and anything recorded on it are removed for good.', confirmLabel: 'Delete', danger: true }))) return;
    setBusy('delete'); setError('');
    try {
      await send('DELETE', `/admin/matches?id=${encodeURIComponent(match.id)}`);
      await onSaved('Fixture deleted.');
      onClose();
    } catch (failure) {
      setError(`The fixture was not deleted: ${String(failure.message).replace(/\.$/, '')}.`);
      setBusy('');
    }
  };
  return (
    <EditPanel open id="fixture" title={adding ? 'Add a fixture' : `${teamName(match.home)} vs ${teamName(match.away)}`} onClose={onClose} dirty={dirty} error={error}
      footer={<>
        {created
          ? <Button variant="primary" loading={busy === 'poster'} disabled={busy === 'poster'} onClick={() => poster(created)}>Try again</Button>
          : <Button variant="primary" type="submit" form="fixture-form" loading={busy === 'save' || busy === 'poster'} disabled={!dirty || Boolean(busy && busy !== 'save')}>{adding ? 'Add fixture' : 'Save'}</Button>}
        {created && <Button disabled={busy === 'poster'} onClick={async () => { await onSaved('Fixture added. It needs a poster.'); onClose(); }}>Close</Button>}
        {!adding && <Button variant="danger" className="ml-auto" loading={busy === 'delete'} disabled={Boolean(busy)} onClick={remove}>Delete</Button>}
      </>}>
      {busy === 'poster' && <p role="status" className="m-0 text-cell text-fg-secondary">Making the poster…</p>}
      <form id="fixture-form" onSubmit={save} className="grid gap-4" inert={created ? '' : undefined}>
        <Field label="Home team" value={form.home} onChange={(e) => set({ home: e.target.value })} options={options} />
        <Field label="Away team" value={form.away} onChange={(e) => set({ away: e.target.value })} options={options} />
        <Field label="Kickoff" type="datetime-local" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        <Field label="Venue" placeholder="Main turf" value={form.venue} onChange={(e) => set({ venue: e.target.value })} />
        {adding && (
          <div className="grid gap-3 border-t border-rule pt-4">
            <Switch checked={form.award} onChange={(e) => set({ award: e.target.checked })}>Award the result instead of playing it</Switch>
            {form.award && <>
              <Choices label="Who is awarded 3-0?" choices={[{ value: 'home', label: 'Home team' }, { value: 'away', label: 'Away team' }]} value={form.winner} onChange={(winner) => set({ winner })} />
              <Field label="Why" value={form.reason} onChange={(e) => set({ reason: e.target.value })} />
            </>}
          </div>
        )}
      </form>
      {!adding && (match.status === 'scheduled' || match.status === 'completed') && <PosterPanel matchId={match.id} onChanged={() => onSaved('')} />}
      {!adding && <CustomCover matchId={match.id} seasonId={season.id} />}
    </EditPanel>
  );
}

export default function Fixtures() {
  const { division, season } = useDashboardScope();
  const { status, matches, error, reload } = useSeasonMatches(season.id);
  const [teams, setTeams] = useState([]);
  const [open, setOpen] = useState(null); // 'new' or a match id
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    supabase.from('team_entries').select('team:teams(id, name)').eq('season_id', season.id).then(({ data }) => {
      if (live) setTeams((data ?? []).map((e) => e.team).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)));
    });
    return () => { live = false; };
  }, [season.id]);

  const sheet = open === 'new' ? { match: null } : matches.find((m) => m.id === open) ? { match: matches.find((m) => m.id === open) } : null;
  const saved = async (text) => { setNotice(text); await reload(); };
  return (
    <div className="grid min-w-0 gap-6">
      <Section title="Fixtures" action={<Button variant="primary" disabled={teams.length < 2} reason="A season needs two teams before it has fixtures." onClick={() => { setNotice(''); setOpen('new'); }}>Add a fixture</Button>}>
        {notice && <p role="status" className="m-0 text-cell text-accent">{notice}</p>}
        {status === 'ready' && <PosterBatch ids={matches.filter((m) => m.poster_needed).map((m) => m.id)} onDone={reload} />}
        {status === 'loading' ? <Skeleton shape="row" count={4} label="Loading fixtures" />
          : status === 'error' ? <ErrorState thing="the fixtures" problem={error} onRetry={reload} />
            : matches.length === 0 ? <EmptyState body={`${season.name} has no fixtures yet.`} /> : null}
      </Section>
      {status === 'ready' && byDay(matches).map(({ day, list }) => (
        <Section key={day} title={day}>
          <RowList label={day}>
            {list.map((m) => {
              const [text, tone] = STATUS[m.status] ?? [m.status, 'quiet'];
              return <Row key={m.id} title={`${teamName(m.home)} vs ${teamName(m.away)}`} label={`${teamName(m.home)} vs ${teamName(m.away)}, ${text}`}
                meta={[timeOf(m.date), m.venue].filter(Boolean).join(' · ')}
                aside={m.status === 'scheduled'
                  ? <span className="grid justify-items-end gap-1"><Badge tone={tone}>{text}</Badge><PosterNeeded match={m} /></span>
                  : `${m.home_score ?? 0}–${m.away_score ?? 0}`} onOpen={() => { setNotice(''); setOpen(m.id); }} />;
            })}
          </RowList>
        </Section>
      ))}
      {sheet && <FixtureSheet key={open} match={sheet.match} teams={teams} division={division} season={season} onClose={() => setOpen(null)} onSaved={saved} />}
    </div>
  );
}
