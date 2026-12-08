/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Field, Skeleton } from '../../components/ui';
import { fieldClass, fieldLabelClass } from '../../components/ui/controls';
import { Badge, ConfirmProvider, EditPanel, useConfirm } from '../../components/admin/kit';
import { useStaleWhileLoading } from '../../components/ui/useStaleWhileLoading';
import { Menu } from '../../components/ui/Menu';

const STATUS = {
  pending: ['Awaiting a decision', 'plain'],
  approved: ['Approved', 'good'],
  rejected: ['Declined', 'bad'],
  needs_review: ['Needs review', 'plain'],
};

const empty = { choice: 'new', name: '', shortName: '', statement: '' };
const fields = (request) => request ? {
  choice: request.team_id ?? 'new',
  name: request.new_name ?? '',
  shortName: request.new_short_name ?? '',
  statement: request.statement ?? '',
} : empty;

function Application({ endpoint, open, enabled }) {
  const load = useStaleWhileLoading(async () => (await fetchApi(endpoint)).data, [endpoint]);
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(empty);
  const [working, setWorking] = useState('');
  const [failure, setFailure] = useState('');
  const request = load.data?.request;
  const canApply = open && load.data?.captain_applications;
  const canEdit = canApply && (!request || request.status === 'pending');
  const canWithdraw = request && ['pending', 'needs_review'].includes(request.status);

  const run = async (method, body) => {
    setWorking(method);
    setFailure('');
    try {
      await fetchApi(endpoint, { method, ...(body && { body: JSON.stringify(body) }) });
      await load.reload();
      setEditing(false);
    } catch (error) {
      setFailure(error.message);
    } finally {
      setWorking('');
    }
  };
  const submit = (event) => {
    event.preventDefault();
    const body = draft.choice === 'new'
      ? { new_name: draft.name.trim(), new_short_name: draft.shortName.trim().toUpperCase() }
      : { team_id: draft.choice };
    run('POST', { ...body, statement: draft.statement.trim() || null });
  };
  const withdraw = async () => {
    if (await confirm({ title: 'Withdraw your captain application?', body: 'Your player registration stays confirmed.', confirmLabel: 'Withdraw', danger: true })) {
      await run('DELETE');
    }
  };

  if (!enabled && !request) return null;
  if (load.error && !load.data) return (
    <div role="alert" className="grid justify-items-start gap-2 text-cell">
      <span>{load.error}</span><Button onClick={load.reload}>Retry captain applications</Button>
    </div>
  );
  if (!load.data) return <Skeleton shape="row" count={1} label="Loading captain applications" />;
  if (!request && !canApply) return null;

  const status = STATUS[request?.status];
  return (
    <section aria-label="Captain application" className="grid min-w-0 justify-items-start gap-3 border-t border-rule pt-4">
      {request && (
        <div className="grid gap-1">
          <h2 className="m-0 break-words text-name font-semibold">{request.team?.name ?? request.new_name}</h2>
          {status && <Badge tone={status[1]}>{status[0]}</Badge>}
          {request.reason && <p className="m-0 break-words text-cell text-fg-secondary">{request.reason}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {canEdit && <Button onClick={() => { setDraft(fields(request)); setFailure(''); setEditing(true); }}>
          {request ? 'Edit captain application' : 'I want to captain'}
        </Button>}
        {canWithdraw && <Button loading={working === 'DELETE'} onClick={withdraw}>Withdraw captain application</Button>}
      </div>
      {(failure || load.error) && !editing && <p role="alert" className="m-0 text-cell text-danger">{failure || load.error}</p>}
      <EditPanel open={editing} id="captain-application" title="Apply to captain" onClose={() => setEditing(false)}
        dirty={JSON.stringify(fields(request)) !== JSON.stringify(draft)} error={failure}
        footer={<Button variant="primary" type="submit" form="captain-application-form" loading={working === 'POST'}>Send application</Button>}>
        <form id="captain-application-form" onSubmit={submit} className="grid gap-4">
          <div className="grid justify-items-start gap-2">
            <span className={fieldLabelClass}>Team</span>
            <Menu label="Team" value={draft.choice} onChange={(choice) => setDraft({ ...draft, choice })}
              options={[{ value: 'new', label: 'Start a new team' }, ...load.data.choices.map((team) => ({ value: team.team_id, label: team.name }))]} />
          </div>
          {draft.choice === 'new' && <>
            <Field label="Team name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required minLength={2} maxLength={60} />
            <Field label="Short name" value={draft.shortName} onChange={(event) => setDraft({ ...draft, shortName: event.target.value })} required pattern="[A-Za-z0-9]{2,5}" maxLength={5} />
          </>}
          <label className={`grid gap-2 ${fieldLabelClass}`}>Why do you want to captain? (optional)
            <textarea value={draft.statement} onChange={(event) => setDraft({ ...draft, statement: event.target.value })} maxLength={1000} rows={4} className={`${fieldClass} py-3`} />
          </label>
        </form>
      </EditPanel>
    </section>
  );
}

export function CaptainApplication(props) {
  return <ConfirmProvider><Application {...props} /></ConfirmProvider>;
}
