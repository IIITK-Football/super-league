/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The frame every home section sits in, and one request's states inside it.
import { ErrorState, Skeleton } from '../../../components/ui';

export const Block = ({ children }) => <section className="font-body mx-auto w-full max-w-content px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg">{children}</section>;

// One request's states, inside the frame of what it fills.
export function Loaded({ request, thing, shape, children }) {
  if (request.loading) return <Skeleton shape={shape} label={`Loading ${thing}`} />;
  if (request.failure) return <ErrorState thing={thing} onRetry={request.refetch} />;
  return children(request.data?.data);
}

