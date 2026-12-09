import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Field } from '../ui';
import { EmptyState, ErrorState, Skeleton } from '../ui/states';
import { Badge, EditPanel, Facts, Notice, PageHeader, Row, RowList, useConfirm } from './kit';

const endpoint = '/admin/partner-keys';
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

export default function PartnerFeed() {
  const [keys, setKeys] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [panel, setPanel] = useState(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const confirm = useConfirm();

  useEffect(() => {
    const controller = new AbortController();
    fetchApi(endpoint, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setKeys(data);
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, [reload]);

  const open = next => {
    setProblem('');
    setNotice('');
    setLabel('');
    setPanel(next);
  };

  const issue = async () => {
    if (busy || !label.trim()) return;
    setBusy(true);
    setProblem('');
    try {
      const { data: { key, ...metadata } } = await fetchApi(endpoint, {
        method: 'POST', body: JSON.stringify({ label }),
      });
      setKeys(current => [metadata, ...current]);
      setPanel({ kind: 'issued', key });
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    const entry = panel.entry;
    if (busy || !(await confirm({
      title: `Revoke the key for ${entry.label}?`,
      body: 'The partner will lose access immediately.', confirmLabel: 'Revoke key', danger: true,
    }))) return;
    setBusy(true);
    setProblem('');
    try {
      const { data } = await fetchApi(`${endpoint}/${entry.id}`, { method: 'DELETE' });
      setKeys(current => current.map(key => key.id === data.id ? data : key));
      setPanel(null);
      setNotice('Key revoked.');
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(panel.key);
      setNotice('Key copied.');
      setProblem('');
    } catch {
      setProblem('Select the key and copy it manually.');
    }
  };

  const close = () => { if (!busy) open(null); };
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Partner feed" meta="Give other websites access to public fixtures, results and standings."
        action={keys && <Button variant="primary" onClick={() => open({ kind: 'new' })}>Issue key</Button>} />
      {!panel && <Notice>{notice}</Notice>}
      {!keys && (loadError
        ? <ErrorState thing="the partner keys" problem={loadError} onRetry={() => { setLoadError(''); setReload(n => n + 1); }} />
        : <Skeleton shape="table" label="Loading partner keys" />)}
      {keys?.length === 0 && <EmptyState body="Issue a key to give a partner access." />}
      {keys?.length > 0 && <RowList label="Partner keys">{keys.map(entry => (
        <Row key={entry.id} title={entry.label} label={entry.label} onOpen={() => open({ kind: 'details', entry })}
          aside={<Badge>{entry.revoked_at ? 'Revoked' : 'Active'}</Badge>} />
      ))}</RowList>}
      {panel?.kind === 'new' && <EditPanel open title="Issue partner key" onClose={close} dirty={Boolean(label)} error={problem}
        footer={<Button variant="primary" loading={busy} disabled={!label.trim()} onClick={issue}>Issue key</Button>}>
        <Field label="Partner name" value={label} maxLength={100} onChange={event => setLabel(event.target.value)} />
      </EditPanel>}
      {panel?.kind === 'issued' && <EditPanel open title="Partner key issued" onClose={close} error={problem} notice={notice}
        footer={<Button variant="primary" onClick={copy}>Copy key</Button>}>
        <p className="m-0 text-cell text-fg-secondary">Copy the key before closing. Its value is only shown here.</p>
        <Field label="Partner key" value={panel.key} readOnly autoComplete="off" spellCheck={false} />
      </EditPanel>}
      {panel?.kind === 'details' && <EditPanel open title={panel.entry.label} onClose={close} error={problem}
        footer={!panel.entry.revoked_at && <Button variant="danger" loading={busy} onClick={revoke}>Revoke key</Button>}>
        <Facts items={panel.entry.revoked_at
          ? [['Issued', date.format(new Date(panel.entry.created_at))], ['Revoked', date.format(new Date(panel.entry.revoked_at))]]
          : [['Issued', date.format(new Date(panel.entry.created_at))]]} />
      </EditPanel>}
    </div>
  );
}
