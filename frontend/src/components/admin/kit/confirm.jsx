/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A question that needs an answer before something irreversible happens: "Publish this form?", "Refuse Asha?".
// `const confirm = useConfirm(); if (await confirm({ title, body, confirmLabel, danger })) …`. It sits above any
// panel, takes focus on the safe choice, and Escape or the backdrop answers no. On a phone it is a card at the bottom,
// in reach of the thumb, with the answer first and Cancel under it as full-width buttons; from tablet width it is
// centred. It rises in and fades out. With `fields` ([{ key, label, required, inputMode }]) it also asks for short text
// and answers with an object of the values (or false); a field with `equals` keeps the answer disabled until the typed
// text matches it (type the name to delete).
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Field } from '../../ui/Field';
import { createPortal } from 'react-dom';
import { primaryClass, secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { reducedMotion } from '../../ui/motion/presets';

const ConfirmContext = createContext(null);

const LEAVE_MS = 150;

export function ConfirmProvider({ children }) {
  const [ask, setAsk] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const confirm = useCallback((options) => new Promise((resolve) => { setLeaving(null); setAsk({ ...options, resolve }); }), []);
  const answer = useCallback((value) => {
    setAsk((current) => {
      if (!current) return current;
      current.resolve(value);
      if (!reducedMotion()) setLeaving(current);
      return null;
    });
  }, []);
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {ask && <ConfirmDialog ask={ask} onAnswer={answer} />}
      {!ask && leaving && <ConfirmDialog ask={leaving} leaving onAnswer={() => {}} />}
    </ConfirmContext.Provider>
  );
}

// Without a provider (a component tested alone) nothing is confirmed.
export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  return confirm ?? (async () => false);
}

function ConfirmDialog({ ask, onAnswer, leaving = false }) {
  const safe = useRef(null);
  const box = useRef(null);
  const [values, setValues] = useState({});
  const missing = (ask.fields ?? []).some((f) => (f.required && !String(values[f.key] ?? '').trim())
    || (f.equals != null && String(values[f.key] ?? '').trim().toLowerCase() !== String(f.equals).trim().toLowerCase()));
  useEffect(() => {
    if (leaving) return undefined;
    const opener = document.activeElement;
    safe.current?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onAnswer(false); }
      if (event.key !== 'Tab') return;
      const all = [...box.current.querySelectorAll('button')];
      const edge = event.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? all.at(-1) : all[0]).focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); opener?.focus?.(); };
  }, [onAnswer, leaving]);
  const wide = 'sm:min-h-target sm:w-auto';
  return createPortal(
    <div inert={leaving || undefined} className={cn('sl-root fixed inset-0 z-30 grid items-end p-2 pb-[max(8px,env(safe-area-inset-bottom))] sm:place-items-center sm:p-4',
      leaving ? 'animate-confirm-out' : 'animate-confirm-in')}>
      <div aria-hidden="true" className="confirm-backdrop absolute inset-0 bg-black/70" onClick={() => onAnswer(false)} />
      <div ref={box} role={leaving ? undefined : 'alertdialog'} aria-modal={leaving ? undefined : 'true'} aria-labelledby={leaving ? undefined : 'confirm-title'} aria-describedby={!leaving && ask.body ? 'confirm-body' : undefined}
        className="confirm-card relative grid w-full gap-4 rounded-card border border-outline bg-surface-card p-5 shadow-(--elevation-3) sm:max-w-[420px]">
        <h2 id={leaving ? undefined : 'confirm-title'} className="display m-0 text-card-title">{ask.title}</h2>
        {ask.body && <p id={leaving ? undefined : 'confirm-body'} className="m-0 text-cell text-fg-muted">{ask.body}</p>}
        {ask.fields && (
          <div className="grid gap-3">
            {ask.fields.map((f) => <Field key={f.key} label={f.label} inputMode={f.inputMode} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />)}
          </div>
        )}
        {/* Phone: the answer on top, Cancel under it, each the full width. Tablet and up: side by side, Cancel first. */}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap sm:justify-end sm:gap-3">
          <button ref={safe} type="button" className={cn(secondaryClass, 'min-h-[50px] w-full', wide)} onClick={() => onAnswer(false)}>{ask.cancelLabel ?? 'Cancel'}</button>
          <button type="button" className={cn(primaryClass, 'min-h-[50px] w-full', wide, ask.danger && 'border-danger bg-danger text-fg hover:border-danger hover:bg-danger/85')}
            disabled={missing}
            onClick={() => onAnswer(ask.fields ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v).trim()])) : true)}>{ask.confirmLabel ?? 'Confirm'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
