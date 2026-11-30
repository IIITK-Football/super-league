/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import { cn } from '../../utils/cn';

const VARIANTS = {
  // One primary action per area.
  primary: 'rounded-tray border border-accent bg-accent px-6 text-fg-on-accent hover:border-accent-hover hover:bg-accent-hover',
  highlight: 'rounded-tray border border-highlight-fill bg-highlight-fill px-6 text-fg-on-chrome hover:border-highlight hover:bg-highlight',
  secondary: 'rounded-pill border border-rule bg-transparent px-5 text-fg hover:bg-surface-card',
  danger: 'rounded-pill border border-danger bg-transparent px-5 text-fg hover:bg-danger-bg',
};

// A link when it has `href`, else a button. A disabled control keeps focus and says why (`reason`).
export function Button({ variant = 'secondary', href, onClick, arrow = false, loading = false, disabled = false, reason, className, children, ...rest }) {
  const reasonId = useId();
  const [spin, setSpin] = useState(false);
  useEffect(() => {
    if (!loading) return undefined;
    const timer = setTimeout(() => setSpin(true), 300);
    return () => { clearTimeout(timer); setSpin(false); };
  }, [loading]);
  const blocked = disabled || loading;
  const handle = (event) => {
    if (blocked) { event.preventDefault(); return; }
    onClick?.(event);
  };
  const classes = cn('display inline-flex min-h-target items-center justify-center gap-2 py-2 text-base no-underline transition-colors duration-100',
    VARIANTS[variant], disabled && 'cursor-not-allowed opacity-55', className);
  const content = (
    <>
      {children}
      {loading && spin && <LoaderCircle aria-label="Working" className="size-4 motion-safe:animate-spin" />}
      {arrow && !(loading && spin) && <ArrowRight aria-hidden="true" className="size-4" />}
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
