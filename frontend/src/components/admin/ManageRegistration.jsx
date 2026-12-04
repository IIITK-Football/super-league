/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, Plus, Save, Send, Trash2 } from 'lucide-react';
import { fetchApi } from '../../hooks/useApi';
import { Skeleton } from '../ui/states';
import { ghostButton, inputClass, labelClass, primaryButton } from './adminStyles';
import RegistrationActivity from './RegistrationActivity';
import {
  FIELD_KEYS, FIELD_NAMES, PATTERN_FIELDS, PRESETS, QUESTION_TYPES, cleanForm, conditionTargets, formProblem,
  fromLocalInput, newQuestion, patternMatches, patternProblem, sameForm, toLocalInput, FUT_KEYS,
} from './registrationForm';

const when = (value) => new Date(value).toLocaleString();
const MODES = [['hidden', 'Hidden'], ['optional', 'Optional'], ['required', 'Required']];

const settingsFrom = (s) => ({
  opens_at: toLocalInput(s?.opens_at), closes_at: toLocalInput(s?.closes_at), teaming_closes_at: toLocalInput(s?.teaming_closes_at),
  squad_min: String(s?.squad_min ?? 7), squad_max: String(s?.squad_max ?? 12), max_teams: s?.max_teams == null ? '' : String(s.max_teams),
  captain_applications: !!s?.captain_applications, roll_patterns: (s?.roll_patterns || []).join('\n'),
});
const rollPatterns = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

function settingsProblem(s) {
  const min = Number(s.squad_min); const max = Number(s.squad_max);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 40) return 'Squad sizes are whole numbers from 1 to 40.';
  if (min > max) return 'The minimum squad is above the maximum.';
  if (s.max_teams && !(Number.isInteger(Number(s.max_teams)) && Number(s.max_teams) >= 1)) return 'The team limit is a whole number, or empty.';
  if (s.opens_at && s.closes_at && new Date(s.closes_at) <= new Date(s.opens_at)) return 'Registration must close after it opens.';
  if (s.closes_at && s.teaming_closes_at && new Date(s.teaming_closes_at) < new Date(s.closes_at)) return 'Teaming cannot close before registration does.';
  const bad = rollPatterns(s.roll_patterns).map((p) => [p, patternProblem(p)]).find(([, problem]) => problem);
  return bad ? `Roll-number pattern "${bad[0]}": ${bad[1]}` : null;
}

// A pattern with a test box: pass or fail while typing, and presets that fill the pattern and its message.
function PatternEditor({ name, pattern, message, onChange }) {
  const [sample, setSample] = useState('');
  const problem = pattern ? patternProblem(pattern) : null;
  const result = pattern && !problem && sample ? patternMatches(pattern, sample) : null;
  return <div className="space-y-2 rounded-input border border-rule p-3">
    <label className={`block ${labelClass}`}>{name} pattern
      <input value={pattern || ''} onChange={(e) => onChange({ pattern: e.target.value || undefined, message })} className={`${inputClass} mt-1 font-mono text-sm normal-case tracking-normal`} />
    </label>
    {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    <div className="flex flex-wrap gap-1">{PRESETS.map((p) => <button key={p.label} type="button" className={ghostButton} onClick={() => onChange({ pattern: p.pattern, message: p.message })}>{p.label}</button>)}</div>
    <label className={`block ${labelClass}`}>Message when it does not match
      <input value={message || ''} onChange={(e) => onChange({ pattern, message: e.target.value || undefined })} className={`${inputClass} mt-1 normal-case tracking-normal`} />
    </label>
    <label className={`block ${labelClass}`}>Test a value
      <input value={sample} onChange={(e) => setSample(e.target.value)} aria-label={`Test a value for ${name}`} className={`${inputClass} mt-1 normal-case tracking-normal`} />
    </label>
    {result !== null && <p role="status" className={`text-sm ${result ? 'text-fg' : 'text-danger'}`}>{result ? 'Matches.' : message || 'Does not match.'}</p>}
  </div>;
}

function ConditionEditor({ condition, targets, onChange }) {
  if (!condition) return <button type="button" className={ghostButton} onClick={() => onChange({ field: targets[0].value, op: targets[0].value === 'roll_number' ? 'prefix' : 'equals', value: '' })}>Only show when…</button>;
  const roll = condition.field === 'roll_number';
  return <div role="group" aria-label="Condition" className="flex flex-wrap items-end gap-2">
    <label className={labelClass}>Show when<select value={condition.field} onChange={(e) => onChange({ ...condition, field: e.target.value, op: e.target.value === 'roll_number' ? 'prefix' : condition.op })} className={`${inputClass} mt-1`}>
      {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
    <label className={labelClass}>Is<select value={roll ? 'prefix' : condition.op} disabled={roll} onChange={(e) => onChange({ ...condition, op: e.target.value })} className={`${inputClass} mt-1`}>
      <option value="equals">equal to</option><option value="prefix">starting with</option></select></label>
    <label className={labelClass}>Value<input value={condition.value} onChange={(e) => onChange({ ...condition, value: e.target.value })} className={`${inputClass} mt-1`} /></label>
    <button type="button" className={ghostButton} onClick={() => onChange(undefined)}>Always show</button>
  </div>;
}

function FieldRow({ fieldKey, field, fields, questions, onChange }) {
  const set = (patch) => onChange({ ...field, ...patch });
  const targets = conditionTargets(fields, questions, { field: fieldKey });
  return <li className="space-y-3 rounded-card border border-rule p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="display m-0 text-base">{FIELD_NAMES[fieldKey]}</h4>
      <div role="radiogroup" aria-label={`${FIELD_NAMES[fieldKey]} requirement`} className="flex flex-wrap gap-1">
        {FUT_KEYS.includes(fieldKey) ? <span className={`${labelClass} px-2`}>Always required</span> : MODES.map(([mode, label]) => <button key={mode} type="button" role="radio" aria-checked={field.mode === mode} onClick={() => set({ mode })}
          className={`${ghostButton} ${field.mode === mode ? 'border-accent' : ''}`}>{label}</button>)}
      </div>
    </div>
    {field.mode !== 'hidden' && <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className={`block ${labelClass}`}>Label<input value={field.label || ''} onChange={(e) => set({ label: e.target.value })} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={`block ${labelClass}`}>Help text<input value={field.help || ''} onChange={(e) => set({ help: e.target.value })} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      </div>
      {PATTERN_FIELDS.includes(fieldKey) && <PatternEditor name={FIELD_NAMES[fieldKey]} pattern={field.pattern} message={field.patternMessage} onChange={({ pattern, message }) => set({ pattern, patternMessage: message })} />}
      <ConditionEditor condition={field.condition} targets={targets} onChange={(condition) => set({ condition })} />
    </div>}
  </li>;
}

function QuestionRow({ q, index, count, fields, questions, onChange, onMove, onRemove }) {
  const set = (patch) => onChange({ ...q, ...patch });
  const targets = conditionTargets(fields, questions, { index });
  const typed = ['text', 'longtext'].includes(q.type);
  return <li className="space-y-3 rounded-card border border-rule p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="display m-0 text-base">Question {index + 1}</h4>
      <div className="flex gap-1">
        <button type="button" className={ghostButton} aria-label={`Move question ${index + 1} up`} disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
        <button type="button" className={ghostButton} aria-label={`Move question ${index + 1} down`} disabled={index === count - 1} onClick={() => onMove(1)}>↓</button>
        <button type="button" className={ghostButton} aria-label={`Remove question ${index + 1}`} onClick={onRemove}><Trash2 size={13} /></button>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px]">
      <label className={`block ${labelClass}`}>Question<input value={q.label} onChange={(e) => set({ label: e.target.value })} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className={`block ${labelClass}`}>Type<select value={q.type} onChange={(e) => set({ type: e.target.value })} className={`${inputClass} mt-1`}>{QUESTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
    </div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <label className={`block ${labelClass}`}>Help text<input value={q.help || ''} onChange={(e) => set({ help: e.target.value })} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={q.required} onChange={(e) => set({ required: e.target.checked })} /> Required</label>
    </div>
    {['choice', 'multichoice'].includes(q.type) && <label className={`block ${labelClass}`}>Options (one per line)
      <textarea rows={4} value={(q.options || []).join('\n')} onChange={(e) => set({ options: e.target.value.split('\n') })} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>}
    {typed && <PatternEditor name={`Question ${index + 1}`} pattern={q.pattern} message={q.patternMessage} onChange={({ pattern, message }) => set({ pattern, patternMessage: message })} />}
    <ConditionEditor condition={q.condition} targets={targets} onChange={(condition) => set({ condition })} />
  </li>;
}

export default function ManageRegistration({ season }) {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(settingsFrom(null));
  const [savedSettings, setSavedSettings] = useState(settingsFrom(null));
  const [form, setForm] = useState(null);
  const [savedForm, setSavedForm] = useState(null);
  const [hostel, setHostel] = useState('');
  const [source, setSource] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const base = `/admin/seasons/${season.id}/registration`;

  const load = useCallback(async () => {
    const { data: loaded } = await fetchApi(base);
    const start = loaded.draft || loaded.defaults;
    const next = { fields: structuredClone(start.fields), questions: structuredClone(start.questions || []) };
    setData(loaded);
    setSettings(settingsFrom(loaded.settings));
    setSavedSettings(settingsFrom(loaded.settings));
    setForm(next);
    setSavedForm(structuredClone(next));
  }, [base]);

  const start = useCallback(() => {
    setLoading(true); setLoadFailed(false); setError('');
    load().catch((failure) => { setLoadFailed(true); setError(failure.message); }).finally(() => setLoading(false));
  }, [load]);
  useEffect(() => { start(); }, [start]);

  const run = async (action, success) => {
    setBusy(true); setError(''); setMessage('');
    try { await action(); setMessage(success); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };

  if (loading) return <Skeleton shape="card" count={2} label="Loading registration" />;
  if (loadFailed) return <div role="alert" className="space-y-2 text-sm text-danger"><p>{error}</p><button type="button" onClick={start} className={ghostButton}>Try again</button></div>;

  const settingsDirty = JSON.stringify(settings) !== JSON.stringify(savedSettings);
  const formDirty = !sameForm(form, savedForm);
  const latest = data.versions[0];
  const formStatus = formDirty ? 'Unsaved changes' : !data.draft ? (latest ? `Matches version ${latest.version}` : 'Default form, not saved')
    : data.draft.based_on_version === latest?.version ? `Matches version ${latest.version}` : 'Draft saved, not published';
  const setField = (key, field) => setForm({ ...form, fields: { ...form.fields, [key]: field } });
  const setQuestion = (index, q) => setForm({ ...form, questions: form.questions.map((x, i) => (i === index ? q : x)) });
  const moveQuestion = (index, offset) => {
    const next = [...form.questions];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setForm({ ...form, questions: next });
  };

  const saveSettings = () => {
    const problem = settingsProblem(settings);
    if (problem) { setMessage(''); setError(problem); return; }
    run(async () => {
      await fetchApi(`${base}/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          opens_at: fromLocalInput(settings.opens_at), closes_at: fromLocalInput(settings.closes_at), teaming_closes_at: fromLocalInput(settings.teaming_closes_at),
          squad_min: Number(settings.squad_min), squad_max: Number(settings.squad_max), max_teams: settings.max_teams ? Number(settings.max_teams) : null,
          captain_applications: settings.captain_applications, roll_patterns: rollPatterns(settings.roll_patterns),
        }),
      });
      await load();
    }, 'Settings saved.');
  };

  const saveDraft = () => {
    const problem = formProblem(form.fields, form.questions);
    if (problem) { setMessage(''); setError(problem); return; }
    run(async () => {
      await fetchApi(`${base}/form/draft`, { method: 'PUT', body: JSON.stringify(cleanForm(form.fields, form.questions)) });
      await load();
    }, 'Draft saved. Applicants do not see it until you publish.');
  };

  const publish = () => {
    if (!window.confirm(`Publish this form for ${season.name}? Applicants see it immediately; applications already submitted keep the version they answered.`)) return;
    run(async () => {
      await fetchApi(`${base}/form/publish`, { method: 'POST' });
      await load();
    }, 'Form published.');
  };

  const copy = () => run(async () => {
    const { data: result } = await fetchApi(`${base}/form/copy`, { method: 'POST', body: JSON.stringify({ source }) });
    await load();
    setMessage(`Copied from ${result.copiedFromVersion ? `version ${result.copiedFromVersion}` : 'the draft'}. Review it, then publish.`);
  }, '');

  const saveHostel = (payload) => run(async () => {
    await fetchApi(`/admin/divisions/${data.season.division_id}/hostels`, { method: 'POST', body: JSON.stringify(payload) });
    setHostel('');
    await load();
  }, 'Hostels saved.');

  return <section aria-label={`Registration of ${season.name}`} className="space-y-6 rounded-card border border-rule bg-surface-card p-3 sm:p-5">
    <h3 className="display m-0 text-card-title">Registration of {season.name}</h3>
    {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-sm text-danger">{error}</p>}
    {message && <p role="status" className="rounded-input border border-accent bg-surface-card p-3 text-sm text-fg">{message}</p>}

    <RegistrationActivity seasonId={season.id} />

    <section aria-label="Window and limits" className="space-y-3">
      <h4 className="display m-0 text-base">Window and limits</h4>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[['opens_at', 'Registration opens'], ['closes_at', 'Registration closes'], ['teaming_closes_at', 'Teaming closes']].map(([key, label]) => <label key={key} className={`block ${labelClass}`}>{label}
          <input type="datetime-local" value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} mt-1`} /></label>)}
      </div>
      <p className="text-note text-fg-secondary">After the close time the server refuses new registrations and edits. There is no capacity and no waitlist.</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[['squad_min', 'Minimum squad'], ['squad_max', 'Maximum squad'], ['max_teams', 'Team limit (optional)']].map(([key, label]) => <label key={key} className={`block ${labelClass}`}>{label}
          <input inputMode="numeric" value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} mt-1`} /></label>)}
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.captain_applications} onChange={(e) => setSettings({ ...settings, captain_applications: e.target.checked })} /> Applicants may ask to captain a team</label>
      <label className={`block ${labelClass}`}>Allowed roll numbers (one pattern per line, empty allows everyone)
        <textarea rows={3} value={settings.roll_patterns} onChange={(e) => setSettings({ ...settings, roll_patterns: e.target.value })} className={`${inputClass} mt-1 font-mono text-sm normal-case tracking-normal`} /></label>
      <button type="button" onClick={saveSettings} disabled={busy || !settingsDirty} className={primaryButton}><Save size={13} /> Save settings</button>
    </section>

    <section aria-label="Hostels" className="space-y-3">
      <h4 className="display m-0 text-base">Hostels</h4>
      {!data.hostels.length ? <p className="text-sm text-fg-secondary">No hostels yet. Applicants who live in a hostel pick one from this list.</p>
        : <ul aria-label="Hostel list" className="space-y-2">{data.hostels.map((h) => <li key={h.id} className="flex items-center justify-between gap-2 rounded-input border border-rule p-2 text-sm">
          <span className={h.retired_at ? 'text-fg-muted line-through' : ''}>{h.name}</span>
          <button type="button" disabled={busy} className={ghostButton} onClick={() => saveHostel({ id: h.id, name: h.name, retired: !h.retired_at })}>{h.retired_at ? 'Bring back' : 'Retire'}</button>
        </li>)}</ul>}
      <div className="flex gap-2">
        <input aria-label="New hostel name" value={hostel} maxLength={80} onChange={(e) => setHostel(e.target.value)} className={inputClass} />
        <button type="button" disabled={busy || !hostel.trim()} className={ghostButton} onClick={() => saveHostel({ name: hostel })}><Plus size={13} /> Add hostel</button>
      </div>
    </section>

    <section aria-label="Form" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="display m-0 text-base">Registration form</h4>
        <span className="rounded-full border border-rule px-3 py-1 text-note display tracking-normal text-fg-muted">{formStatus}</span>
      </div>
      <p className="text-note text-fg-secondary">Legal name and roll number come from the applicant&apos;s verified identity. Answers are private to the applicant and dictators.</p>
      {data.copyFrom.length > 0 && <div className="flex flex-wrap items-end gap-2">
        <label className={labelClass}>Copy the form of another season
          <select value={source} onChange={(e) => setSource(e.target.value)} className={`${inputClass} mt-1`}><option value="">Choose a season</option>{data.copyFrom.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <button type="button" disabled={busy || !source} className={ghostButton} onClick={copy}><Copy size={13} /> Copy</button>
      </div>}
      <ul aria-label="Fields" className="space-y-3">{FIELD_KEYS.filter((key) => key !== 'residence').map((key) => <FieldRow key={key} fieldKey={key} field={form.fields[key]} fields={form.fields} questions={form.questions} onChange={(f) => setField(key, f)} />)}</ul>
      <h4 className="display m-0 text-base">Your own questions</h4>
      {!form.questions.length ? <p className="text-sm text-fg-secondary">No custom questions.</p>
        : <ol aria-label="Questions" className="space-y-3">{form.questions.map((q, i) => <QuestionRow key={q.id} q={q} index={i} count={form.questions.length} fields={form.fields} questions={form.questions}
          onChange={(next) => setQuestion(i, next)} onMove={(offset) => moveQuestion(i, offset)} onRemove={() => setForm({ ...form, questions: form.questions.filter((_, j) => j !== i) })} />)}</ol>}
      <button type="button" disabled={form.questions.length >= 30} className={ghostButton} onClick={() => setForm({ ...form, questions: [...form.questions, newQuestion(form.questions)] })}><Plus size={13} /> Add question</button>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={saveDraft} disabled={busy || !formDirty} className={primaryButton}>{busy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save draft</button>
        <button type="button" onClick={publish} disabled={busy || formDirty || formStatus.startsWith('Matches') || !data.draft} className={ghostButton}><Send size={13} /> Publish</button>
      </div>
      {data.versions.length > 0 && <ul aria-label="Published versions" className="space-y-1 text-xs text-fg-muted">{data.versions.map((v) => <li key={v.id}><Check size={11} className="inline" /> <b className="text-fg">Version {v.version}</b> · {when(v.published_at)}</li>)}</ul>}
    </section>
  </section>;
}
