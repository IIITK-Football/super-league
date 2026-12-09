/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The season's rules, as blocks in a draft. The draft is private until it is published; each publish is a numbered
// version that visitors read. A block is a row that opens its editor in a sheet; the page's one action is Save draft,
// then Publish once the draft is saved.
import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { RulesBlocks } from '../rules/RulesBlocks';
import { fieldClass, fieldLabelClass } from '../ui/controls';
import { Button, Choices, Field } from '../ui';
import { ErrorState, Skeleton } from '../ui/states';
import { Badge, EditPanel, Notice, PageHeader, Row, RowList, Section, useConfirm } from './kit';
import { BLOCK_TYPES, blockLabel, blockProblem, cleanBlock, newBlock, sameBlocks, visibleBlocks } from './rulesDraft';

const typeName = (type) => BLOCK_TYPES.find((t) => t.value === type)?.label || type;
const when = (value) => new Date(value).toLocaleString();

function Text({ label, value, onChange, rows }) {
  return <label className={`grid gap-2 ${fieldLabelClass}`}>{label}
    <textarea value={value || ''} rows={rows} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} min-h-24 py-3 normal-case`} />
  </label>;
}
const Lines = ({ label, value, onChange }) => <Text label={`${label} (one per line)`} rows={6} value={(value || []).join('\n')} onChange={(text) => onChange(text.split('\n'))} />;

function TableEditor({ block, set }) {
  const { columns, rows } = block;
  const cell = (r, c, value) => set('rows', rows.map((row, i) => (i === r ? row.map((v, j) => (j === c ? value : v)) : row)));
  return <div className="grid gap-3">
    {columns.map((column, c) => <div key={c} className="flex items-end gap-2">
      <Field className="flex-1" label={`Column ${c + 1} heading`} value={column} onChange={(e) => set('columns', columns.map((v, i) => (i === c ? e.target.value : v)))} />
      {columns.length > 1 && <Button onClick={() => set(null, { columns: columns.filter((_, i) => i !== c), rows: rows.map((row) => row.filter((_, i) => i !== c)) })}>{`Remove column ${c + 1}`}</Button>}
    </div>)}
    {rows.map((row, r) => <div key={r} className="grid gap-2 border-t border-rule pt-3" style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}>
      {row.map((value, c) => <Field key={c} label={`Row ${r + 1}, column ${c + 1}`} value={value} onChange={(e) => cell(r, c, e.target.value)} />)}
      {rows.length > 1 && <Button className="justify-self-start" style={{ gridColumn: '1 / -1' }} onClick={() => set('rows', rows.filter((_, i) => i !== r))}>{`Remove row ${r + 1}`}</Button>}
    </div>)}
    <div className="flex flex-wrap gap-2">
      <Button disabled={rows.length >= 100} onClick={() => set('rows', [...rows, columns.map(() => '')])}>Add a row</Button>
      <Button disabled={columns.length >= 8} onClick={() => set(null, { columns: [...columns, `Column ${columns.length + 1}`], rows: rows.map((row) => [...row, '']) })}>Add a column</Button>
    </div>
  </div>;
}

function BlockFields({ block, onChange }) {
  // set(field, value), or set(null, patch) to change several fields at once.
  const set = (field, value) => onChange({ ...block, ...(field ? { [field]: value } : value) });
  const tones = block.type === 'callout' ? ['eligibility', 'info'] : block.type === 'notice' ? ['info', 'warning'] : null;
  return <div className="grid gap-4">
    {block.type !== 'notice' && <Field label="Title" value={block.title || ''} onChange={(e) => set('title', e.target.value)} />}
    {tones && <Choices label="Tone" choices={tones.map((tone) => ({ value: tone, label: tone[0].toUpperCase() + tone.slice(1) }))} value={block.tone} onChange={(tone) => set('tone', tone)} />}
    {['section', 'callout', 'notice'].includes(block.type) && <Text label="Text" rows={4} value={block.body} onChange={(v) => set('body', v)} />}
    {block.type === 'section' && <Lines label="Points" value={block.items} onChange={(v) => set('items', v)} />}
    {block.type === 'steps' && <Lines label="Steps" value={block.items} onChange={(v) => set('items', v)} />}
    {block.type === 'table' && <TableEditor block={block} set={set} />}
  </div>;
}

export default function ManageRules({ season }) {
  const confirm = useConfirm();
  const [blocks, setBlocks] = useState([]);
  const [saved, setSaved] = useState([]);
  const [versions, setVersions] = useState([]);
  const [published, setPublished] = useState(null);
  const [open, setOpen] = useState(null); // { kind: 'block', id } | { kind: 'add' } | { kind: 'preview' } | { kind: 'version', version }
  const [addType, setAddType] = useState('section');
  const [viewing, setViewing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const base = `/admin/seasons/${season.id}/rules`;

  const load = useCallback(async () => {
    const { data } = await fetchApi(base);
    const latest = data.versions[0];
    const latestBlocks = latest ? (await fetchApi(`${base}/versions/${latest.version}`)).data.blocks : null;
    const draft = data.draft?.blocks || [];
    setBlocks(draft);
    setSaved(draft);
    setVersions(data.versions);
    setPublished(latestBlocks);
  }, [base]);

  const start = useCallback(() => {
    setLoading(true);
    setLoadFailed(false);
    setError('');
    load().catch((failure) => { setLoadFailed(true); setError(failure.message); }).finally(() => setLoading(false));
  }, [load]);
  useEffect(() => { start(); }, [start]);

  const run = async (key, action, success) => {
    setBusy(key);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(success);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy('');
    }
  };

  const dirty = !sameBlocks(blocks, saved);
  const latest = versions[0];
  const unpublished = !published || !sameBlocks(visibleBlocks(saved), published);
  const status = dirty ? 'Unsaved changes' : !latest ? (saved.length ? 'Draft saved, not published' : 'No rules yet')
    : unpublished ? 'Unpublished changes' : `Matches version ${latest.version}`;
  const index = blocks.findIndex((b) => open?.kind === 'block' && b.id === open.id);
  const current = blocks[index];

  const add = () => {
    const block = newBlock(addType);
    setBlocks([...blocks, block]);
    setOpen({ kind: 'block', id: block.id });
  };
  const move = (from, offset) => {
    const next = [...blocks];
    [next[from], next[from + offset]] = [next[from + offset], next[from]];
    setBlocks(next);
  };
  const update = (block) => setBlocks(blocks.map((b) => (b.id === block.id ? block : b)));
  const remove = async (block) => {
    if (!(await confirm({ title: 'Delete this block from the draft?', body: 'Hide it instead to keep it.', confirmLabel: 'Delete', danger: true }))) return;
    setBlocks((all) => all.filter((x) => x.id !== block.id));
    setOpen(null);
  };

  const save = () => {
    const bad = blocks.findIndex((b) => blockProblem(b));
    if (bad >= 0) {
      setOpen({ kind: 'block', id: blocks[bad].id });
      setMessage('');
      setError(`Block ${bad + 1} (${typeName(blocks[bad].type)}) ${blockProblem(blocks[bad])}.`);
      return;
    }
    run('save', async () => {
      await fetchApi(`${base}/draft`, { method: 'PUT', body: JSON.stringify({ blocks: blocks.map(cleanBlock) }) });
      await load();
    }, 'Draft saved. Visitors do not see it until you publish.');
  };

  const publish = async () => {
    if (!(await confirm({ title: `Publish these rules for ${season.name}?`, body: 'Visitors see them immediately.', confirmLabel: 'Publish' }))) return;
    run('publish', async () => {
      await fetchApi(`${base}/publish`, { method: 'POST' });
      await load();
    }, 'Rules published.');
  };

  const view = (version) => run('view', async () => { setViewing((await fetchApi(`${base}/versions/${version}`)).data); setOpen({ kind: 'version', version }); }, '');

  if (loading) return <Skeleton shape="card" count={2} label="Loading rules" />;
  if (loadFailed) return <ErrorState thing="the rules" problem={error} onRetry={start} />;

  const canPublish = !dirty && unpublished && visibleBlocks(saved).length > 0;
  return <div className="grid min-w-0 gap-6">
    <PageHeader title="Rules" meta={`${season.name} · ${status}`}
      action={<>
        <Button onClick={() => setOpen({ kind: 'preview' })}>Preview</Button>
        <Button variant={dirty ? 'primary' : undefined} loading={busy === 'save'} disabled={busy !== '' || !dirty} onClick={save}>Save draft</Button>
        <Button variant={dirty ? undefined : 'primary'} loading={busy === 'publish'} disabled={busy !== '' || !canPublish} onClick={publish}>Publish</Button>
      </>} />
    <Notice tone="bad">{!open && error}</Notice>
    <Notice>{message}</Notice>

    <Section title="Blocks" action={<Button disabled={blocks.length >= 100} onClick={() => setOpen({ kind: 'add' })}>Add a block</Button>}>
      {!blocks.length ? <p className="m-0 text-cell text-fg-secondary">No blocks yet. Add the first one.</p>
        : <RowList label="Blocks">{blocks.map((b, i) => <Row key={b.id} title={`${i + 1}. ${blockLabel(b)}`} label={`Edit block ${i + 1}, ${typeName(b.type)}`}
          meta={typeName(b.type)} aside={b.hidden ? <Badge tone="quiet">Hidden</Badge> : undefined} onOpen={() => setOpen({ kind: 'block', id: b.id })} />)}</RowList>}
    </Section>

    <Section title="Versions">
      {!versions.length ? <p className="m-0 text-cell text-fg-secondary">Nothing published yet.</p>
        : <RowList label="Versions">{versions.map((v) => <Row key={v.id} title={`Version ${v.version}`} label={`View version ${v.version}`} meta={when(v.published_at)} onOpen={() => view(v.version)} />)}</RowList>}
    </Section>

    <EditPanel open={open?.kind === 'add'} id="rules-add" title="Add a block" onClose={() => setOpen(null)}
      footer={<Button variant="primary" onClick={add}>Add block</Button>}>
      <Field label="Block type" value={addType} onChange={(e) => setAddType(e.target.value)} options={BLOCK_TYPES} />
    </EditPanel>

    {current && <EditPanel open id="rules-block" title={`${index + 1}. ${typeName(current.type)}`} onClose={() => { setOpen(null); setError(''); }} error={error}
      footer={<>
        <Button variant="primary" onClick={() => { setOpen(null); setError(''); }}>Done</Button>
        <Button aria-label={`Move block ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}>Move up</Button>
        <Button aria-label={`Move block ${index + 1} down`} disabled={index === blocks.length - 1} onClick={() => move(index, 1)}>Move down</Button>
        <Button aria-label={`${current.hidden ? 'Show' : 'Hide'} block ${index + 1}`} onClick={() => update({ ...current, hidden: !current.hidden })}>{current.hidden ? 'Show' : 'Hide'}</Button>
        <Button variant="danger" className="ml-auto" aria-label={`Delete block ${index + 1}`} onClick={() => remove(current)}>Delete</Button>
      </>}>
      <BlockFields block={current} onChange={update} />
    </EditPanel>}

    <EditPanel open={open?.kind === 'preview'} id="rules-preview" title="Preview — not published" onClose={() => setOpen(null)}>
      <RulesBlocks blocks={visibleBlocks(blocks)} />
    </EditPanel>

    {viewing && <EditPanel open={open?.kind === 'version'} id="rules-version" title={`Version ${viewing.version}`} notice={`${when(viewing.published_at)} · read only`} onClose={() => { setOpen(null); setViewing(null); }}>
      <RulesBlocks blocks={viewing.blocks} />
    </EditPanel>}
  </div>;
}
