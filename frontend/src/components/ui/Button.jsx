/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import { cn } from '../../utils/cn';

export const VARIANTS = {
  // One primary action per area.
  primary: 'rounded-tray border border-accent bg-accent px-6 text-fg-on-accent hover:border-accent-hover hover:bg-accent-hover',
  secondary: 'rounded-pill border border-rule bg-transparent px-5 text-fg hover:bg-surface-row-hover',
  danger: 'rounded-pill border border-danger bg-transparent px-5 text-fg hover:bg-surface-row-hover',
};

// The look every button shares, for the few native buttons that keep their own behaviour (controls.js).
export const BUTTON_BASE = 'display press inline-flex min-h-target items-center justify-center gap-2 py-2 text-base no-underline';
const SPIN_AFTER_MS = 300;
const SPIN_AT_LEAST_MS = 400;

// A link when it has `href`, else a button. A disabled control keeps focus and says why (`reason`). While `loading` it
// keeps its label (the words never jump), and a spinner joins after 300 ms; once shown it stays at least 400 ms.
export function Button({ variant = 'secondary', href, onClick, arrow = false, loading = false, disabled = false, reason, className, children, ...rest }) {
  const reasonId = useId();
  const [spin, setSpin] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (loading) {
      const timer = setTimeout(() => { since.current = Date.now(); setSpin(true); }, SPIN_AFTER_MS);
      return () => clearTimeout(timer);
    }
    if (!spin) return undefined;
    const timer = setTimeout(() => setSpin(false), Math.max(0, SPIN_AT_LEAST_MS - (Date.now() - since.current)));
    return () => clearTimeout(timer);
  }, [loading, spin]);
  const blocked = disabled || loading;
  const handle = (event) => {
    if (blocked) { event.preventDefault(); return; }
    onClick?.(event);
  };
  const classes = cn(BUTTON_BASE, VARIANTS[variant], disabled && 'cursor-not-allowed opacity-55', className);
  const content = (
    <>
      {children}
      {spin && <LoaderCircle aria-label="Working" className="size-4 motion-safe:animate-spin" />}
      {arrow && !spin && <ArrowRight aria-hidden="true" className="size-4" />}
    </>
  );
  const shared = { className: classes, 'aria-disabled': blocked || undefined, 'aria-describedby': disabled && reason ? reasonId : undefined, onClick: handle, ...rest };
  const control = href ? <Link to={href} {...shared}>{content}</Link> : <button type="button" {...shared}>{content}</button>;
  // The wrapper depends on `reason` alone, so enabling the control never remounts it (and loses focus).
  if (!reason) return control;
  return (
    <span className="font-body inline-grid justify-items-start gap-1">
      {control}
      {disabled && <span id={reasonId} className="text-note text-fg-secondary">{reason}</span>}
    </span>
  );
}
