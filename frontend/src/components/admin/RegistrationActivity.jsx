/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Search } from 'lucide-react';
import { fetchApi } from '../../hooks/useApi';
import { Skeleton } from '../ui/states';
import { ghostButton, inputClass, labelClass, primaryButton } from './adminStyles';

const STATUS_FIGURES = [['started', 'Started'], ['confirmed', 'Confirmed'], ['review', 'In review'], ['refused', 'Refused'], ['withdrawn', 'Withdrawn']];
const STATUS_NAMES = { draft: 'Not sent', review: 'In review', confirmed: 'Confirmed', refused: 'Refused', withdrawn: 'Withdrawn' };
const KIND_NAMES = {
  legacy_match: 'Several earlier players share this email',
  played_before: 'Says they played before',
  roll_conflict: 'Roll number already on another account',
  correction: 'Asks to correct their roll number',
};
const when = (value) => (value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const sameFilter = (a, b) => a.kind === b.kind && a.value === b.value;
const query = (filter) => (filter.kind === 'all' ? '' : `?${filter.kind}=${encodeURIComponent(filter.value)}`);

function Figure({ label, value, on, onClick }) {
  return <button type="button" aria-pressed={on} onClick={onClick}
    className={`grid grid-cols-1 min-w-0 gap-1 rounded-card border p-3 text-left transition-colors ${on ? 'border-accent bg-surface-row-hover' : 'border-rule hover:bg-surface-row-hover'}`}>
    <span className="display text-card-title leading-none tabular-nums">{value}</span>
    <span className={labelClass}>{label}</span>
  </button>;
}

function Breakdown({ title, rows, filter, onFilter }) {
  if (!rows.length) return null;
  return <div className="grid grid-cols-1 gap-2">
    <h5 className={`m-0 ${labelClass}`}>{title}</h5>
    <ul className="m-0 grid grid-cols-1 list-none gap-1 p-0">{rows.map((row) => {
      const on = sameFilter(filter, row.filter);
      return <li key={row.key}><button type="button" aria-pressed={on} onClick={() => onFilter(on ? { kind: 'all' } : row.filter)}
        className={`flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-input border px-3 py-2 text-left text-sm ${on ? 'border-accent bg-surface-row-hover' : 'border-rule hover:bg-surface-row-hover'}`}>
        <span className="min-w-0 break-words">{row.label}</span>
        <span className="shrink-0 tabular-nums text-fg-secondary"><b className="text-fg">{row.started}</b> · {row.confirmed} confirmed</span>
      </button></li>;
    })}</ul>
  </div>;
}

function ApplicantList({ state, onRetry }) {
  if (state.loading) return <Skeleton shape="row" count={3} label="Loading applicants" />;
  if (state.error) return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger"><span>{state.error}</span><button type="button" className={ghostButton} onClick={onRetry}>Try again</button></div>;
  if (!state.rows.length) return <p className="m-0 text-sm text-fg-secondary">No applicants here.</p>;
  return <ul aria-label="Applicants" className="m-0 grid grid-cols-1 list-none gap-1 p-0">{state.rows.map((a) => <li key={a.id}
    className="grid grid-cols-1 gap-x-3 gap-y-1 rounded-input border border-rule px-3 py-2 text-sm sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
    <span className="min-w-0 truncate font-bold">{a.name || a.legal_name || 'No name yet'}</span>
    <span className="min-w-0 truncate text-fg-secondary">{a.roll_number || 'No roll number'}</span>
    <span className="min-w-0 truncate text-fg-secondary">{a.hostel_name || 'No hostel'}</span>
    <span className="text-fg-secondary sm:text-right"><b className="text-fg">{STATUS_NAMES[a.status]}</b>{a.submitted_at ? ` · ${when(a.submitted_at)}` : ''}</span>
  </li>)}</ul>;
}

function LinkSearch({ busy, onLink }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  const search = async (event) => {
    event.preventDefault();
    setError('');
    try { setFound((await fetchApi(`/admin/registration/players?q=${encodeURIComponent(q.trim())}`)).data || []); } catch (failure) { setError(failure.message); }
  };
  return <div className="grid grid-cols-1 gap-2">
    <form onSubmit={search} className="flex flex-wrap gap-2">
      <input aria-label="Find another player" placeholder="Find another player" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} className={`${inputClass} min-w-0 flex-[1_1_12rem]`} />
      <button type="submit" disabled={q.trim().length < 2} className={ghostButton}><Search size={13} /> Find</button>
    </form>
    {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}
    {found && !found.length && <p className="m-0 text-sm text-fg-secondary">No unlinked player by that name.</p>}
    {found?.length > 0 && <ul className="m-0 grid grid-cols-1 list-none gap-1 p-0">{found.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="min-w-0 break-words">{p.name}{p.place ? <span className="text-fg-secondary"> · {p.place}</span> : null}</span>
      <button type="button" disabled={busy} className={ghostButton} onClick={() => onLink(p)}>Link</button>
    </li>)}</ul>}
  </div>;
}

function RequestCard({ request, busy, onDecide }) {
  const a = request.applicant;
  const name = a?.name || a?.legal_name || request.current?.legal_name || request.email;
  const decide = (decision, player, confirmText) => { if (!confirmText || window.confirm(confirmText)) onDecide(request, decision, player); };
  return <li className="grid grid-cols-1 gap-3 rounded-card border border-rule p-3">
    <div className="grid grid-cols-1 gap-1">
      <h5 className="display m-0 text-base">{name}</h5>
      <p className="m-0 text-sm text-fg-secondary">{KIND_NAMES[request.kind]}</p>
    </div>
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
      {request.email && <><dt className="text-fg-secondary">Email</dt><dd className="m-0 min-w-0 break-all">{request.email}</dd></>}
      {request.kind === 'correction' ? <>
        <dt className="text-fg-secondary">Roll number</dt><dd className="m-0">{request.current?.roll_number || '—'} → <b>{request.details?.roll_number}</b></dd>
      </> : <>
        <dt className="text-fg-secondary">Roll number</dt><dd className="m-0">{a?.roll_number || '—'}</dd>
        {a?.hostel_name && <><dt className="text-fg-secondary">Hostel</dt><dd className="m-0">{a.hostel_name}</dd></>}
        {request.details?.team && <><dt className="text-fg-secondary">Played for</dt><dd className="m-0">{request.details.team}{request.details.season ? ` (${request.details.season})` : ''}</dd></>}
        <dt className="text-fg-secondary">Registered</dt><dd className="m-0">{when(a?.submitted_at)}</dd>
      </>}
    </dl>
    {request.kind === 'correction' ? <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} className={primaryButton} onClick={() => decide('approve')}>Approve</button>
      <button type="button" disabled={busy} className={ghostButton} onClick={() => decide('refuse', null, `Refuse ${name}'s correction?`)}>Refuse</button>
    </div> : <div className="grid grid-cols-1 gap-3">
      {request.candidates.length > 0 && <ul aria-label={`Players ${name} could be`} className="m-0 grid grid-cols-1 list-none gap-1 p-0">{request.candidates.map((p) => <li key={p.id}
        className="flex flex-wrap items-center justify-between gap-2 rounded-input border border-rule px-3 py-2 text-sm">
        <span className="min-w-0 break-words"><b>{p.name}</b>{p.place ? <span className="text-fg-secondary"> · {p.place}</span> : null}</span>
        <button type="button" disabled={busy} className={primaryButton} onClick={() => decide('link', p)}>Link</button>
      </li>)}</ul>}
      <LinkSearch busy={busy} onLink={(p) => decide('link', p, `Link ${name} to ${p.name}?`)} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={ghostButton} onClick={() => decide('new', null, `Give ${name} a new player? Use this only when no earlier player is theirs.`)}>New player</button>
        <button type="button" disabled={busy} className={ghostButton} onClick={() => decide('refuse', null, `Refuse ${name}'s registration?`)}>Refuse</button>
      </div>
    </div>}
  </li>;
}

const RESULTS = { link: (name, p) => `${name} is linked to ${p.name} and confirmed.`, new: (name) => `${name} has a new player and is confirmed.`,
  refuse: (name) => `${name} is refused.`, approve: (name) => `${name}'s roll number is corrected.` };

// The season's live registration: the funnel, the applicants each figure opens, and the exceptions a dictator resolves.
// Figures and lists come from the same view, so a figure always equals the list it opens.
export default function RegistrationActivity({ seasonId }) {
  const base = `/admin/seasons/${seasonId}/registration`;
  const [funnel, setFunnel] = useState(null);
  const [requests, setRequests] = useState([]);
  const [filter, setFilter] = useState({ kind: 'all' });
  const [list, setList] = useState({ loading: true, error: '', rows: [] });
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (which = filter) => {
    setList((s) => ({ ...s, loading: true, error: '' }));
    try {
      const [{ data: counts }, { data: listed }] = await Promise.all([fetchApi(`${base}/funnel`), fetchApi(`${base}/applications${query(which)}`)]);
      setFunnel(counts);
      setRequests(listed.requests || []);
      setList({ loading: false, error: '', rows: listed.applications || [] });
      setFailed('');
    } catch (failure) {
      setList({ loading: false, error: failure.message, rows: [] });
      setFailed(failure.message);
    }
  }, [base, filter]);
  useEffect(() => { load(filter); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = async (request, decision, player) => {
    const name = request.applicant?.name || request.applicant?.legal_name || request.current?.legal_name || request.email;
    setBusy(true); setMessage(''); setError('');
    try {
      await fetchApi(`/admin/registration/identity-requests/${request.id}`, { method: 'POST', body: JSON.stringify({ decision, ...(player ? { player: player.id } : {}) }) });
      setMessage(RESULTS[decision](name, player));
      await load(filter);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };

  if (!funnel && !failed) return <Skeleton shape="card" count={1} label="Loading applicants" />;
  if (!funnel) return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger"><span>{failed}</span><button type="button" className={ghostButton} onClick={() => load(filter)}>Try again</button></div>;

  const statusFilter = (key) => (key === 'started' ? { kind: 'all' } : { kind: 'status', value: key });
  const hostels = funnel.hostels.map((h) => ({ key: h.id ?? 'none', label: h.name ?? 'No hostel', started: h.started, confirmed: h.confirmed, filter: { kind: 'hostel', value: h.id ?? 'none' } }));
  const years = funnel.years.map((y) => ({ key: y.year ?? 'none', label: y.year ? `Joined ${y.year}` : 'Year unknown', started: y.started, confirmed: y.confirmed, filter: { kind: 'year', value: y.year ? String(y.year) : 'none' } }));

  return <div className="grid grid-cols-1 gap-6">
    <section aria-label="Applicants" className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="display m-0 text-base">Applicants</h4>
        <button type="button" className={ghostButton} disabled={list.loading} onClick={() => load(filter)}>
          {list.loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Refresh</button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{STATUS_FIGURES.map(([key, label]) => <Figure key={key} label={label} value={funnel.statuses[key]}
        on={sameFilter(filter, statusFilter(key))} onClick={() => setFilter(statusFilter(key))} />)}</div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Breakdown title="By hostel" rows={hostels} filter={filter} onFilter={setFilter} />
        <Breakdown title="By year" rows={years} filter={filter} onFilter={setFilter} />
      </div>
      <ApplicantList state={list} onRetry={() => load(filter)} />
    </section>

    <section aria-label="Review" className="grid grid-cols-1 gap-3">
      <h4 className="display m-0 text-base">Review{requests.length ? ` (${requests.length})` : ''}</h4>
      {error && <p role="alert" className="m-0 rounded-input border border-danger p-3 text-sm text-danger">{error}</p>}
      {message && <p role="status" className="m-0 rounded-input border border-accent p-3 text-sm text-fg">{message}</p>}
      {!requests.length ? <p className="m-0 text-sm text-fg-secondary">Nothing to review.</p>
        : <ul aria-label="Requests to review" className="m-0 grid grid-cols-1 list-none gap-3 p-0">{requests.map((r) => <RequestCard key={r.id} request={r} busy={busy} onDecide={decide} />)}</ul>}
    </section>
  </div>;
}
