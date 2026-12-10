/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { fetchApi } from '../../../hooks/useApi';
import { Button, ErrorState, Skeleton } from '../../ui';
import { fieldClass, fieldLabelClass } from '../../ui/controls';
import { useStaleWhileLoading } from '../../ui/useStaleWhileLoading';
import { Badge, EditPanel, Facts, Notice, PageHeader, Row, RowList } from '../kit';

const STATUS = {
  pending: ['Pending', 'plain'],
  approved: ['Approved', 'good'],
  rejected: ['Declined', 'bad'],
  needs_review: ['Needs review', 'plain'],
  refused: ['Could not approve', 'bad'],
  not_found: ['Unavailable', 'quiet'],
};
const eligible = (request) => ['pending', 'needs_review'].includes(request.status);
const applicantName = ({ applicant }) => applicant.name || applicant.legal_name || 'Applicant';

export function CaptainApplications({ season }) {
  const endpoint = `/admin/seasons/${season.id}/registration/captains`;
  const load = useStaleWhileLoading(async () => (await fetchApi(endpoint)).data, [endpoint]);
  const [selected, setSelected] = useState([]);
  const [opened, setOpened] = useState(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState({});
  const rows = load.data ?? [];
  const active = rows.find((row) => row.id === opened);
  const ids = selected.filter((id) => rows.some((row) => row.id === id && eligible(row)));

  const toggle = (id) => setSelected((current) => current.includes(id) ? current.filter((key) => key !== id) : [...current, id]);
  const decide = async (action) => {
    setWorking(action);
    setError('');
    try {
      const body = action === 'reject' ? { ids, reason: reason.trim() || null } : { ids };
      const { data } = await fetchApi(`${endpoint}/${action}`, { method: 'POST', body: JSON.stringify(body) });
      setResult((prior) => ({ ...prior, ...Object.fromEntries(data.map((outcome) => [outcome.id, outcome])) }));
      setSelected([]);
      setRejecting(false);
      setReason('');
      await load.reload();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setWorking('');
    }
  };

  return (
    <div className="grid gap-5">
      <PageHeader title="Captains" />
      {load.error && <ErrorState problem={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton shape="row" count={4} label="Loading captain applications" />}
      {load.data && !rows.length && <p className="m-0 text-cell text-fg-secondary">No captain applications yet.</p>}
      {rows.length > 0 && <RowList label="Captain applications">
        {rows.map((row) => {
          const outcome = result[row.id];
          const [status, tone] = STATUS[outcome?.status ?? row.status];
          const name = applicantName(row);
          return <Row key={row.id}
            title={<label className="flex min-h-target items-center gap-3">
              {eligible(row) && <input type="checkbox" aria-label={`Select ${name}`} checked={ids.includes(row.id)}
                disabled={Boolean(working) || (ids.length >= 200 && !ids.includes(row.id))}
                onChange={() => toggle(row.id)} className="size-5 shrink-0 accent-(--color-accent)" />}
              <span className="min-w-0 break-words">{name}</span>
            </label>}
            meta={<span>{row.team.name}{row.team.new && ' · New team'}<br /><Badge tone={tone}>{status}</Badge>
              {(outcome?.reason || row.reason) && <span className="block">{outcome?.reason || row.reason}</span>}
            </span>}
            aside={<Button aria-label={`Review ${name}`} onClick={() => setOpened(row.id)}>Review</Button>} />;
        })}
      </RowList>}
      {ids.length > 0 && <div className="sticky bottom-0 grid justify-items-start gap-3 border-t border-rule bg-surface-page py-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        {error && !rejecting && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className="text-note text-fg-secondary">{ids.length} selected</span>
          <Button variant="primary" loading={working === 'approve'} disabled={working === 'reject'} onClick={() => decide('approve')}>Approve selected</Button>
          <Button disabled={Boolean(working)} onClick={() => { setError(''); setRejecting(true); }}>Decline selected</Button>
        </div>
      </div>}
      {active && <EditPanel open title={applicantName(active)} onClose={() => setOpened(null)}>
        <Facts items={[
          ['Team', active.team.name],
          ['Application', active.applicant.application_status],
          ['Statement', active.statement],
        ]} />
        <section className="grid gap-2">
          <h3 className={`m-0 ${fieldLabelClass}`}>Playing history</h3>
          {active.history.length ? <RowList label="Playing history">{active.history.map((past, index) => <Row key={`${past.team}-${past.season}-${index}`}
            title={past.team} meta={[past.division, past.season, past.captained && 'Captain'].filter(Boolean).join(' · ')} />)}</RowList>
            : <p className="m-0 text-cell text-fg-secondary">No earlier seasons.</p>}
        </section>
      </EditPanel>}
      <EditPanel open={rejecting} title="Decline captain applications" error={error} onClose={() => { setRejecting(false); setReason(''); }}
        footer={<Button variant="danger" disabled={!ids.length} loading={working === 'reject'} onClick={() => decide('reject')}>Decline {ids.length} selected</Button>}>
        <label className={`grid gap-2 ${fieldLabelClass}`}>Reason (optional)
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={4} className={`${fieldClass} py-3`} />
        </label>
      </EditPanel>
    </div>
  );
}
