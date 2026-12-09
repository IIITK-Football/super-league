import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { fetchApi } from '../hooks/useApi';
import { Button, EmptyState } from '../components/ui';
import { PageSkeleton } from '../components/ui/states';

// A division's share link (/go/<division>[/<season>]): it opens the match the dictator chose, else the live match, else
// the next one, else the fixtures. The preview of the same link is built from the same answer.
export function ShareRedirect() {
  const { division, season } = useParams();
  const [state, setState] = useState({ to: null, failed: false });
  useEffect(() => {
    let current = true;
    fetchApi(`/share/target?${new URLSearchParams(season ? { division, season } : { division })}`)
      .then((r) => current && setState({ to: r.data.destination, failed: false }))
      .catch(() => current && setState({ to: null, failed: true }));
    return () => { current = false; };
  }, [division, season]);
  if (state.to) return <Navigate to={state.to} replace />;
  if (state.failed) return <EmptyState body="That link is not available." action={<Button href="/">Go to the home page</Button>} />;
  return <PageSkeleton label="Opening the match" />;
}
