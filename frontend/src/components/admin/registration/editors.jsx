/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The editors a registration field or question opens in the panel: its requirement, label and help, a pattern with
// a test box, and when it is shown.
import { useState } from 'react';
import { fieldClass, fieldLabelClass, secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { FIELD_NAMES, FUT_KEYS, PATTERN_FIELDS, PRESETS, QUESTION_TYPES, conditionTargets, patternMatches, patternProblem } from '../registrationForm';

const MODES = [['hidden', 'Hidden'], ['optional', 'Optional'], ['required', 'Required']];
const label = `grid gap-2 ${fieldLabelClass}`;
const input = `${fieldClass} normal-case`;
const chip = (on) => cn('display inline-flex min-h-target items-center rounded-pill border px-4 text-pill transition-colors duration-(--duration-fast)',
  on ? 'border-accent bg-accent text-fg-on-accent' : 'border-rule text-fg hover:bg-surface-row-hover');

export const modeName = (mode) => MODES.find(([m]) => m === mode)?.[1] ?? mode;

// A pattern, the message shown when an answer does not match, presets, and a box that says pass or fail while typing.
export function PatternEditor({ name, pattern, message, onChange }) {
  const [sample, setSample] = useState('');
  const problem = pattern ? patternProblem(pattern) : null;
  const result = pattern && !problem && sample ? patternMatches(pattern, sample) : null;
  return (
    <fieldset className="m-0 grid grid-cols-1 gap-3 border-0 p-0">
      <legend className={`${fieldLabelClass} mb-2`}>Pattern</legend>
      <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <button key={p.label} type="button" className={chip(pattern === p.pattern)} onClick={() => onChange({ pattern: p.pattern, message: p.message })}>{p.label}</button>)}</div>
      <label className={label}>{name} pattern
        <input value={pattern || ''} onChange={(e) => onChange({ pattern: e.target.value || undefined, message })} className={`${input} font-mono text-cell`} spellCheck="false" />
      </label>
      {problem && <p role="alert" className="m-0 text-cell text-danger">{problem}</p>}
      <label className={label}>Message when it does not match
        <input value={message || ''} onChange={(e) => onChange({ pattern, message: e.target.value || undefined })} className={input} />
      </label>
      <label className={label}>Test a value
        <input value={sample} onChange={(e) => setSample(e.target.value)} aria-label={`Test a value for ${name}`} className={input} />
      </label>
      {result !== null && <p role="status" className={cn('m-0 text-cell', result ? 'text-accent' : 'text-danger')}>{result ? 'Matches.' : message || 'Does not match.'}</p>}
    </fieldset>
  );
}

export function ConditionEditor({ condition, targets, onChange }) {
  if (!condition) {
    return <button type="button" className={`${secondaryClass} justify-self-start`} disabled={!targets.length}
      onClick={() => onChange({ field: targets[0].value, op: targets[0].value === 'roll_number' ? 'prefix' : 'equals', value: '' })}>Only show when…</button>;
  }
  const roll = condition.field === 'roll_number';
  return (
    <fieldset aria-label="Condition" className="m-0 grid grid-cols-1 gap-3 border-0 p-0">
      <legend className={`${fieldLabelClass} mb-2`}>Shown only when</legend>
      <label className={label}>Answer<select value={condition.field} onChange={(e) => onChange({ ...condition, field: e.target.value, op: e.target.value === 'roll_number' ? 'prefix' : condition.op })} className={input}>
        {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
      <label className={label}>Is<select value={roll ? 'prefix' : condition.op} disabled={roll} onChange={(e) => onChange({ ...condition, op: e.target.value })} className={input}>
        <option value="equals">Equal to</option><option value="prefix">Starting with</option></select></label>
      <label className={label}>Value<input value={condition.value} onChange={(e) => onChange({ ...condition, value: e.target.value })} className={input} /></label>
      <button type="button" className={`${secondaryClass} justify-self-start`} onClick={() => onChange(undefined)}>Always show</button>
    </fieldset>
  );
}

export function FieldEditor({ fieldKey, field, fields, questions, onChange }) {
  const set = (patch) => onChange({ ...field, ...patch });
  const fixed = FUT_KEYS.includes(fieldKey);
  return (
    <div className="grid grid-cols-1 gap-5">
      {fixed ? <p className="m-0 text-cell text-fg-secondary">Always required: every player card needs it.</p> : (
        <div role="radiogroup" aria-label={`${FIELD_NAMES[fieldKey]} requirement`} className="flex flex-wrap gap-2">
          {MODES.map(([mode, text]) => <button key={mode} type="button" role="radio" aria-checked={field.mode === mode} onClick={() => set({ mode })} className={chip(field.mode === mode)}>{text}</button>)}
        </div>
      )}
      {field.mode !== 'hidden' && <>
        <label className={label}>Label<input value={field.label || ''} onChange={(e) => set({ label: e.target.value })} className={input} /></label>
        <label className={label}>Help text<input value={field.help || ''} onChange={(e) => set({ help: e.target.value })} className={input} /></label>
        {PATTERN_FIELDS.includes(fieldKey) && <PatternEditor name={FIELD_NAMES[fieldKey]} pattern={field.pattern} message={field.patternMessage} onChange={({ pattern, message }) => set({ pattern, patternMessage: message })} />}
        <ConditionEditor condition={field.condition} targets={conditionTargets(fields, questions, { field: fieldKey })} onChange={(condition) => set({ condition })} />
      </>}
    </div>
  );
}

export function QuestionEditor({ q, index, fields, questions, onChange }) {
  const set = (patch) => onChange({ ...q, ...patch });
  const typed = ['text', 'longtext'].includes(q.type);
  return (
    <div className="grid grid-cols-1 gap-5">
      <label className={label}>Question<input value={q.label} onChange={(e) => set({ label: e.target.value })} className={input} /></label>
      <label className={label}>Type<select value={q.type} onChange={(e) => set({ type: e.target.value })} className={input}>{QUESTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
      <label className={label}>Help text<input value={q.help || ''} onChange={(e) => set({ help: e.target.value })} className={input} /></label>
      <label className="flex min-h-target items-center gap-3 text-base text-fg"><input type="checkbox" checked={q.required} onChange={(e) => set({ required: e.target.checked })} className="size-5 accent-(--color-accent)" /> Required</label>
      {['choice', 'multichoice'].includes(q.type) && <label className={label}>Options, one per line
        <textarea rows={4} value={(q.options || []).join('\n')} onChange={(e) => set({ options: e.target.value.split('\n') })} className={`${input} py-3`} /></label>}
      {typed && <PatternEditor name={`Question ${index + 1}`} pattern={q.pattern} message={q.patternMessage} onChange={({ pattern, message }) => set({ pattern, patternMessage: message })} />}
      <ConditionEditor condition={q.condition} targets={conditionTargets(fields, questions, { index })} onChange={(condition) => set({ condition })} />
    </div>
  );
}
