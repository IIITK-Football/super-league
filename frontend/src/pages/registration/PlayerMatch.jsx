/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Choices, Field } from '../../components/ui';

// "Have you played in Super League before?" Yes opens a search of the players no account is linked to; the person picks
// their own record (name and latest team), and an organiser confirms it with one click. When they cannot find themselves
// they say which season and team instead.
export function PlayerMatch({ identity, onChange, scope, lockedYes = false }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (identity.played !== 'yes' || identity.claim || identity.cannotFind || query.trim().length < 3) { setResults(null); return undefined; }
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const r = await fetchApi(`/registration/players?${scope}&q=${encodeURIComponent(query.trim())}`);
        if (live) { setResults(r.data); setFailed(false); }
      } catch { if (live) setFailed(true); }
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, identity.played, identity.claim, identity.cannotFind, scope]);

  const set = (patch) => onChange({ ...identity, ...patch });
  return (
    <div className="grid gap-5">
      {!lockedYes && <Choices label="Have you played in Super League before?" required choices={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No, first time' }]}
        value={identity.played} onChange={(v) => set({ played: v, claim: null, cannotFind: false })} />}
      {identity.played === 'yes' && identity.claim && (
        <div className="grid gap-2 border-l-2 border-accent pl-4" role="status">
          <p className="m-0 text-base text-fg">{identity.claim.name}</p>
          {identity.claim.place && <p className="m-0 text-cell text-fg-secondary">{identity.claim.place}</p>}
          <p className="m-0 text-note text-fg-secondary">An organiser checks this match before you continue registration.</p>
          <div><button type="button" onClick={() => set({ claim: null })} className="display min-h-target text-pill text-accent hover:text-accent-hover">Not me</button></div>
        </div>
      )}
      {identity.played === 'yes' && !identity.claim && !identity.cannotFind && (
        <div className="grid gap-3">
          <Field label="Search for your name" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Start typing your name" />
          {failed && <p role="alert" className="m-0 text-cell text-fg">The search failed. Try again.</p>}
          {results?.length > 0 && (
            <ul className="m-0 grid list-none gap-2 p-0">
              {results.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => set({ claim: p })}
                    className="grid min-h-target w-full gap-1 border border-rule px-4 py-3 text-left transition-colors duration-100 hover:border-accent">
                    <span className="text-base text-fg">{p.name}</span>
                    {p.place && <span className="text-cell text-fg-secondary">{p.place}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results && results.length === 0 && <p className="m-0 text-cell text-fg-secondary">No unclaimed player has that name.</p>}
          <div><button type="button" onClick={() => set({ cannotFind: true })} className="display min-h-target text-pill text-accent hover:text-accent-hover">I cannot find myself</button></div>
        </div>
      )}
      {identity.played === 'yes' && identity.cannotFind && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Season (for example 2025)" maxLength={40} value={identity.played_season} onChange={(e) => set({ played_season: e.target.value })} />
          <Field label="Team" maxLength={80} value={identity.played_team} onChange={(e) => set({ played_team: e.target.value })} />
          <div><Button onClick={() => set({ cannotFind: false })}>Search again</Button></div>
        </div>
      )}
    </div>
  );
}
