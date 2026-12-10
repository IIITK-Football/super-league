/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Who has registered: the funnel's figures, each opening the applicants it counts (figures and lists come from one view,
// so they always agree), the hostel and year breakdowns, and each applicant's answers in the panel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchApi } from '../../../hooks/useApi';
import { Skeleton } from '../../ui/states';
import { secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { staleClass } from '../../ui/useStaleWhileLoading';
import { Badge, EditPanel, Facts, Figure, Row, RowList, Section } from '../kit';

const SHORT = 8;
const FIGURES = [['started', 'Started'], ['confirmed', 'Confirmed'], ['review', 'In review'], ['refused', 'Refused'], ['withdrawn', 'Withdrawn']];
export const STATUS = { draft: ['Not sent', 'quiet'], review: ['In review', 'plain'], confirmed: ['Confirmed', 'good'], refused: ['Refused', 'bad'], withdrawn: ['Withdrawn', 'quiet'] };
const FOOT = { left: 'Left', right: 'Right', both: 'Both' };
export const when = (value) => (value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const same = (a, b) => a.kind === b.kind && a.value === b.value;
const query = (filter) => (filter.kind === 'all' ? '' : `?${filter.kind}=${encodeURIComponent(filter.value)}`);

function Breakdown({ title, rows, filter, onFilter }) {
  if (!rows.length) return null;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      <h3 className="m-0 text-label font-bold uppercase text-fg-secondary">{title}</h3>
      <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0">
        {rows.map((row) => {
          const on = same(filter, row.filter);
          return (
            <li key={row.key}>
              <button type="button" aria-pressed={on} onClick={() => onFilter(on ? { kind: 'all' } : row.filter)}
                className={cn('flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-input border px-3 py-2 text-left text-cell transition-colors duration-(--duration-fast)',
                  on ? 'border-accent bg-surface-row-hover' : 'border-rule hover:bg-surface-row-hover')}>
                <span className="min-w-0 break-words">{row.label}</span>
                <span className="shrink-0 tabular-nums text-fg-secondary"><b className="text-fg">{row.started}</b> · {row.confirmed} confirmed</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ApplicantPanel({ applicant, questions, onClose }) {
  if (!applicant) return <EditPanel open={false} title="" onClose={onClose} />;
  const custom = Object.entries(applicant.custom ?? {});
  const questionLabel = (id) => questions.find((q) => q.id === id)?.label ?? id.replace(/_/g, ' ');
  const [status, tone] = STATUS[applicant.status] ?? [applicant.status, 'plain'];
  return (
    <EditPanel id="applicant" open title={applicant.name || applicant.legal_name || 'Applicant'} onClose={onClose}>
      <Badge tone={tone}>{status}</Badge>
      <Facts items={[
        ['Legal name', applicant.legal_name],
        ['Roll number', applicant.roll_number],
        ['Mobile', applicant.phone],
        ['Hostel', applicant.hostel_name],
        ['Position', applicant.positions?.join(', ')],
        ['Foot', FOOT[applicant.foot] ?? applicant.foot],
        ['Jersey', applicant.jersey],
        ['Registered', applicant.submitted_at ? when(applicant.submitted_at) : 'Not sent'],
        applicant.refusal_reason && ['Refused because', applicant.refusal_reason],
        applicant.played_before && ['Played before', [applicant.played_before.team, applicant.played_before.season].filter(Boolean).join(', ') || 'Claimed an earlier player'],
        ...custom.map(([id, value]) => [questionLabel(id), Array.isArray(value) ? value.join(', ') : String(value)]),
      ]} />
    </EditPanel>
  );
}

export function Applicants({ season, questions = [], refreshKey, teamingPath }) {
  const base = `/admin/seasons/${season.id}/registration`;
  const [funnel, setFunnel] = useState(null);
  const [filter, setFilter] = useState({ kind: 'all' });
  const [list, setList] = useState({ loading: true, error: '', rows: [] });
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const ticket = useRef(0);
  const load = useCallback(async (which) => {
    const mine = ++ticket.current; // a slower answer for an earlier season or filter is dropped
    setList((s) => ({ ...s, loading: true, error: '' }));
    try {
      const [{ data: counts }, { data: listed }] = await Promise.all([fetchApi(`${base}/funnel`), fetchApi(`${base}/applications${query(which)}`)]);
      if (mine !== ticket.current) return;
      setFunnel(counts);
      setList({ loading: false, error: '', rows: listed.applications || [] });
    } catch (failure) { if (mine === ticket.current) setList({ loading: false, error: failure.message, rows: [] }); }
  }, [base]);
  useEffect(() => { load(filter); }, [filter, refreshKey, base]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another season starts from everyone, with the list short again.
  useEffect(() => { setFilter({ kind: 'all' }); setAll(false); }, [base]);

  if (!funnel && list.loading) return <Skeleton shape="table" label="Loading applicants" />;
  if (!funnel) return <div role="alert" className="flex flex-wrap items-center gap-3 text-cell text-fg"><span>{list.error}</span><button type="button" className={secondaryClass} onClick={() => load(filter)}>Try again</button></div>;

  const statusFilter = (key) => (key === 'started' ? { kind: 'all' } : { kind: 'status', value: key });
  const hostels = funnel.hostels.map((h) => ({ key: h.id ?? 'none', label: h.name ?? 'No hostel', started: h.started, confirmed: h.confirmed, filter: { kind: 'hostel', value: h.id ?? 'none' } }));
  const years = funnel.years.map((y) => ({ key: y.year ?? 'none', label: y.year ? `Joined ${y.year}` : 'Year unknown', started: y.started, confirmed: y.confirmed, filter: { kind: 'year', value: y.year ? String(y.year) : 'none' } }));

  const shown = all ? list.rows : list.rows.slice(0, SHORT);
  return (
    <div className={cn('grid grid-cols-1 gap-8', staleClass(list.loading))} aria-busy={list.loading || undefined}>
      <div className="grid grid-cols-1 gap-6">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 laptop:grid-cols-5">
          {FIGURES.map(([key, label]) => <div key={key} className={key === 'started' ? 'col-span-2 grid sm:col-span-1' : 'grid'}><Figure label={label} value={funnel.statuses[key]} on={same(filter, statusFilter(key))} onClick={() => setFilter(statusFilter(key))} /></div>)}
        </div>
        {funnel.teaming && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {['placed', 'unplaced'].map((value) => (
            <Figure key={value} label={value === 'placed' ? 'Placed' : 'Unplaced'} value={funnel.teaming[value]}
              on={same(filter, { kind: 'placement', value })} onClick={() => setFilter({ kind: 'placement', value })} />
          ))}
          <Figure label={`Teams under ${funnel.teaming.squad_min}`} value={funnel.teaming.under_min}
            to={`${teamingPath}?under=1`} />
        </div>}
        {(hostels.length > 0 || years.length > 0) && (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <Breakdown title="By hostel" rows={hostels} filter={filter} onFilter={setFilter} />
            <Breakdown title="By year" rows={years} filter={filter} onFilter={setFilter} />
          </div>
        )}
        <Section title={filter.kind === 'all' ? 'Everyone' : 'Matching'} label="List"
          action={<button type="button" className={secondaryClass} disabled={list.loading} onClick={() => load(filter)}><RefreshCw aria-hidden="true" className={cn('size-4', list.loading && 'motion-safe:animate-spin')} /> Refresh</button>}>
          {list.error ? <p role="alert" className="m-0 text-cell text-danger">{list.error}</p>
            : list.loading && !list.rows.length ? <Skeleton shape="row" count={4} label="Loading applicants" />
              : !list.rows.length ? <p className="m-0 text-cell text-fg-secondary">No applicants here.</p> : (<>
                <RowList label="Applicants">
                  {shown.map((a) => {
                    const [status, tone] = STATUS[a.status] ?? [a.status, 'plain'];
                    return <Row key={a.id} title={a.name || a.legal_name || 'No name yet'}
                      meta={[a.roll_number, a.hostel_name, a.submitted_at && when(a.submitted_at)].filter(Boolean).join(' · ') || null}
                      aside={<Badge tone={tone}>{status}</Badge>} onOpen={() => setOpen(a)} />;
                  })}
                </RowList>
                {list.rows.length > SHORT && (
                  <button type="button" onClick={() => setAll(!all)} className={cn(secondaryClass, 'justify-self-start')}>
                    {all ? 'Show fewer' : `Show all ${list.rows.length}`}</button>
                )}
              </>)}
        </Section>
      </div>
      <ApplicantPanel applicant={open} questions={questions} onClose={() => setOpen(null)} />
    </div>
  );
}
