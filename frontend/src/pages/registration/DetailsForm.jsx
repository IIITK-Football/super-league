/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Field } from '../../components/ui';
import { cn } from '../../utils/cn';
import { FOOT_CHOICES, POSITIONS, RESIDENCE_CHOICES, labelOf, visibility } from '../../lib/registrationAnswers';

const caption = 'text-label font-bold uppercase text-fg-secondary';

// A set of choices drawn as pills. `multiple` toggles several; otherwise one is chosen.
export function Choices({ label, choices, value, onChange, multiple = false, max, error, help, required }) {
  const picked = multiple ? value || [] : value;
  const choose = (v) => {
    if (!multiple) { onChange(v === picked ? '' : v); return; }
    onChange(picked.includes(v) ? picked.filter((x) => x !== v) : (max && picked.length >= max ? [...picked.slice(1), v] : [...picked, v]));
  };
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className={cn(caption, 'mb-2 p-0')}>{label}{required ? '' : ' (optional)'}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((c) => {
          const on = multiple ? picked.includes(c.value) : picked === c.value;
          return <button key={c.value} type="button" aria-pressed={on} onClick={() => choose(c.value)}
            className={cn('display min-h-target rounded-pill border px-4 text-pill transition-colors duration-100 laptop:text-base',
              on ? 'border-accent bg-accent text-fg-on-accent' : 'border-rule bg-transparent text-fg-secondary hover:text-fg')}>{c.label}</button>;
        })}
      </div>
      {help && !error && <p className="m-0 text-note text-fg-secondary">{help}</p>}
      {error && <p role="alert" className="m-0 flex items-center gap-2 text-cell text-fg"><span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{error}</p>}
    </fieldset>
  );
}

const optional = (field, text) => (field.mode === 'required' ? text : `${text} (optional)`);

// The season's form, as the dictator configured it: hidden fields and unmet conditions are not drawn.
// Contact details already on the account, as read-only rows with a way to change them.
export function KnownDetails({ rows, onChange }) {
  return (
    <div className="grid gap-3 border border-rule p-4">
      <dl className="m-0 grid gap-2 text-cell">
        {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3"><dt className={caption}>{k}</dt><dd className="m-0 text-fg">{v}</dd></div>)}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-note text-fg-secondary">Saved to your account. You will not be asked again.</p>
        <button type="button" onClick={onChange} className="display min-h-target text-pill text-accent hover:text-accent-hover">Change</button>
      </div>
    </div>
  );
}

export function DetailsForm({ form, hostels, answers, roll, errors, onChange, hide = [] }) {
  const visible = visibility(form, answers, roll);
  for (const key of hide) visible[key] = false;
  const set = (key, value) => onChange({ ...answers, [key]: value });
  const setCustom = (id, value) => onChange({ ...answers, custom: { ...answers.custom, [id]: value } });
  const f = form.fields;
  const help = (key) => f[key]?.help;
  return (
    <div className="grid gap-6">
      {visible.phone && <Field label={optional(f.phone, labelOf('phone', f.phone))} type="tel" inputMode="tel" autoComplete="tel" value={answers.phone}
        onChange={(e) => set('phone', e.target.value)} error={errors.phone} placeholder="98765 43210" />}
      {visible.phone && help('phone') && !errors.phone && <p className="-mt-4 m-0 text-note text-fg-secondary">{help('phone')}</p>}
      {visible.residence && <Choices label={labelOf('residence', f.residence)} required={f.residence.mode === 'required'} choices={RESIDENCE_CHOICES}
        value={answers.residence} onChange={(v) => set('residence', v)} error={errors.residence} help={help('residence')} />}
      {visible.hostel && <Field label={optional(f.hostel, labelOf('hostel', f.hostel))} value={answers.hostel} onChange={(e) => set('hostel', e.target.value)} error={errors.hostel}
        options={[{ value: '', label: 'Choose your hostel' }, ...hostels.map((h) => ({ value: h.id, label: h.name }))]} />}
      {visible.room && <Field label={optional(f.room, labelOf('room', f.room))} inputMode="text" autoComplete="off" value={answers.room} onChange={(e) => set('room', e.target.value)} error={errors.room} />}
      {visible.positions && <Choices label={labelOf('positions', f.positions)} required={f.positions.mode === 'required'} multiple max={2}
        choices={POSITIONS.map((p) => ({ value: p, label: p }))} value={answers.positions} onChange={(v) => set('positions', v)} error={errors.positions} help={help('positions') || 'Up to two.'} />}
      {visible.foot && <Choices label={labelOf('foot', f.foot)} required={f.foot.mode === 'required'} choices={FOOT_CHOICES} value={answers.foot} onChange={(v) => set('foot', v)} error={errors.foot} help={help('foot')} />}
      {visible.jersey && <Field label={optional(f.jersey, labelOf('jersey', f.jersey))} inputMode="numeric" autoComplete="off" value={answers.jersey}
        onChange={(e) => set('jersey', e.target.value.replace(/\D/g, '').slice(0, 2))} error={errors.jersey} />}
      {form.questions.filter((q) => visible[q.id]).map((q) => {
        const value = answers.custom?.[q.id];
        const label = q.required ? q.label : `${q.label} (optional)`;
        if (q.type === 'choice') return <Choices key={q.id} label={q.label} required={q.required} choices={q.options.map((o) => ({ value: o, label: o }))} value={value || ''} onChange={(v) => setCustom(q.id, v)} error={errors[q.id]} help={q.help} />;
        if (q.type === 'multichoice') return <Choices key={q.id} label={q.label} required={q.required} multiple choices={q.options.map((o) => ({ value: o, label: o }))} value={value || []} onChange={(v) => setCustom(q.id, v)} error={errors[q.id]} help={q.help} />;
        if (q.type === 'yesno') return <Choices key={q.id} label={q.label} required={q.required} choices={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} value={value || ''} onChange={(v) => setCustom(q.id, v)} error={errors[q.id]} help={q.help} />;
        if (q.type === 'longtext') return (
          <div key={q.id} className="font-body grid gap-2">
            <label className={caption} htmlFor={`q-${q.id}`}>{label}</label>
            <textarea id={`q-${q.id}`} rows={4} value={value || ''} placeholder={q.placeholder} onChange={(e) => setCustom(q.id, e.target.value)}
              aria-invalid={errors[q.id] ? true : undefined} className="w-full rounded-input border border-surface-input bg-surface-input p-4 text-base text-fg aria-[invalid=true]:border-danger" />
            {(errors[q.id] || q.help) && <p className="m-0 text-cell text-fg">{errors[q.id] || q.help}</p>}
          </div>
        );
        return <Field key={q.id} label={label} type={q.type === 'date' ? 'date' : 'text'} inputMode={q.type === 'number' ? 'numeric' : undefined}
          placeholder={q.placeholder} value={value ?? ''} onChange={(e) => setCustom(q.id, e.target.value)} error={errors[q.id]} />;
      })}
    </div>
  );
}
