/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Taking a season's data out: pick what to export (and, for registrations, who), see how many rows that is, download it
// as a spreadsheet or JSON file; below, the integrity report of the same season, each finding opening the records it
// names. The count comes from the same filters the download uses, so they always agree.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { API_BASE_URL } from '../../../lib/api';
import { fetchApi } from '../../../hooks/useApi';
import { Skeleton } from '../../ui/states';
import { Menu } from '../../ui/Menu';
import { Choices } from '../../ui/Choices';
import { primaryClass, secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { Badge, EditPanel, Notice, Row, RowList, Section } from '../kit';

const KINDS = [
  { value: 'registrations', label: 'Registrations' },
  { value: 'rosters', label: 'Team rosters' },
  { value: 'results', label: 'Match results' },
  { value: 'events', label: 'Goals and cards' },
  { value: 'stats', label: 'Player statistics' },
];
const WHO = [
  { value: '', label: 'Everyone' },
  { value: 'status=confirmed', label: 'Confirmed' },
  { value: 'status=review', label: 'In review' },
  { value: 'status=refused', label: 'Refused' },
  { value: 'status=withdrawn', label: 'Withdrawn' },
  { value: 'status=draft', label: 'Not sent' },
  { value: 'placement=unplaced', label: 'Confirmed, no team' },
];
const FORMATS = [{ value: 'csv', label: 'Spreadsheet' }, { value: 'json', label: 'JSON' }];

async function download(path, filename) {
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(`${API_BASE_URL}${path}`, { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.message || `The export failed (${response.status}).`);
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Report({ season }) {
  const [state, setState] = useState({ loading: true, error: '', findings: [] });
  const [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try { setState({ loading: false, error: '', findings: (await fetchApi(`/admin/seasons/${season.id}/exports`)).data?.findings ?? [] }); } catch (failure) { setState({ loading: false, error: failure.message, findings: [] }); }
  }, [season.id]);
  useEffect(() => { load(); }, [load]);
  const refresh = <button type="button" className={secondaryClass} disabled={state.loading} onClick={load}><RefreshCw aria-hidden="true" className={cn('size-4', state.loading && 'motion-safe:animate-spin')} /> Check again</button>;
  return (
    <Section title="Checks" label="Integrity checks" action={refresh}>
      {state.error ? <p role="alert" className="m-0 text-cell text-danger">{state.error}</p>
        : state.loading && !state.findings.length ? <Skeleton shape="row" count={3} label="Checking the season" />
          : !state.findings.length ? <Notice>Nothing to fix. Registrations, teams, matches and goals agree.</Notice> : (
            <RowList label="Findings">
              {state.findings.map((f) => (
                <Row key={f.code} title={f.title} meta={f.severity === 'problem' ? 'Needs fixing' : 'Worth a look'}
                  aside={<Badge tone={f.severity === 'problem' ? 'bad' : 'quiet'}>{f.total}</Badge>} label={`${f.title}: ${f.total}`} onOpen={() => setOpen(f)} />
              ))}
            </RowList>
          )}
      {open ? (
        <EditPanel id="finding" open title={open.title} onClose={() => setOpen(null)}>
          <p className="m-0 text-cell text-fg-secondary">{open.explain}</p>
          <RowList label="Affected">{open.records.map((r) => <Row key={r.id} title={r.label} />)}</RowList>
          {open.total > open.records.length && <p className="m-0 text-note text-fg-secondary">Showing {open.records.length} of {open.total}.</p>}
        </EditPanel>
      ) : <EditPanel open={false} title="" onClose={() => {}} />}
    </Section>
  );
}

export function Exports({ season }) {
  const [kind, setKind] = useState('registrations');
  const [who, setWho] = useState('');
  const [format, setFormat] = useState('csv');
  const [count, setCount] = useState({ loading: true, value: null, error: '' });
  const [run, setRun] = useState({ busy: false, done: '', error: '' });
  const ticket = useRef(0);
  const filter = kind === 'registrations' ? who : '';
  const path = `/admin/seasons/${season.id}/exports/${kind}`;
  useEffect(() => { setRun({ busy: false, done: '', error: '' }); }, [kind, who, format, season.id]);
  useEffect(() => {
    const mine = ++ticket.current;
    setCount({ loading: true, value: null, error: '' });
    fetchApi(`${path}?format=count${filter ? `&${filter}` : ''}`)
      .then((r) => { if (mine === ticket.current) setCount({ loading: false, value: r.data.count, error: '' }); })
      .catch((failure) => { if (mine === ticket.current) setCount({ loading: false, value: null, error: failure.message }); });
  }, [path, filter]);

  const go = async () => {
    setRun({ busy: true, done: '', error: '' });
    try {
      await download(`${path}?format=${format}${filter ? `&${filter}` : ''}`, `${kind}.${format}`);
      setRun({ busy: false, done: `Downloaded ${count.value ?? ''} rows.`.replace('  ', ' '), error: '' });
    } catch (failure) { setRun({ busy: false, done: '', error: failure.message }); }
  };

  return (
    <div className="grid grid-cols-1 gap-8">
      <Section title="Download" label="Download">
        <div className="grid grid-cols-1 gap-4 sm:max-w-md">
          <div className="grid gap-1"><span className="text-label font-bold uppercase text-fg-secondary">What</span>
            <Menu label="What to export" options={KINDS} value={kind} onChange={setKind} /></div>
          {kind === 'registrations' && (
            <div className="grid gap-1"><span className="text-label font-bold uppercase text-fg-secondary">Who</span>
              <Menu label="Who to export" options={WHO} value={who} onChange={setWho} /></div>
          )}
          <Choices label="Format" choices={FORMATS} value={format} onChange={setFormat} required />
          <p aria-live="polite" className="m-0 text-cell text-fg-secondary">
            {count.error ? <span className="text-danger">{count.error}</span>
              : count.loading ? 'Counting…' : <><b className="text-fg tabular-nums">{count.value}</b> {count.value === 1 ? 'row' : 'rows'} match.</>}
          </p>
          <div><button type="button" className={primaryClass} disabled={run.busy || count.loading || Boolean(count.error)} onClick={go}>
            <Download aria-hidden="true" className="size-4" /> {run.busy ? 'Preparing…' : 'Download'}</button></div>
          <Notice tone={run.error ? 'bad' : 'good'}>{run.error || run.done}</Notice>
          {kind === 'registrations' && <p className="m-0 text-note text-fg-secondary">Includes mobile numbers and each applicant&apos;s answers. Keep the file private.</p>}
        </div>
      </Section>
      <Report season={season} />
    </div>
  );
}
