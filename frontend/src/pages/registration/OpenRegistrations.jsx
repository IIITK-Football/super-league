import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { ErrorState, Skeleton } from '../../components/ui';
import { sectionPath } from '../../lib/routes';
import { supabase } from '../../lib/supabase';

function deadline(value) {
  return new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function OpenRegistrations() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ entries: [], loading: true, error: false });

  useEffect(() => {
    let active = true;
    supabase.rpc('open_registrations').then(({ data, error }) => {
      if (active) setState({ entries: data ?? [], loading: false, error: Boolean(error) });
    }, () => {
      if (active) setState({ entries: [], loading: false, error: true });
    });
    return () => { active = false; };
  }, [attempt]);

  let body;
  if (state.loading) body = <Skeleton shape="row" count={2} label="Loading open registrations" />;
  else if (state.error) {
    const retry = () => {
      setState({ entries: [], loading: true, error: false });
      setAttempt((value) => value + 1);
    };
    body = <ErrorState thing="open registrations" className="p-0" onRetry={retry} />;
  } else if (!state.entries.length) {
    body = <p className="m-0 text-cell text-fg-secondary">No registrations are open right now.</p>;
  } else {
    body = (
      <ul className="m-0 grid list-none divide-y divide-rule border-y border-rule p-0">
        {state.entries.map((entry) => (
          <li key={`${entry.division_slug}/${entry.season_slug}`}>
            <Link to={sectionPath(entry.division_slug, entry.season_slug, 'registration')}
              className="grid min-h-target grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-input px-2 py-3 text-fg no-underline hover:bg-surface-row-hover">
              <span className="grid min-w-0 gap-1">
                <span className="font-semibold [overflow-wrap:anywhere]">{entry.division_name} · {entry.season_name}</span>
                <span className="text-note text-fg-secondary">Closes {deadline(entry.closes_at)}</span>
              </span>
              <span className="flex items-center gap-1 text-note font-semibold text-accent">Open <ArrowUpRight size={14} aria-hidden="true" /></span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="open-registrations-heading" className="grid gap-4">
      <h2 id="open-registrations-heading" className="display m-0 text-card-title">Open registrations</h2>
      {body}
    </section>
  );
}
