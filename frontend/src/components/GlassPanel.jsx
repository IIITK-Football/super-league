import { cn } from '../utils/cn';

// A card of the older pages, drawn as the design system draws one.
export function GlassPanel({ children, className = '', ...props }) {
  return (
    <div className={cn('rounded-card bg-surface-card', className)} {...props}>
      {children}
    </div>
  );
}
