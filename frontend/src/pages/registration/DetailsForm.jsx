/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Field } from '../../components/ui';
import { Choices } from '../../components/ui/Choices';
import { FOOT_CHOICES, POSITIONS, POSITION_LINES, RESIDENCE_CHOICES, labelOf, visibility } from '../../lib/registrationAnswers';

const caption = 'text-label font-bold uppercase text-fg-secondary';

const optional = (field, text) => (field.mode === 'required' ? text : `${text} (optional)`);

// The season's form, as the dictator configured it: hidden fields and unmet conditions are not drawn.
// `only` draws just those fields and questions (one question at a time).
export function DetailsForm({ form, hostels, answers, roll, errors, onChange, hide = [], only }) {
  const visible = visibility(form, answers, roll);
  for (const key of hide) visible[key] = false;
  if (only) for (const key of Object.keys(visible)) if (!only.includes(key)) visible[key] = false;
  visible.residence = false; // never asked: everyone lives in a hostel
  const set = (key, value) => onChange({ ...answers, [key]: value });
  const setCustom = (id, value) => onChange({ ...answers, custom: { ...answers.custom, [id]: value } });
  const f = form.fields;
  const help = (key) => f[key]?.help;
  // One question at a time: the prompt above names it, so the label is for assistive technology only.
  const quiet = Boolean(only);
  return (
    <div className="grid gap-6">
      {visible.phone && <Field big={quiet} hideLabel={quiet} label={optional(f.phone, labelOf('phone', f.phone))} type="tel" inputMode="tel" autoComplete="tel" value={answers.phone}
        onChange={(e) => set('phone', e.target.value)} error={errors.phone} />}
      {visible.phone && !quiet && help('phone') && !errors.phone && <p className="-mt-4 m-0 text-note text-fg-secondary">{help('phone')}</p>}
      {visible.residence && <Choices hideLabel={quiet} label={labelOf('residence', f.residence)} required={f.residence.mode === 'required'} choices={RESIDENCE_CHOICES}
        value={answers.residence} onChange={(v) => set('residence', v)} error={errors.residence} help={quiet ? null : help('residence')} />}
      {visible.hostel && <Choices hideLabel={quiet} label={labelOf('hostel', f.hostel)} required={f.hostel.mode === 'required'}
        choices={hostels.map((h) => ({ value: h.id, label: h.name }))} value={answers.hostel || ''} onChange={(v) => set('hostel', v)} error={errors.hostel} help={quiet ? null : help('hostel')} />}
      {visible.positions && <Choices hideLabel={quiet} label={labelOf('positions', f.positions)} required={f.positions.mode === 'required'} groups={POSITION_LINES}
        choices={POSITIONS.map((p) => ({ value: p, label: p }))} value={answers.positions[0] || ''} onChange={(v) => set('positions', v ? [v] : [])} error={errors.positions} help={quiet ? null : help('positions')} />}
      {visible.foot && <Choices hideLabel={quiet} label={labelOf('foot', f.foot)} required={f.foot.mode === 'required'} choices={FOOT_CHOICES} value={answers.foot} onChange={(v) => set('foot', v)} error={errors.foot} help={quiet ? null : help('foot')} />}
      {visible.jersey && <Field big={quiet} hideLabel={quiet} label={optional(f.jersey, labelOf('jersey', f.jersey))} inputMode="numeric" autoComplete="off" value={answers.jersey}
        onChange={(e) => set('jersey', e.target.value.replace(/\D/g, '').slice(0, 2))} error={errors.jersey} />}
      {form.questions.filter((q) => visible[q.id]).map((q) => {
        const value = answers.custom?.[q.id];
        const label = q.required ? q.label : `${q.label} (optional)`;
        if (q.type === 'choice') return <Choices key={q.id} hideLabel={quiet} label={q.label} required={q.required} choices={q.options.map((o) => ({ value: o, label: o }))} value={value || ''} onChange={(v) => setCustom(q.id, v)} error={errors[q.id]} help={quiet ? null : q.help} />;
        if (q.type === 'multichoice') return <Choices key={q.id} hideLabel={quiet} label={q.label} required={q.required} multiple choices={q.options.map((o) => ({ value: o, label: o }))} value={value || []} onChange={(v) => setCustom(q.id, v)} error={errors[q.id]} help={quiet ? null : q.help} />;
        if (q.type === 'yesno') return <Choices key={q.id} hideLabel={quiet} label={q.label} required={q.required} choices={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} value={value || ''} onChange={(v) => setCustom(q.id, v)} error={errors[q.id]} help={quiet ? null : q.help} />;
        if (q.type === 'longtext') return (
          <div key={q.id} className="font-body grid gap-2">
            <label className={quiet ? 'sr-only' : caption} htmlFor={`q-${q.id}`}>{label}</label>
            <textarea id={`q-${q.id}`} rows={4} value={value || ''} placeholder={q.placeholder} onChange={(e) => setCustom(q.id, e.target.value)}
              aria-invalid={errors[q.id] ? true : undefined} className="w-full rounded-input border border-surface-input bg-surface-input p-4 text-base text-fg aria-[invalid=true]:border-danger" />
            {(errors[q.id] || q.help) && <p className="m-0 text-cell text-fg">{errors[q.id] || q.help}</p>}
          </div>
        );
        return <Field key={q.id} big={quiet} hideLabel={quiet} label={label} type={q.type === 'date' ? 'date' : 'text'} inputMode={q.type === 'number' ? 'numeric' : undefined}
          placeholder={q.placeholder} value={value ?? ''} onChange={(e) => setCustom(q.id, e.target.value)} error={errors[q.id]} />;
      })}
    </div>
  );
}
