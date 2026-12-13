/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// What only a dictator can settle: who an applicant really is. Each open request is a row; the panel shows what they
// said, the players they could be, and the decision (link, new player, refuse, or approve a correction).
import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { fetchApi } from '../../../hooks/useApi';
import { Skeleton } from '../../ui/states';
import { useToast } from '../../ui/Toast';
import { fieldClass, primaryClass, secondaryClass } from '../../ui/controls';
import { Badge, EditPanel, Facts, Row, RowList, useConfirm } from '../kit';
import { when } from './Applicants';

const KIND = {
  legacy_match: 'Several earlier players share this email',
  played_before: 'Says they played before',
  roll_conflict: 'Roll number already on another account',
  correction: 'Asks to correct their roll number',
};
const nameOf = (r) => r.applicant?.name || r.applicant?.legal_name || r.current?.legal_name || r.email;

function LinkSearch({ busy, onLink }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  const search = async (event) => {
    event.preventDefault();
    setError('');
    try { setFound((await fetchApi(`/admin/registration/players?q=${encodeURIComponent(q.trim())}`)).data || []); } catch (failure) { setError(failure.message); }
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <form onSubmit={search} className="flex flex-wrap gap-2">
        <input aria-label="Find another player" placeholder="Find another player" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} className={`${fieldClass} min-w-0 flex-[1_1_12rem] normal-case`} />
        <button type="submit" disabled={q.trim().length < 2} className={secondaryClass}><Search aria-hidden="true" className="size-4" /> Find</button>
      </form>
      {error && <p role="alert" className="m-0 text-cell text-danger">{error}</p>}
      {found && !found.length && <p className="m-0 text-cell text-fg-secondary">No unlinked player by that name.</p>}
      {found?.length > 0 && <RowList label="Players found">{found.map((p) => (
        <Row key={p.id} title={p.name} meta={p.place} aside="Link" label={`Link ${p.name}`} disabled={busy} onOpen={() => onLink(p)} />
      ))}</RowList>}
    </div>
  );
}

function RequestPanel({ request, busy, error, onDecide, onClose }) {
  if (!request) return <EditPanel open={false} title="" onClose={onClose} />;
  const a = request.applicant;
  const correction = request.kind === 'correction';
  const matchBeforeRegistration = request.details?.pre_registration;
  return (
    <EditPanel id="review-request" open title={nameOf(request)} onClose={onClose} error={error}
      footer={correction ? <>
        <button type="button" disabled={busy} className={primaryClass} onClick={() => onDecide(request, 'approve')}>Approve</button>
        <button type="button" disabled={busy} className={`${secondaryClass} ml-auto text-danger`} onClick={() => onDecide(request, 'refuse')}>Refuse</button>
      </> : <>
        {!matchBeforeRegistration && <button type="button" disabled={busy} className={secondaryClass} onClick={() => onDecide(request, 'new')}>New player</button>}
        <button type="button" disabled={busy} className={`${secondaryClass} ml-auto text-danger`} onClick={() => onDecide(request, 'refuse')}>Refuse</button>
      </>}>
      <p className="m-0 text-cell text-fg-muted">{KIND[request.kind]}</p>
      <Facts items={correction ? [
        ['Email', request.email],
        ['Roll number', <span key="r">{request.current?.roll_number || '—'} → <b>{request.details?.roll_number}</b></span>],
        ['Asked', when(request.created_at)],
      ] : [
        ['Email', request.email],
        ['Legal name', a?.legal_name],
        ['Roll number', a?.roll_number],
        ['Hostel', a?.hostel_name],
        request.details?.team && ['Played for', [request.details.team, request.details.season].filter(Boolean).join(', ')],
        matchBeforeRegistration ? ['Match requested', when(request.created_at)] : ['Registered', when(a?.submitted_at)],
      ]} />
      {!correction && <>
        {request.candidates.length > 0 && (
          <div className="grid grid-cols-1 gap-2">
            <h3 className="m-0 text-label font-bold uppercase text-fg-secondary">Could be</h3>
            <RowList label={`Players ${nameOf(request)} could be`}>{request.candidates.map((p) => (
              <Row key={p.id} title={p.name} meta={p.place} aside="Link" label={`Link ${p.name}`} disabled={busy} onOpen={() => onDecide(request, 'link', p)} />
            ))}</RowList>
          </div>
        )}
        <LinkSearch busy={busy} onLink={(p) => onDecide(request, 'link', p)} />
      </>}
    </EditPanel>
  );
}

const RESULTS = { link: (name, p) => `${name} is linked to ${p.name} and confirmed.`, new: (name) => `${name} has a new player and is confirmed.`,
  refuse: (name) => `${name} is refused.`, approve: (name) => `${name}'s roll number is corrected.` };
const ASK = {
  link: (name, p) => ({ title: `Link ${name} to ${p.name}?`, confirmLabel: 'Link' }),
  new: (name) => ({ title: `Give ${name} a new player?`, body: 'Only when no earlier player is theirs.', confirmLabel: 'New player' }),
  refuse: (name) => ({ title: `Refuse ${name}?`, confirmLabel: 'Refuse', danger: true }),
};

export function Review({ season, onChanged }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [requests, setRequests] = useState(null);
  const [failed, setFailed] = useState('');
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [panelError, setPanelError] = useState('');
  const load = useCallback(async () => {
    try { setRequests((await fetchApi(`/admin/seasons/${season.id}/registration/applications?status=review`)).data.requests || []); setFailed(''); }
    catch (failure) { setFailed(failure.message); }
  }, [season.id]);
  useEffect(() => { load(); }, [load]);

  const decide = async (request, decision, player) => {
    const name = nameOf(request);
    if (ASK[decision] && !(await confirm(ASK[decision](name, player)))) return;
    setBusy(true); setPanelError('');
    try {
      await fetchApi(`/admin/registration/identity-requests/${request.id}`, { method: 'POST', body: JSON.stringify({ decision, ...(player ? { player: player.id } : {}) }) });
      setOpen(null);
      toast(request.details?.pre_registration && decision === 'link'
        ? `${name} is linked to ${player.name} and can continue registration.`
        : RESULTS[decision](name, player));
      await load();
      onChanged?.();
    } catch (failure) { setPanelError(failure.message); } finally { setBusy(false); }
  };

  if (failed && !requests) return <div role="alert" className="flex flex-wrap items-center gap-3 text-cell"><span>{failed}</span><button type="button" className={secondaryClass} onClick={load}>Try again</button></div>;
  if (!requests) return <Skeleton shape="row" count={3} label="Loading requests" />;
  return (
    <div className="grid grid-cols-1 gap-4">
      {!requests.length ? <p className="m-0 text-cell text-fg-secondary">Nothing to review.</p> : (
        <RowList label="Requests to review">
          {requests.map((r) => <Row key={r.id} title={nameOf(r)} meta={[KIND[r.kind], r.applicant?.roll_number].filter(Boolean).join(' · ')}
            aside={<Badge tone="plain">{r.kind === 'correction' ? 'Correction' : 'Identity'}</Badge>} onOpen={() => { setPanelError(''); setOpen(r); }} />)}
        </RowList>
      )}
      <RequestPanel request={open} busy={busy} error={panelError} onDecide={decide} onClose={() => setOpen(null)} />
    </div>
  );
}
