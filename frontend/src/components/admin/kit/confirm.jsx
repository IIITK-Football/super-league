/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A question that needs an answer before something irreversible happens: "Publish this form?", "Refuse Asha?".
// `const confirm = useConfirm(); if (await confirm({ title, body, confirmLabel, danger })) …`. It sits above any
// panel, takes focus on the safe choice, and Escape or the backdrop answers no.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { primaryClass, secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [ask, setAsk] = useState(null);
  const confirm = useCallback((options) => new Promise((resolve) => setAsk({ ...options, resolve })), []);
  const answer = (value) => { ask?.resolve(value); setAsk(null); };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {ask && <ConfirmDialog ask={ask} onAnswer={answer} />}
    </ConfirmContext.Provider>
  );
}

// Without a provider (a component tested alone) the browser's own dialog answers.
export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  return confirm ?? (async ({ title, body }) => window.confirm([title, body].filter(Boolean).join('\n\n')));
}

function ConfirmDialog({ ask, onAnswer }) {
  const safe = useRef(null);
  const box = useRef(null);
  useEffect(() => {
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
  }, [onAnswer]);
  return createPortal(
    <div className="sl-root fixed inset-0 z-30 grid place-items-center p-4">
      <div aria-hidden="true" className="absolute inset-0 bg-black/70" onClick={() => onAnswer(false)} />
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby={ask.body ? 'confirm-body' : undefined}
        className="relative grid w-full max-w-[420px] gap-4 rounded-card border border-outline bg-surface-card p-5 shadow-(--elevation-3)">
        <h2 id="confirm-title" className="display m-0 text-card-title">{ask.title}</h2>
        {ask.body && <p id="confirm-body" className="m-0 text-cell text-fg-muted">{ask.body}</p>}
        <div className="flex flex-wrap justify-end gap-3 pt-1">
          <button ref={safe} type="button" className={secondaryClass} onClick={() => onAnswer(false)}>{ask.cancelLabel ?? 'Cancel'}</button>
          <button type="button" className={cn(primaryClass, ask.danger && 'border-danger bg-danger text-fg hover:border-danger hover:bg-danger/85')}
            onClick={() => onAnswer(true)}>{ask.confirmLabel ?? 'Confirm'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
