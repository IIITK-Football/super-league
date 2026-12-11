/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// How captains see a free agent: a short note on what they are looking for, and whether they are shown in the pool or
// would rather be placed by the organisers. Captains read public card data only (positions, last team, this note).
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Choices, Field } from '../../components/ui';
import { ErrorState, Skeleton } from '../../components/ui/states';
import { EditPanel } from '../../components/admin/kit';

const SHOW = [{ value: 'listed', label: 'Show me' }, { value: 'placed', label: 'Place me' }];

export function ScoutingPanel({ endpoint, onClose }) {
  const [saved, setSaved] = useState(null);
  const [note, setNote] = useState('');
  const [mode, setMode] = useState('listed');
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchApi(endpoint, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setSaved(data); setNote(data.looking_for ?? ''); setMode(data.listed ? 'listed' : 'placed');
    }).catch((failure) => { if (!controller.signal.aborted) setLoadError(failure.message); });
    return () => controller.abort();
  }, [endpoint, reload]);

  const dirty = saved !== null && (note.trim() !== (saved.looking_for ?? '') || (mode === 'listed') !== saved.listed);
  const save = async () => {
    setSaving(true); setError(''); setNotice('');
    try {
      const { data } = await fetchApi(endpoint, { method: 'PUT', body: JSON.stringify({ looking_for: note.trim() || null, listed: mode === 'listed' }) });
      setSaved(data); setNotice('Saved.');
    } catch (failure) { setError(failure.message); } finally { setSaving(false); }
  };
  return (
    <EditPanel open title="How captains see you" onClose={onClose} dirty={dirty} error={error} notice={notice}
      footer={saved ? <Button variant="primary" loading={saving} disabled={!dirty} onClick={save}>Save</Button> : undefined}>
      {loadError && <ErrorState problem={loadError} onRetry={() => { setLoadError(''); setReload((n) => n + 1); }} />}
      {!saved && !loadError && <Skeleton shape="row" count={2} label="Loading" />}
      {saved && <>
        <Choices label="Visibility" choices={SHOW} value={mode} onChange={setMode} required />
        <p className="m-0 text-cell text-fg-secondary">
          {mode === 'listed' ? 'Captains see your card, positions and last team, and can invite you.' : 'Captains do not see you. The organisers place you on a team when teaming closes.'}
        </p>
        {mode === 'listed' && <Field label="What are you looking for?" maxLength={140} value={note} onChange={(e) => { setNote(e.target.value); setNotice(''); }}
          placeholder="A team that plays on the wing" />}
      </>}
    </EditPanel>
  );
}
