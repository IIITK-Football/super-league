import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Button, EmptyState } from '../components/ui';
import { PageSkeleton } from '../components/ui/states';
import { keptShareMeta } from '../lib/share';

// A short link (/s/<code>): the page was served with the target's preview; here the address becomes the full path.
export function ShortLink() {
  const { code } = useParams();
  const [state, setState] = useState({ to: null, failed: false });
  useEffect(() => {
    let current = true;
    keptShareMeta('short', { code })
      .then((meta) => current && setState({ to: meta?.path ?? null, failed: !meta?.path }))
      .catch(() => current && setState({ to: null, failed: true }));
    return () => { current = false; };
  }, [code]);
  if (state.to) return <Navigate to={state.to} replace />;
  if (state.failed) return <EmptyState body="That link is not available." action={<Button href="/">Go to the home page</Button>} />;
  return <PageSkeleton label="Opening the link" />;
}
