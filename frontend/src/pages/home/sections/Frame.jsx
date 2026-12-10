/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The frame every home section sits in, and one request's states inside it.
import { ErrorState, Skeleton, StaleNote } from '../../../components/ui';
import { staleClass } from '../../../components/ui/useStaleWhileLoading';

export const Block = ({ children }) => <section className="font-body mx-auto w-full max-w-content px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg">{children}</section>;

// One request's states, inside the frame of what it fills.
export function Loaded({ request, thing, shape, children }) {
  const hasSnapshot = 'refreshing' in request && !!request.data;
  if (request.loading && !hasSnapshot) return <Skeleton shape={shape} label={`Loading ${thing}`} />;
  if (request.failure && !hasSnapshot) return <ErrorState thing={thing} onRetry={request.refetch} />;
  const content = children(request.data?.data);
  if (!hasSnapshot) return content;
  return <div className={`grid gap-4 ${staleClass(request.refreshing)}`}>
    {request.staleSince && <StaleNote since={request.staleSince} />}
    {content}
  </div>;
}

