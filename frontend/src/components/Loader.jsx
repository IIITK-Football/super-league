/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { PageSkeleton, Skeleton } from './ui/states';

// Older pages' loading state, drawn as the design system draws one: empty boxes, never a message. `text` only names
// the state for screen readers.
export function Loader({ text = 'Loading', fullScreen = false, className = '' }) {
  const label = text || 'Loading';
  return fullScreen ? <PageSkeleton label={label} className={className} /> : <Skeleton shape="card" label={label} className={`w-full ${className}`} />;
}
