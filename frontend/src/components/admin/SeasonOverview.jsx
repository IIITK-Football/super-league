/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Where the dictator starts: what needs them in this season (each item leads to the part that deals with it), then the
// season itself in one list of facts. The season's details are edited in the panel, not on the page.
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { useToast } from '../ui/Toast';
import { useEffect, useState } from 'react';
import { staleClass, useStaleWhileLoading } from '../ui/useStaleWhileLoading';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { fetchApi } from '../../hooks/useApi';
import { fieldClass, fieldLabelClass, primaryClass, secondaryClass } from '../ui/controls';
import { Badge, EditPanel, Facts, PageHeader, RowList, Section, TaskRow, useConfirm } from './kit';
import { loadNeedsYou } from './needsYou';
import { Skeleton } from '../ui/states';
import { useDashboardScope } from './kit/scope';
import { SEASON_FORMATS, SEASON_STATUSES, validateSeason } from './seasonRules';
import { sectionPath, seasonPath as publicSeasonPath } from '../../lib/routes';

// 'Registration link only': not listed or readable anywhere, but the season's registration page (and its rules) open by link.
const VISIBILITY_OPTIONS = [{ value: 'public', label: 'Public' }, { value: 'registration', label: 'Registration link only' }, { value: 'hidden', label: 'Hidden' }];
const VISIBILITY_NAMES = { public: 'Public', registration: 'Registration link only', hidden: 'Hidden' };

const STATUS_NAMES = { planned: 'Planned', registration: 'Registration', active: 'Active', completed: 'Completed' };
const formatName = (value) => SEASON_FORMATS.find((f) => f.value === value)?.label ?? value;
const day = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null);

// The season's figures. Another season keeps the last figures on screen, dimmed, until its own arrive.
function useSeasonCounts(seasonId) {
  return useStaleWhileLoading(async () => {
    const count = (query) => query.then(({ count: n, error }) => (error ? null : n ?? 0));
    const [teams, matches, played, funnel] = await Promise.all([
      count(supabase.from('team_entries').select('id', { count: 'exact', head: true }).eq('season_id', seasonId)),
      count(supabase.from('matches').select('id', { count: 'exact', head: true }).eq('season_id', seasonId)),
      count(supabase.from('matches').select('id', { count: 'exact', head: true }).eq('season_id', seasonId).eq('status', 'completed')),
      fetchApi(`/admin/seasons/${seasonId}/registration/funnel`).then((r) => r.data).catch(() => null),
    ]);
    return { teams, matches, played, funnel };
  }, [seasonId]);
}

function SeasonEditor({ season, open, onClose, onSaved }) {
  const scope = useDashboardScope();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const start = { name: season.name, starts_on: season.starts_on ?? '', ends_on: season.ends_on ?? '', status: season.status, format: season.format, visibility: season.visibility };
  const [draft, setDraft] = useState(start);
  const [state, setState] = useState({ busy: false, error: '' });
  useEffect(() => { if (open) { setDraft(start); setState({ busy: false, error: '' }); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  const set = (key) => (event) => setDraft({ ...draft, [key]: event.target.value });

  const save = async (event) => {
    event.preventDefault();
    const invalid = validateSeason({ ...draft, slug: season.slug });
    if (invalid) { setState({ busy: false, error: invalid }); return; }
    setState({ busy: true, error: '' });
    try {
      await fetchApi(`/admin/seasons/${season.id}`, { method: 'PATCH', body: JSON.stringify({
        name: draft.name.trim(), status: draft.status, format: draft.format, starts_on: draft.starts_on || null, ends_on: draft.ends_on || null,
      }) });
      if (draft.visibility !== season.visibility) {
        await fetchApi(`/admin/seasons/${season.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: draft.visibility }) });
      }
      await onSaved();
      onClose();
      toast('Season saved.');
    } catch (failure) { setState({ busy: false, error: failure.message }); }
  };

  const archive = async () => {
    if (!(await confirm({ title: `Archive ${season.name}?`, body: 'It leaves the site and this dashboard. You can restore it from Divisions & seasons.', confirmLabel: 'Archive', danger: true }))) return;
    setState({ busy: true, error: '' });
    try {
      await fetchApi(`/admin/seasons/${season.id}`, { method: 'PATCH', body: JSON.stringify({ archived: true }) });
      await scope.reload();
      onClose();
      navigate(`/dictator/${scope.division.slug}`, { replace: true });
      toast(`${season.name} archived.`);
    } catch (failure) { setState({ busy: false, error: failure.message }); }
  };

  return (
    <EditPanel id="season-editor" open={open} title={`Edit ${season.name}`} onClose={onClose} dirty={dirty} error={state.error}
      footer={<>
        <Button variant="primary" type="submit" form="season-form" loading={state.busy} disabled={!dirty}>Save</Button>
        <button type="button" disabled={state.busy} onClick={archive} className={`${secondaryClass} ml-auto text-danger`}>Archive</button>
      </>}>
      <form id="season-form" onSubmit={save} className="grid grid-cols-1 gap-4">
        <label className={`grid gap-2 ${fieldLabelClass}`}>Name<input value={draft.name} onChange={set('name')} maxLength={80} className={`${fieldClass} normal-case`} /></label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={`grid gap-2 ${fieldLabelClass}`}>Starts<input type="date" value={draft.starts_on} onChange={set('starts_on')} className={fieldClass} /></label>
          <label className={`grid gap-2 ${fieldLabelClass}`}>Ends<input type="date" value={draft.ends_on} onChange={set('ends_on')} className={fieldClass} /></label>
        </div>
        <Field label="Status" value={draft.status} onChange={set('status')} options={SEASON_STATUSES.map((x) => ({ value: x, label: STATUS_NAMES[x] ?? x }))} />
        <Field label="Format" value={draft.format} onChange={set('format')} options={SEASON_FORMATS} />
        <Field label="Visibility" value={draft.visibility} onChange={set('visibility')} options={VISIBILITY_OPTIONS} />
      </form>
    </EditPanel>
  );
}

export default function SeasonOverview() {
  const scope = useDashboardScope();
  const { division, season } = scope;
  const load = useSeasonCounts(season.id);
  const needs = useStaleWhileLoading(() => loadNeedsYou(season, { season: (page) => scope.seasonPath(page), club: (page) => scope.clubPath(page) }), [season.id]);
  const counts = load.data;
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setNotice(''); setError(''); }, [season.id]);
  const saved = async () => { await scope.reload(); needs.reload?.(); };
  const makeCurrent = async () => {
    setError(''); setNotice('');
    try {
      await fetchApi(`/admin/seasons/${season.id}/current`, { method: 'POST' });
      await saved();
      setNotice(`${season.name} is now the current season.`);
    } catch (failure) { setError(failure.message); }
  };
  const f = counts?.funnel?.statuses;
  const dates = [day(season.starts_on), day(season.ends_on)].filter(Boolean).join(' – ');
  const canBeCurrent = !season.is_current && season.visibility === 'public';

  return (
    <div className="grid grid-cols-1 gap-8">
      <PageHeader title="Overview" meta={[division.name, formatName(season.format), season.is_current && 'Current season'].filter(Boolean).join(' · ')}
        action={<>
          {canBeCurrent && <button type="button" onClick={makeCurrent} className={secondaryClass}>Make current</button>}
          <button type="button" onClick={() => setEditing(true)} className={primaryClass}>Edit season</button>
        </>} />
      {(error || notice) && <p role={error ? 'alert' : 'status'} className={`m-0 rounded-input border p-3 text-cell ${error ? 'border-danger' : 'border-accent'}`}>{error || notice}</p>}

      <Section title="Needs you" className={staleClass(needs.refreshing)}>
        {needs.error ? <p role="alert" className="m-0 flex flex-wrap items-center gap-3 text-cell text-fg">What needs you could not load.
          <button type="button" className={secondaryClass} onClick={() => needs.reload?.()}>Try again</button></p>
          : !needs.data ? <Skeleton shape="row" count={3} label="Loading what needs you" />
            : needs.data.length ? <RowList label="Needs you">{needs.data.map((task) => <TaskRow key={task.key} {...task} />)}</RowList>
              : <p className="m-0 text-cell text-fg-secondary">Nothing needs you right now.</p>}
      </Section>

      <Section title="This season" className={staleClass(load.refreshing)}>
        <Facts items={[
          ['Status', <Badge key="s" tone={season.status === 'active' ? 'good' : 'plain'}>{STATUS_NAMES[season.status] ?? season.status}</Badge>],
          ['Dates', dates || 'Not set'],
          ['Teams', counts ? counts.teams ?? '—' : '…'],
          ['Matches', counts ? `${counts.played ?? 0} of ${counts.matches ?? 0} played` : '…'],
          ['Registered', counts ? f?.confirmed ?? 0 : '…'],
          ['Visibility', VISIBILITY_NAMES[season.visibility] ?? 'Hidden'],
          season.visibility === 'registration'
            ? ['Registration link', <a key="a" href={sectionPath(division.slug, season.slug, 'registration')} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">{window.location.origin}{sectionPath(division.slug, season.slug, 'registration')}</a>]
            : ['Address', <a key="a" href={publicSeasonPath(division.slug, season.slug)} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">{publicSeasonPath(division.slug, season.slug)}</a>],
        ]} />
      </Section>

      <SeasonEditor season={season} open={editing} onClose={() => setEditing(false)} onSaved={saved} />
    </div>
  );
}
