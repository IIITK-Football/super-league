/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Squad rules: what every team's squad must satisfy when a player is signed (an invite, a request, a join link or the
// dictator's own placement). Rows open in place; the list is saved whole.
import { useEffect, useState } from 'react';
import { fetchApi } from '../../../hooks/useApi';
import { Button, Choices, Field } from '../../ui';
import { EmptyState, ErrorState, Skeleton } from '../../ui/states';
import { EditPanel, Notice, Row, RowList, Section, useConfirm } from '../kit';

const KINDS = [{ value: 'roll_prefix_min', label: 'Roll number' }, { value: 'rating_cap', label: 'Rating limit' }];
const blank = (kind = 'roll_prefix_min') => (kind === 'roll_prefix_min' ? { kind, prefix: '', min: '' } : { kind, rating: '', max: '' });
const toBody = (r) => (r.kind === 'roll_prefix_min' ? { kind: r.kind, prefix: r.prefix.trim(), min: Number(r.min) } : { kind: r.kind, rating: Number(r.rating), max: Number(r.max) });
const fromRule = (r) => (r.kind === 'roll_prefix_min' ? { kind: r.kind, prefix: String(r.params.prefix), min: String(r.params.min) } : { kind: r.kind, rating: String(r.params.rating), max: String(r.params.max) });

export function problem(r) {
  const whole = (v, lo, hi) => /^\d+$/.test(String(v)) && Number(v) >= lo && Number(v) <= hi;
  if (r.kind === 'roll_prefix_min') {
    if (!/^[A-Za-z0-9]{1,12}$/.test(r.prefix.trim())) return 'Enter the start of the roll number, such as 2026.';
    if (!whole(r.min, 1, 40)) return 'Enter how many players are needed, from 1 to 40.';
  } else {
    if (!whole(r.rating, 1, 99)) return 'Enter a rating from 1 to 99.';
    if (!whole(r.max, 0, 40)) return 'Enter how many players are allowed, from 0 to 40.';
  }
  return null;
}

function RulePanel({ initial, onClose, onSave, onRemove, saving, error }) {
  const [draft, setDraft] = useState(initial.rule ?? blank());
  const [local, setLocal] = useState('');
  const set = (patch) => { setDraft((d) => ({ ...d, ...patch })); setLocal(''); };
  const save = () => { const bad = problem(draft); if (bad) setLocal(bad); else onSave(draft); };
  return (
    <EditPanel open title={initial.rule ? 'Change rule' : 'Add a rule'} onClose={() => { if (!saving) onClose(); }} dirty={false} error={local || error}
      footer={<>
        <Button variant="primary" loading={saving} onClick={save}>{initial.rule ? 'Save rule' : 'Add rule'}</Button>
        {initial.rule && <Button variant="danger" disabled={saving} onClick={onRemove}>Remove rule</Button>}
      </>}>
      <Choices label="Rule about" choices={KINDS} value={draft.kind} onChange={(kind) => setDraft(blank(kind))} required />
      {draft.kind === 'roll_prefix_min' ? <>
        <Field label="Roll number starts with" value={draft.prefix} autoCapitalize="none" onChange={(e) => set({ prefix: e.target.value })} placeholder="2026" />
        <Field label="At least this many players" inputMode="numeric" value={draft.min} onChange={(e) => set({ min: e.target.value })} placeholder="3" />
        <p className="m-0 text-cell text-fg-secondary">A signing is refused when it would leave no room to reach this number. Roll numbers are never shown to captains.</p>
      </> : <>
        <Field label="Players rated at least" inputMode="numeric" value={draft.rating} onChange={(e) => set({ rating: e.target.value })} placeholder="80" />
        <Field label="No more than this many" inputMode="numeric" value={draft.max} onChange={(e) => set({ max: e.target.value })} placeholder="2" />
      </>}
    </EditPanel>
  );
}

export function SquadRulesTab({ season }) {
  const endpoint = `/admin/seasons/${season.id}/squad-rules`;
  const confirm = useConfirm();
  const [rules, setRules] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [panel, setPanel] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchApi(endpoint, { signal: controller.signal }).then((a) => { if (!controller.signal.aborted) setRules(a.data); })
      .catch((e) => { if (!controller.signal.aborted) setLoadError(e.message); });
    return () => controller.abort();
  }, [endpoint, reload]);

  const put = async (list, message) => {
    setSaving(true); setError('');
    try {
      const answer = await fetchApi(endpoint, { method: 'PUT', body: JSON.stringify({ rules: list.map(toBody) }) });
      setRules(answer.data); setPanel(null); setNotice(message);
    } catch (failure) { setError(failure.message); } finally { setSaving(false); }
  };
  const drafts = (rules ?? []).map(fromRule);

  if (!rules) return loadError ? <ErrorState thing="the squad rules" problem={loadError} onRetry={() => { setLoadError(''); setReload((n) => n + 1); }} /> : <Skeleton shape="row" count={2} label="Loading squad rules" />;
  return (
    <Section title="Squad rules" action={<Button variant="primary" onClick={() => { setError(''); setNotice(''); setPanel({}); }}>Add a rule</Button>}>
      <Notice>{notice}</Notice>
      {rules.length === 0
        ? <EmptyState body="No rules. Any player can join any team while there is room." />
        : <RowList label="Squad rules">{rules.map((rule, index) => (
          <Row key={rule.id} title={rule.label} label={rule.label} onOpen={() => { setError(''); setNotice(''); setPanel({ rule: drafts[index], index }); }} />))}
        </RowList>}
      {panel && <RulePanel key={panel.index ?? 'new'} initial={panel} saving={saving} error={error} onClose={() => setPanel(null)}
        onSave={(rule) => put(panel.rule ? drafts.map((d, i) => (i === panel.index ? rule : d)) : [...drafts, rule], 'Rule saved.')}
        onRemove={async () => {
          if (await confirm({ title: 'Remove this rule?', body: 'Players already signed stay on their teams.', confirmLabel: 'Remove rule', danger: true })) {
            await put(drafts.filter((_, i) => i !== panel.index), 'Rule removed.');
          }
        }} />}
    </Section>
  );
}
