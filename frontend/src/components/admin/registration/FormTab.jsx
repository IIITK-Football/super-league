/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The season's registration form as rows: each built-in field and each question in one line (its requirement, pattern
// and condition), opened in the panel to change. Changes collect here until "Save draft"; "Publish" makes the saved
// draft the numbered version applicants answer.
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { fetchApi } from '../../../hooks/useApi';
import { fieldClass, fieldLabelClass, primaryClass, secondaryClass } from '../../ui/controls';
import { Badge, EditPanel, Notice, Row, RowList, Section, useConfirm } from '../kit';
import { FIELD_KEYS, FIELD_NAMES, cleanForm, formProblem, newQuestion, sameForm } from '../registrationForm';
import { FieldEditor, QuestionEditor, modeName } from './editors';

const when = (value) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const TYPE_NAMES = { text: 'Short answer', longtext: 'Long answer', number: 'Number', date: 'Date', choice: 'One choice', multichoice: 'Several choices', yesno: 'Yes or no' };

function describe(item) {
  return [item.pattern && 'Pattern', item.condition && `Only when ${item.condition.field.replace(/_/g, ' ')} ${item.condition.op === 'prefix' ? 'starts with' : 'is'} "${item.condition.value}"`].filter(Boolean).join(' · ');
}

export function FormTab({ season, data, reload }) {
  const base = `/admin/seasons/${season.id}/registration`;
  const confirm = useConfirm();
  const start = () => { const from = data.draft || data.defaults; return { fields: structuredClone(from.fields), questions: structuredClone(from.questions || []) }; };
  const [form, setForm] = useState(start);
  const [saved, setSaved] = useState(start);
  const [open, setOpen] = useState(null); // { kind: 'field', key } | { kind: 'question', index }
  const [panelDraft, setPanelDraft] = useState(null);
  const [position, setPosition] = useState(0);
  const [source, setSource] = useState('');
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  useEffect(() => { const next = start(); setForm(next); setSaved(structuredClone(next)); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !sameForm(form, saved);
  const latest = data.versions[0];
  const status = dirty ? 'Unsaved changes' : !data.draft ? (latest ? `Matches version ${latest.version}` : 'Default form, not saved')
    : data.draft.based_on_version === latest?.version ? `Matches version ${latest.version}` : 'Draft saved, not published';
  const run = async (action, notice) => {
    setState({ busy: true, error: '', notice: '' });
    try { await action(); setState({ busy: false, error: '', notice }); } catch (failure) { setState({ busy: false, error: failure.message, notice: '' }); }
  };

  const saveDraft = () => {
    const problem = formProblem(form.fields, form.questions);
    if (problem) { setState({ busy: false, error: problem, notice: '' }); return; }
    run(async () => { await fetchApi(`${base}/form/draft`, { method: 'PUT', body: JSON.stringify(cleanForm(form.fields, form.questions)) }); await reload(); },
      'Draft saved. Applicants do not see it until you publish.');
  };
  const publish = async () => {
    if (!(await confirm({ title: `Publish the form for ${season.name}?`, body: 'Applicants see it at once. Applications already sent keep the version they answered.', confirmLabel: 'Publish' }))) return;
    run(async () => { await fetchApi(`${base}/form/publish`, { method: 'POST' }); await reload(); }, 'Form published.');
  };
  const copy = () => run(async () => {
    const { data: result } = await fetchApi(`${base}/form/copy`, { method: 'POST', body: JSON.stringify({ source }) });
    await reload();
    setState({ busy: false, error: '', notice: `Copied from ${result.copiedFromVersion ? `version ${result.copiedFromVersion}` : 'the draft'}. Check it, then publish.` });
  }, '');

  // The panel edits a copy; "Done" puts it into the form.
  const openField = (key) => { setPanelDraft(structuredClone(form.fields[key])); setOpen({ kind: 'field', key }); };
  const openQuestion = (index, added = false) => {
    const question = added ? newQuestion(form.questions) : form.questions[index];
    setPanelDraft(structuredClone(question));
    setPosition(index);
    setOpen({ kind: 'question', index, added });
  };
  const orderedQuestions = [...form.questions];
  if (open?.kind === 'question') {
    if (!open.added) orderedQuestions.splice(open.index, 1);
    orderedQuestions.splice(position, 0, panelDraft);
  }
  const done = () => {
    if (open.kind === 'field') setForm({ ...form, fields: { ...form.fields, [open.key]: panelDraft } });
    else setForm({ ...form, questions: orderedQuestions });
    setOpen(null);
  };
  const removeQuestion = () => { setForm({ ...form, questions: form.questions.filter((_, i) => i !== open.index) }); setOpen(null); };
  const panelDirty = open && (open.kind === 'field'
    ? JSON.stringify(panelDraft) !== JSON.stringify(form.fields[open.key])
    : position !== open.index || JSON.stringify(panelDraft) !== JSON.stringify(open.added ? newQuestion(form.questions) : form.questions[open.index]));
  const panelTitle = !open ? '' : open.kind === 'field' ? FIELD_NAMES[open.key] : (panelDraft?.label || `Question ${open.index + 1}`);

  return (
    <div className="grid grid-cols-1 gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge tone={dirty ? 'bad' : status.startsWith('Matches') ? 'good' : 'plain'}>{status}</Badge>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={saveDraft} disabled={state.busy || !dirty} className={secondaryClass}>Save draft</button>
          <button type="button" onClick={publish} disabled={state.busy || dirty || status.startsWith('Matches') || !data.draft} className={primaryClass}>Publish</button>
        </div>
      </div>
      <Notice tone="bad">{state.error}</Notice>
      <Notice>{state.notice}</Notice>

      <Section title="Built-in fields">
        <RowList label="Fields">
          {FIELD_KEYS.filter((key) => key !== 'residence').map((key) => {
            const field = form.fields[key];
            return <Row key={key} title={field.label || FIELD_NAMES[key]} meta={describe(field) || null} label={`${FIELD_NAMES[key]}: ${modeName(field.mode)}`}
              aside={<Badge tone={field.mode === 'hidden' ? 'quiet' : field.mode === 'required' ? 'plain' : 'quiet'}>{modeName(field.mode)}</Badge>} onOpen={() => openField(key)} />;
          })}
        </RowList>
      </Section>

      <Section title="Your questions" action={<button type="button" disabled={form.questions.length >= 30} className={secondaryClass} onClick={() => openQuestion(form.questions.length, true)}><Plus aria-hidden="true" className="size-4" /> Add question</button>}>
        {!form.questions.length ? <p className="m-0 text-cell text-fg-secondary">No questions of your own.</p> : (
          <RowList label="Questions">
            {form.questions.map((q, i) => (
              <Row key={q.id} title={q.label || `Question ${i + 1}`} meta={[TYPE_NAMES[q.type] ?? q.type, describe(q)].filter(Boolean).join(' · ')}
                aside={<Badge tone="quiet">{q.required ? 'Required' : 'Optional'}</Badge>} onOpen={() => openQuestion(i)} />
            ))}
          </RowList>
        )}
      </Section>

      <Section title="Versions">
        {data.copyFrom.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <label className={`grid min-w-0 flex-[1_1_14rem] gap-2 ${fieldLabelClass}`}>Copy another season&apos;s form
              <select value={source} onChange={(e) => setSource(e.target.value)} className={`${fieldClass} normal-case`}><option value="">Choose a season</option>{data.copyFrom.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <button type="button" disabled={state.busy || !source} className={secondaryClass} onClick={copy}>Copy</button>
          </div>
        )}
        {!data.versions.length ? <p className="m-0 text-cell text-fg-secondary">Not published yet.</p> : (
          <RowList label="Published versions">
            {data.versions.map((v) => <Row key={v.id} title={`Version ${v.version}`} aside={when(v.published_at)} />)}
          </RowList>
        )}
      </Section>

      <EditPanel id="form-item" open={Boolean(open)} title={panelTitle} dirty={panelDirty} onClose={() => setOpen(null)}
        footer={<>
          <button type="button" className={primaryClass} onClick={done}>Done</button>
          {open?.kind === 'question' && !open.added && <button type="button" className={`${secondaryClass} ml-auto text-danger`} onClick={removeQuestion}>Remove question</button>}
        </>}>
        {open?.kind === 'field' && panelDraft && <FieldEditor fieldKey={open.key} field={panelDraft} fields={form.fields} questions={form.questions} onChange={setPanelDraft} />}
        {open?.kind === 'question' && panelDraft && <>
          <QuestionEditor q={panelDraft} index={position} fields={form.fields} questions={orderedQuestions} onChange={setPanelDraft} />
          {orderedQuestions.length > 1 && <label className={`grid gap-2 ${fieldLabelClass}`}>Position in form
            <select value={position} onChange={(event) => setPosition(Number(event.target.value))} className={fieldClass}>
              {orderedQuestions.map(({ id }, index) => <option key={id} value={index}>{index + 1}</option>)}
            </select>
          </label>}
        </>}
      </EditPanel>
    </div>
  );
}
