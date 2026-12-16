import { useEffect, useRef, useState } from 'react';
import { Archive, Check, Layers, Loader2, Plus, RotateCcw, Save, Star, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchApi } from '../../hooks/useApi';
import DivisionLogo from './DivisionLogo';
import { ghostButton, inputClass, labelClass, primaryButton } from './adminStyles';
import { Skeleton } from '../ui/states';
import { Switch } from '../ui/Switch';
import { Field } from '../ui/Field';
import { Menu } from '../ui/Menu';
import { useConfirm } from './kit';
import { useScopeReload } from './kit/scope';
import { SECTION_PAGES } from '../../lib/routes';
import { SEASON_FORMATS, SEASON_STATUSES, validateSeason } from './seasonRules';

export { SEASON_FORMATS, SEASON_STATUSES, validateSeason };

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const blankDivision = () => ({ slug: '', name: '', short_name: '', primary_color: '' });
const blankSeason = () => ({ slug: '', name: '', starts_on: '', ends_on: '', format: 'league' });

export function validateDivision(d) {
  if (!d.name.trim()) return 'Enter a division name.';
  if (!SLUG.test(d.slug)) return 'The slug may use lowercase letters, numbers and single hyphens (for example "inter").';
  if ([d.primary_color, d.secondary_color].some((value) => value && !HEX.test(value))) return 'The colour must look like #1a2b3c.';
  return '';
}

export function parseSettings(text) {
  if (!text.trim()) return { value: {} };
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Settings must be a JSON object, for example {"placement": "top"}.' };
    return { value };
  } catch {
    return { error: 'Settings are not valid JSON.' };
  }
}

export function describeError(error) {
  if (!error) return '';
  if (error.code === '42501' || error.status === 403) return 'Only a dictator can change divisions, seasons and sections.';
  // The Worker answers a unique violation with 409 'That already exists.'; the direct database read keeps the code.
  if (error.code === '23505' || error.message === 'That already exists.') return 'That slug is already used here. Choose another one.';
  if (error.code === '23503') return 'This record already has data, so it cannot be deleted. Archive it instead.';
  return error.message || 'Something went wrong. Try again.';
}

const badge = (text, tone = 'zinc') => <span className={`rounded-full border px-2 py-0.5 text-note display tracking-normal ${tone === 'lime' ? 'border-accent text-accent' : tone === 'red' ? 'border-danger text-danger' : 'border-rule text-fg-secondary'}`}>{text}</span>;

export default function ManageDivisions() {
  const confirm = useConfirm();
  const reloadScope = useScopeReload();
  const [divisions, setDivisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [newDivision, setNewDivision] = useState(blankDivision);
  const [selectedDivisionId, setSelectedDivisionId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [seasons, setSeasons] = useState([]);
  const [seasonsLoading, setSeasonsLoading] = useState(false);
  const [newSeason, setNewSeason] = useState(blankSeason);
  const [selectedSeasonId, setSelectedSeasonId] = useState(null);
  const [sections, setSections] = useState([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const seasonLoad = useRef(0);
  const sectionLoad = useRef(0);
  const selectedDivision = divisions.find(({ id }) => id === selectedDivisionId);
  const selectedSeason = seasons.find(({ id }) => id === selectedSeasonId);

  const report = (err, success) => {
    if (err) { setMessage(''); setError(describeError(err)); return false; }
    setError(''); setMessage(success); return true;
  };

  const loadDivisions = async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from('divisions')
      .select('id, slug, name, short_name, visibility, archived_at, logo_url, primary_color, secondary_color, sort_order')
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true });
    if (loadError) setError(describeError(loadError));
    setDivisions((data || []).map((d) => ({ ...d, savedSlug: d.slug })));
    setLoading(false);
  };

  const loadSeasons = async (divisionId) => {
    const request = ++seasonLoad.current;
    setSeasonsLoading(true);
    const { data, error: loadError } = await supabase
      .from('seasons')
      .select('id, slug, name, starts_on, ends_on, status, format, is_current, visibility, archived_at, sort_order')
      .eq('division_id', divisionId)
      .order('sort_order', { ascending: true })
      .order('slug', { ascending: false });
    if (request !== seasonLoad.current) return;
    if (loadError) setError(describeError(loadError));
    setSeasons(data || []);
    setSeasonsLoading(false);
  };

  const loadSections = async (seasonId) => {
    const request = ++sectionLoad.current;
    setSectionsLoading(true);
    const [types, rows] = await Promise.all([
      supabase.from('section_types').select('key, label, description, default_enabled, default_sort_order').order('default_sort_order', { ascending: true }),
      supabase.from('season_sections').select('section_key, label, enabled, nav_visible, sort_order, settings, requires_login').eq('season_id', seasonId),
    ]);
    if (request !== sectionLoad.current) return;
    if (types.error || rows.error) {
      setError(describeError(types.error || rows.error));
      setSections([]);
      setSectionsLoading(false);
      return;
    }
    const byKey = new Map((rows.data || []).map((r) => [r.section_key, r]));
    setSections((types.data || []).map((t) => {
      const row = byKey.get(t.key);
      return {
        key: t.key,
        label: t.label,
        customLabel: row?.label || '',
        description: t.description,
        saved: Boolean(row),
        enabled: row ? row.enabled : t.default_enabled,
        nav_visible: row ? row.nav_visible : t.default_enabled,
        requires_login: row?.requires_login ?? ['stats', 'fantasy'].includes(t.key),
        sort_order: row ? row.sort_order : t.default_sort_order,
        settingsText: row && Object.keys(row.settings || {}).length ? JSON.stringify(row.settings) : '',
      };
    }).sort((a, b) => a.sort_order - b.sort_order || a.key.localeCompare(b.key)));
    setSectionsLoading(false);
  };

  useEffect(() => { loadDivisions(); }, []);

  const chooseDivision = (division) => {
    setSelectedDivisionId(division.id);
    setSelectedSeasonId(null);
    sectionLoad.current += 1;
    setSeasons([]);
    setSections([]);
    setNewSeason(blankSeason());
    loadSeasons(division.id);
  };

  const chooseSeason = (season) => {
    setSelectedSeasonId(season.id);
    setSections([]);
    loadSections(season.id);
  };

  const write = async (action, path, method, body, success, reload) => {
    setBusy(action);
    try {
      await fetchApi(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      report(null, success);
      await reload?.();
    } catch (failure) {
      report(failure);
    } finally {
      setBusy('');
    }
  };

  const createDivision = (event) => {
    event.preventDefault();
    const invalid = validateDivision(newDivision);
    if (invalid) return report(new Error(invalid));
    const { slug, name, short_name, primary_color } = newDivision;
    return write('create-division', '/admin/divisions', 'POST', {
      slug, name: name.trim(), short_name: short_name.trim() || null, primary_color: primary_color || null,
    }, `Division "${name.trim()}" created.`, () => {
      setNewDivision(blankDivision());
      return loadDivisions();
    });
  };

  const changeDivision = (id, field, value) => setDivisions((list) => list.map((d) => (d.id === id ? { ...d, [field]: value } : d)));
  const patchDivision = (division, body, message) => write(
    `division-${division.id}`, `/admin/divisions/${division.id}`, 'PATCH', body, message, loadDivisions,
  );

  const saveDivision = async (division) => {
    const invalid = validateDivision(division);
    if (invalid) return report(new Error(invalid));
    // The logo has its own section (an upload), so saving the details never touches it.
    const { slug, savedSlug, name, short_name, primary_color, secondary_color } = division;
    const moved = slug !== savedSlug;
    if (moved && !(await confirm({
      title: `Move ${name.trim()} to /${slug}?`,
      body: `Its pages move to the new address. Links already shared with /${savedSlug} stop working.`,
      confirmLabel: 'Change address',
    }))) return;
    return write(`division-${division.id}`, `/admin/divisions/${division.id}`, 'PATCH', {
      ...(moved ? { slug } : {}), name: name.trim(), short_name: short_name?.trim() || null,
      primary_color: primary_color || null, secondary_color: secondary_color || null,
    }, moved ? `Division "${name.trim()}" saved. Its address is now /${slug}.` : `Division "${name.trim()}" saved.`,
    async () => { await loadDivisions(); await reloadScope(); });
  };

  const deleteDivision = async (division) => {
    if (!(await confirm({ title: `Delete the division "${division.name}"?`, body: 'This only works while it has no seasons.', confirmLabel: 'Delete', danger: true }))) return;
    return write(`division-${division.id}`, `/admin/divisions/${division.id}`, 'DELETE', undefined,
      `Division "${division.name}" deleted.`, () => {
        if (selectedDivision?.id === division.id) {
          setSelectedDivisionId(null);
          setSeasons([]);
          setSelectedSeasonId(null);
        }
        return loadDivisions();
      });
  };

  const reloadSeasons = () => loadSeasons(selectedDivision.id);

  const createSeason = (event) => {
    event.preventDefault();
    const invalid = validateSeason(newSeason);
    if (invalid) return report(new Error(invalid));
    const { slug, name, starts_on, ends_on, format } = newSeason;
    return write('create-season', '/admin/seasons', 'POST', {
      division_id: selectedDivision.id, slug, name: name.trim(), starts_on: starts_on || null, ends_on: ends_on || null, format,
    }, `Season "${name.trim()}" created with the default sections.`, () => {
      setNewSeason(blankSeason());
      return reloadSeasons();
    });
  };

  const changeSeason = (id, field, value) => setSeasons((list) => list.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
  const patchSeason = (season, body, message) => write(
    `season-${season.id}`, `/admin/seasons/${season.id}`, 'PATCH', body, message, reloadSeasons,
  );

  const saveSeason = (season) => {
    const invalid = validateSeason(season);
    if (invalid) return report(new Error(invalid));
    return patchSeason(season, {
      name: season.name.trim(), status: season.status, format: season.format,
      starts_on: season.starts_on || null, ends_on: season.ends_on || null,
    }, `Season "${season.name.trim()}" saved.`);
  };

  const makeCurrent = (season) => write(`season-${season.id}`, `/admin/seasons/${season.id}/current`, 'POST', undefined,
    `"${season.name}" is now the current season of ${selectedDivision.name}.`, reloadSeasons);

  const move = (items, index, offset) => {
    const ordered = [...items];
    [ordered[index], ordered[index + offset]] = [ordered[index + offset], ordered[index]];
    return ordered;
  };

  const reorder = (type, items, index, offset) => {
    const ids = move(items, index, offset).map(({ id }) => id);
    const body = type === 'seasons' ? { ids, division_id: selectedDivision.id } : { ids };
    return write('reorder', `/admin/${type}/order`, 'PUT', body, 'Order saved.',
      type === 'seasons' ? reloadSeasons : loadDivisions);
  };

  const orderButtons = (name, index, length, onMove) => (
    <>
      <button type="button" aria-label={`Move ${name} up`} className={ghostButton} disabled={!!busy || index === 0} onClick={() => onMove(-1)}>↑</button>
      <button type="button" aria-label={`Move ${name} down`} className={ghostButton} disabled={!!busy || index === length - 1} onClick={() => onMove(1)}>↓</button>
    </>
  );

  const lifecycleButtons = (record, patch) => {
    if (record.archived_at) {
      return <button type="button" disabled={!!busy} onClick={() => patch(record, { archived: false }, `"${record.name}" restored.`)} className={ghostButton}><RotateCcw size={13} /> Restore</button>;
    }
    const next = record.visibility === 'public' ? 'hidden' : 'public';
    return <>
      <button type="button" disabled={!!busy} onClick={() => patch(record, { visibility: next }, `"${record.name}" is now ${next}.`)} className={ghostButton}>{next === 'public' ? 'Publish' : 'Hide'}</button>
      {record.visibility !== 'registration' && <button type="button" disabled={!!busy} onClick={() => patch(record, { visibility: 'registration' }, `"${record.name}" is now reachable by its registration link only.`)} className={ghostButton}>Registration link only</button>}
      <button type="button" disabled={!!busy} onClick={() => patch(record, { archived: true }, `"${record.name}" archived.`)} className={ghostButton}><Archive size={13} /> Archive</button>
    </>;
  };

  const stateBadge = (row) => row.archived_at ? badge('Archived', 'red') : badge(row.visibility === 'public' ? 'Public' : row.visibility === 'registration' ? 'Registration link only' : 'Hidden');
  const changeSection = (key, field, value) => setSections((list) => list.map((s) => (s.key === key ? { ...s, [field]: value } : s)));

  const saveSections = () => {
    const rows = [];
    for (const section of sections) {
      const settings = parseSettings(section.settingsText);
      if (settings.error) return report(new Error(`${section.label}: ${settings.error}`));
      rows.push({ section_key: section.key, label: section.customLabel.trim() || null,
        enabled: section.enabled, nav_visible: section.nav_visible, requires_login: section.requires_login, settings: settings.value });
    }
    return write('save-sections', `/admin/seasons/${selectedSeason.id}/sections`, 'PUT', { sections: rows },
      `Sections saved for ${selectedSeason.name}.`, () => loadSections(selectedSeason.id));
  };

  // Render ----------------------------------------------------------------------------------------------------

  return <div className="space-y-6 p-6">
    <div>
      <h2 className="sr-only"><Layers size={20} /> Divisions &amp; seasons</h2>
      <p className="mt-1 text-xs uppercase tracking-normal text-fg-secondary">Create divisions, run their seasons and choose which sections each season shows</p>
    </div>

    {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-sm text-danger">{error}</p>}
    {message && <p role="status" className="rounded-input border border-accent bg-surface-card p-3 text-sm text-fg">{message}</p>}

    <form onSubmit={createDivision} aria-label="New division" className="grid gap-3 rounded-card border border-rule bg-surface-card p-5 lg:grid-cols-[1.3fr_1fr_1fr_140px_120px_auto] lg:items-end">
      <label className={labelClass}>Division name<input value={newDivision.name} onChange={(e) => setNewDivision({ ...newDivision, name: e.target.value })} placeholder="Inter" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className={labelClass}>Slug<input value={newDivision.slug} onChange={(e) => setNewDivision({ ...newDivision, slug: e.target.value.trim().toLowerCase() })} placeholder="inter" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className={labelClass}>Short name<input value={newDivision.short_name} onChange={(e) => setNewDivision({ ...newDivision, short_name: e.target.value })} placeholder="Optional" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className={labelClass}>Colour<input value={newDivision.primary_color} onChange={(e) => setNewDivision({ ...newDivision, primary_color: e.target.value })} placeholder="#d9ff4a" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <button type="submit" disabled={!!busy} className={primaryButton}>{busy === 'create-division' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add division</button>
    </form>

    {loading && !divisions.length ? <Skeleton shape="card" count={3} label="Loading divisions" /> : !divisions.length
      ? <p className="text-fg-secondary">No divisions yet. Add the first one above.</p>
      : <ul aria-label="Divisions" className="space-y-3">{divisions.map((d, index) => (d.archived_at && !showArchived && selectedDivision?.id !== d.id) ? null : <li key={d.id} className={`grid grid-cols-[minmax(0,1fr)] gap-3 rounded-card border p-4 ${selectedDivision?.id === d.id ? 'border-accent bg-surface-card' : 'border-rule bg-surface-card'}`}>
        <div className="flex flex-wrap items-center gap-2">{stateBadge(d)}</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_120px_180px] lg:items-end">
          <label className={labelClass}>Name<input aria-label={`Name of ${d.savedSlug}`} value={d.name} onChange={(e) => changeDivision(d.id, 'name', e.target.value)} className={`${inputClass} mt-1 font-bold normal-case tracking-normal`} /></label>
          <label className={labelClass}>Slug
            <span className="mt-1 flex items-center rounded-input border border-surface-input bg-surface-input focus-within:border-accent">
              <span aria-hidden="true" className="pl-4 text-base font-normal text-fg-secondary">/</span>
              <input aria-label={`Slug of ${d.savedSlug}`} value={d.slug} onChange={(e) => changeDivision(d.id, 'slug', e.target.value.trim().toLowerCase())} className="min-h-[48px] min-w-0 flex-1 bg-transparent pl-1 pr-4 text-base font-normal normal-case tracking-normal text-fg outline-none" />
            </span>
          </label>
          <label className={labelClass}>Short name<input aria-label={`Short name of ${d.savedSlug}`} value={d.short_name || ''} maxLength={20} onChange={(e) => changeDivision(d.id, 'short_name', e.target.value)} placeholder="Optional" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={labelClass}>Colour
            <span className="mt-1 flex items-center gap-2">
              {/* No colour shows as an empty swatch with a slash, never as black; the native picker sits on top of it. */}
              <span className="relative grid h-[50px] w-14 shrink-0 place-items-center overflow-hidden rounded-input border border-surface-input bg-surface-input focus-within:border-accent">
                {HEX.test(d.primary_color || '')
                  ? <span aria-hidden="true" className="size-8 rounded-[4px]" style={{ background: d.primary_color }} />
                  : <span aria-hidden="true" className="h-px w-9 -rotate-45 bg-fg-muted" />}
                <input type="color" aria-label={`Pick the colour of ${d.savedSlug}`} value={HEX.test(d.primary_color || '') ? d.primary_color : '#000000'} onChange={(e) => changeDivision(d.id, 'primary_color', e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
              </span>
              <input aria-label={`Colour of ${d.savedSlug}`} value={d.primary_color || ''} onChange={(e) => changeDivision(d.id, 'primary_color', e.target.value.trim())} placeholder="None" className={`${inputClass} min-w-0 flex-1 normal-case tracking-normal`} />
            </span>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => saveDivision(d)} disabled={!!busy} className={ghostButton}><Save size={13} /> Save</button>
          <button type="button" onClick={() => chooseDivision(d)} disabled={!!busy} className={ghostButton}><Layers size={13} /> Seasons</button>
          {lifecycleButtons(d, patchDivision)}
          {orderButtons(d.name, index, divisions.length, (offset) => reorder('divisions', divisions, index, offset))}
          <button type="button" onClick={() => deleteDivision(d)} disabled={!!busy} aria-label={`Delete ${d.name}`} className="rounded-input border border-danger px-3 py-2 text-danger disabled:opacity-40"><Trash2 size={13} /></button>
        </div>
      </li>)}</ul>}

    {divisions.some((d) => d.archived_at) && (
      <button type="button" onClick={() => setShowArchived((was) => !was)} aria-expanded={showArchived} className={ghostButton}>
        {showArchived ? 'Hide archived divisions' : `Show ${divisions.filter((d) => d.archived_at).length} archived divisions`}
      </button>
    )}

    {selectedDivision && <DivisionLogo division={selectedDivision} onChanged={loadDivisions} />}

    {selectedDivision && <section aria-label={`Seasons of ${selectedDivision.name}`} className="space-y-4 rounded-card border border-rule bg-surface-card p-5">
      <h3 className="display m-0 text-card-title">Seasons of {selectedDivision.name}</h3>
      <form onSubmit={createSeason} aria-label="New season" className="grid gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-4">
        <label className={labelClass}>Season name<input value={newSeason.name} onChange={(e) => setNewSeason({ ...newSeason, name: e.target.value })} placeholder="2026–27" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={labelClass}>Season slug<input value={newSeason.slug} onChange={(e) => setNewSeason({ ...newSeason, slug: e.target.value.trim().toLowerCase() })} placeholder="2026-27" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={labelClass}>Starts<input type="date" value={newSeason.starts_on} onChange={(e) => setNewSeason({ ...newSeason, starts_on: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>Ends<input type="date" value={newSeason.ends_on} onChange={(e) => setNewSeason({ ...newSeason, ends_on: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <Field label="Format" value={newSeason.format} onChange={(e) => setNewSeason({ ...newSeason, format: e.target.value })} options={SEASON_FORMATS} />
        <button type="submit" disabled={!!busy} className={primaryButton}>{busy === 'create-season' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add season</button>
      </form>

      {seasonsLoading && !seasons.length ? <Skeleton shape="row" count={3} label="Loading seasons" /> : !seasons.length
        ? <p className="text-fg-secondary">No seasons yet. Add the first season of {selectedDivision.name} above.</p>
        : <ul aria-label="Seasons" className="space-y-2">{seasons.map((s, index) => <li key={s.id} className={`grid grid-cols-[minmax(0,1fr)] gap-2 rounded-card border p-3 xl:grid-cols-[1fr_160px_160px_150px_170px] xl:items-center ${selectedSeason?.id === s.id ? 'border-accent' : 'border-rule bg-surface-card'}`}>
          <div className="space-y-1">
            <input aria-label={`Name of season ${s.slug}`} value={s.name} onChange={(e) => changeSeason(s.id, 'name', e.target.value)} className={`${inputClass} font-bold`} />
            <div className="flex flex-wrap gap-2">{s.is_current && badge('Current', 'lime')} {stateBadge(s)}</div>
          </div>
          <input aria-label={`Start of season ${s.slug}`} type="date" value={s.starts_on || ''} onChange={(e) => changeSeason(s.id, 'starts_on', e.target.value)} className={inputClass} />
          <input aria-label={`End of season ${s.slug}`} type="date" value={s.ends_on || ''} onChange={(e) => changeSeason(s.id, 'ends_on', e.target.value)} className={inputClass} />
          <Menu label={`Status of season ${s.slug}`} value={s.status} onChange={(v) => changeSeason(s.id, 'status', v)} className="w-full" options={SEASON_STATUSES.map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))} />
          <Menu label={`Format of season ${s.slug}`} value={s.format} onChange={(v) => changeSeason(s.id, 'format', v)} className="w-full" options={SEASON_FORMATS} />
          <div className="flex flex-wrap gap-2 xl:col-span-full">
            <button type="button" onClick={() => saveSeason(s)} disabled={!!busy} className={ghostButton}><Save size={13} /> Save</button>
            <button type="button" onClick={() => chooseSeason(s)} disabled={!!busy} className={ghostButton}><Layers size={13} /> Sections</button>
            {!s.is_current && !s.archived_at && s.visibility === 'public' && <button type="button" onClick={() => makeCurrent(s)} disabled={!!busy} className={ghostButton}><Star size={13} /> Make current</button>}
            {lifecycleButtons(s, patchSeason)}
            {orderButtons(s.name, index, seasons.length, (offset) => reorder('seasons', seasons, index, offset))}
          </div>
        </li>)}</ul>}
    </section>}

    {selectedSeason && <section aria-label={`Sections of ${selectedSeason.name}`} className="space-y-3 rounded-card border border-rule bg-surface-card p-5">
      <h3 className="display m-0 text-card-title">Sections of {selectedDivision?.name} {selectedSeason.name}</h3>
      {sectionsLoading && !sections.length ? <Skeleton shape="row" count={3} label="Loading sections" /> : !sections.length
        ? <p className="text-fg-secondary">No section types are defined.</p>
        : <ul aria-label="Sections" className="space-y-2">{sections.map((sec, index) => <li key={sec.key} className="grid gap-2 rounded-card border border-rule bg-surface-card p-3 xl:grid-cols-[1.25fr_auto_auto_auto_90px_1fr] xl:items-center">
          <div><label className={labelClass}>{sec.label} label<input value={sec.customLabel} placeholder={sec.label} maxLength={40} onChange={(e) => changeSection(sec.key, 'customLabel', e.target.value)} className={inputClass} /></label><p className="text-note text-fg-secondary">{sec.description}{!sec.saved && ' · default, not saved yet'}</p></div>
          <Switch checked={sec.enabled} onChange={(e) => changeSection(sec.key, 'enabled', e.target.checked)} aria-label={`${sec.label} enabled`}>Enabled</Switch>
          <Switch checked={sec.nav_visible} onChange={(e) => changeSection(sec.key, 'nav_visible', e.target.checked)} aria-label={`${sec.label} in navigation`}>In navigation</Switch>
          {SECTION_PAGES[sec.key] && <Switch checked={sec.requires_login} onChange={(e) => changeSection(sec.key, 'requires_login', e.target.checked)} aria-label={`${sec.label} requires sign-in`}>Require sign-in</Switch>}
          <div className="flex gap-1">{orderButtons(sec.label, index, sections.length, (offset) => setSections(move(sections, index, offset)))}</div>
          <input aria-label={`${sec.label} settings`} value={sec.settingsText} onChange={(e) => changeSection(sec.key, 'settingsText', e.target.value)} placeholder='Settings JSON, e.g. {"placement": "top"}' className={`${inputClass} font-mono text-xs`} />
        </li>)}</ul>}
      <button type="button" onClick={saveSections} disabled={!!busy || !sections.length || sectionsLoading} className={primaryButton}>
        <Check size={13} /> Save sections
      </button>
    </section>}

  </div>;
}
