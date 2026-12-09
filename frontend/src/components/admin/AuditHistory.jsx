import { useEffect, useRef, useState } from 'react';
import { History, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Skeleton } from '../ui/states';

// Dictator view of the append-only audit history: who changed what, when, in which table, with a safe summary of
// the change. Reads go straight to the Data API; row level security returns rows to dictators only, so anyone else
// sees an empty history. Nothing here can change the history.

export const AUDITED_TABLES = [
  { value: 'divisions', label: 'Divisions' },
  { value: 'seasons', label: 'Seasons' },
  { value: 'season_sections', label: 'Season sections' },
  { value: 'section_types', label: 'Section types' },
  { value: 'team_entries', label: 'Teams in seasons' },
  { value: 'user_roles', label: 'Roles' },
  { value: 'signin_access_rules', label: 'Sign-in access' },
  { value: 'captain_assignments', label: 'Captain assignments' },
  { value: 'scorer_assignments', label: 'Scorer assignments' },
  { value: 'team_registrations', label: 'Captains (earlier registrations)' },
  { value: 'matches', label: 'Matches' },
  { value: 'goals', label: 'Goals' },
  { value: 'season_exports', label: 'Exports' },
  { value: 'players', label: 'Players' },
  { value: 'roster_memberships', label: 'Rosters' },
  { value: 'player_link_keys', label: 'Player account matching (no addresses shown)' },
  { value: 'player_private_details', label: 'Player contacts (before accounts)' },
];
export const PAGE_SIZE = 50;
const tableLabel = (name) => AUDITED_TABLES.find((t) => t.value === name)?.label ?? name;

const show = (value) => {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

// One line per changed field: "field: from → to" for an update; the recorded values for an insert or delete.
export function summarize(entry) {
  const changes = entry.changes || {};
  const keys = Object.keys(changes).sort();
  if (entry.action === 'update') {
    return keys.map((k) => (changes[k]?.changed && !('from' in changes[k])
      ? `${k}: changed (private)`
      : `${k}: ${show(changes[k]?.from)} → ${show(changes[k]?.to)}`));
  }
  return keys.filter((k) => changes[k] !== null).map((k) => `${k}: ${show(changes[k])}`);
}

// A person is shown by the label from audit_actors (name, else email, else "Deleted or unavailable account"), never by
// a raw id; until the labels arrive, or if they could not be loaded, a neutral placeholder stands in.
export const UNKNOWN_ACCOUNT = 'Unknown account';
export function describeActor(entry, labels) {
  if (entry.actor_id) return labels[entry.actor_id] || UNKNOWN_ACCOUNT;
  if (entry.actor_role === 'service_role') return 'Server';
  if (entry.actor_role === 'auto-link') return 'Automatic link (email verified)';
  return `System (${entry.actor_role})`;
}

const inputClass = 'w-full rounded-input border border-rule bg-surface-input px-3 py-2 text-sm text-fg outline-none focus:border-accent';
const labelClass = 'text-note display tracking-normal text-fg-secondary';
const ghostButton = 'flex items-center gap-1 rounded-input border border-rule px-3 py-2 text-note display tracking-wider text-fg-muted hover:bg-surface-row-hover disabled:opacity-40';

// `only` shows one table's history without the filters, for a page that keeps its own record.
export default function AuditHistory({ only }) {
  const [table, setTable] = useState(only ?? '');
  const [actor, setActor] = useState('');
  // Everyone in the whole history (not only the loaded page), from the dictator-only audit_actors function.
  const [actors, setActors] = useState([]);
  const [actorsState, setActorsState] = useState('loading');
  const [entries, setEntries] = useState([]);
  const [labels, setLabels] = useState({});
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  // Each load is numbered; only the newest one may update the list, so a slow answer for an old filter is dropped.
  const latestLoad = useRef(0);

  const load = async ({ append = false } = {}) => {
    setLoading(true);
    setError('');
    const from = append ? entries.length : 0;
    let query = supabase.from('audit_log')
      .select('id, occurred_at, actor_id, actor_role, action, table_name, record_id, changes')
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (table) query = query.eq('table_name', table);
    if (actor) query = query.eq('actor_id', actor);
    const request = ++latestLoad.current;
    const { data, error: err } = await query;
    if (request !== latestLoad.current) return;
    if (err) {
      setError(err.message || 'Could not load the audit history.');
      setLoading(false);
      return;
    }
    const rows = data || [];
    const next = append ? [...entries, ...rows] : rows;
    setEntries(next);
    setMore(rows.length === PAGE_SIZE);
    if (request === latestLoad.current) setLoading(false);
  };

  const loadActors = async () => {
    setActorsState('loading');
    const { data, error: err } = await supabase.rpc('audit_actors');
    if (err) { setActorsState('error'); return; }
    const list = data || [];
    setActors(list);
    setLabels(Object.fromEntries(list.map((a) => [a.actor_id, a.label])));
    setActorsState('ready');
  };
  useEffect(() => { loadActors(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Someone new since the people list was loaded (for example after Refresh): reload the list, once per person.
  const askedFor = useRef(new Set());
  useEffect(() => {
    if (actorsState !== 'ready') return;
    const missing = entries.map((e) => e.actor_id).filter((id) => id && !labels[id] && !askedFor.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => askedFor.current.add(id));
    loadActors();
  }, [entries, labels, actorsState]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [table, actor]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className={only ? 'space-y-4' : 'space-y-6 p-6'}>
    {!only && <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="sr-only"><History size={20} /> Audit history</h2>
        <p className="mt-1 text-xs uppercase tracking-normal text-fg-secondary">Who changed configuration, roles, captain and scorer assignments, matches and rosters, and when. The history cannot be edited.</p>
      </div>
      <button type="button" onClick={() => load()} disabled={loading} className={ghostButton}><RefreshCw size={13} /> Refresh</button>
    </div>}

    {!only && <div className="grid gap-3 rounded-card border border-rule bg-surface-card p-5 md:grid-cols-2">
      <label className={labelClass}>Table
        <select aria-label="Table" value={table} onChange={(e) => setTable(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
          <option value="">All tables</option>
          {AUDITED_TABLES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </label>
      <label className={labelClass}>Changed by
        <select aria-busy={actorsState === 'loading'} aria-label="Changed by" value={actor} onChange={(e) => setActor(e.target.value)} disabled={actorsState !== 'ready'} className={`${inputClass} mt-1 normal-case tracking-normal`}>
          <option value="">{actorsState === 'loading' ? '' : 'Anyone'}</option>
          {actors.map((a) => <option key={a.actor_id} value={a.actor_id}>{a.label}</option>)}
        </select>
        {actorsState === 'error' && <span role="status" className="mt-1 block normal-case tracking-normal text-accent">The people list could not be loaded, so the history cannot be filtered by person. <button type="button" onClick={loadActors} className="underline">Try again</button></span>}
      </label>
    </div>}

    {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-sm text-danger">{error}</p>}

    {loading && !entries.length ? <Skeleton shape="row" count={5} label="Loading the audit history" /> : !entries.length && !error
      ? <p className="text-fg-secondary">No changes recorded{table || actor ? ' for this filter' : ''} yet.</p>
      : <ol aria-label="Audit entries" className="space-y-2">{entries.map((e) => <li key={e.id} className="rounded-card border border-rule bg-surface-card p-3 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <time dateTime={e.occurred_at} className="text-xs tabular-nums text-fg-secondary">{new Date(e.occurred_at).toLocaleString()}</time>
          <span className="font-bold">{describeActor(e, labels)}</span>
          <span className="rounded-full border border-rule px-2 py-0.5 text-note display tracking-normal text-fg-muted">{e.action}</span>
          <span className="text-fg-muted">{tableLabel(e.table_name)}</span>
          {e.record_id && <span className="font-mono text-note text-fg-secondary">{e.record_id}</span>}
        </div>
        <ul className="mt-1 space-y-0.5 font-mono text-xs text-fg-secondary">{summarize(e).map((line) => <li key={line}>{line}</li>)}</ul>
      </li>)}</ol>}

    {more && <button type="button" onClick={() => load({ append: true })} disabled={loading} className={ghostButton}>
      {loading ? <Loader2 size={13} className="animate-spin" /> : null} Show older changes
    </button>}
  </div>;
}
