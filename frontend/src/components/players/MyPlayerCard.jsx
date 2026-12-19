/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { CardEditor } from './CardEditor';

// "Your player card" on /profile: the player identity a dictator linked to the signed-in account (my_player). The
// player changes only their portrait and preferred foot (update_my_player); name, rating, stats and play style are
// shown but set by captains and dictators. A new portrait uploads to the player's own key, then goes live when saved,
// and every change is recorded in the audit history. Unlinked accounts see how to get linked.
// `reveal` changes each time the reader asks for their card: the section then scrolls into view once it has loaded.
export default function MyPlayerCard({ reveal }) {
  const top = useRef(null);
  const [state, setState] = useState({ status: 'loading', player: null, error: '' });

  const load = useCallback(async () => {
    // A reload after a save keeps the editor (and its confirmation) on screen.
    setState((s) => (s.player ? s : { ...s, status: 'loading', error: '' }));
    const { data, error: err } = await supabase.rpc('my_player');
    if (err) { setState({ status: 'error', player: null, error: err.message || 'Your player card could not be loaded.' }); return; }
    setState({ status: data ? 'linked' : 'unlinked', player: data, error: '' });
  }, []);
  useEffect(() => { load(); }, [load]);
  const loaded = state.status !== 'loading';
  useEffect(() => { if (reveal && loaded) top.current?.scrollIntoView?.({ block: 'start' }); }, [reveal, loaded]);

  if (state.status === 'loading') return <section ref={top} aria-label="Your player card" aria-busy="true" className="scroll-mt-20 space-y-3">
    <h2 className="display m-0 text-card-title">Your player card</h2>
    <div className="h-[260px] w-[200px] motion-safe:animate-pulse rounded-card bg-surface-card" />
  </section>;
  if (state.status === 'error') return <section ref={top} aria-label="Your player card" className="scroll-mt-20 space-y-3">
    <h2 className="display m-0 text-card-title">Your player card</h2>
    <p role="alert" className="text-sm text-danger">{state.error} <button type="button" onClick={load} className="underline">Try again</button></p>
  </section>;
  if (state.status === 'unlinked') return <section ref={top} aria-label="Your player card" className="scroll-mt-20 space-y-2">
    <h2 className="display m-0 text-card-title">Your player card</h2>
    <p className="text-sm text-fg-secondary">No player is linked to your account. If you play in a division, ask a dictator to link your player to this account.</p>
  </section>;

  const player = state.player;
  return <section ref={top} aria-label="Your player card" className="grid scroll-mt-20 gap-6">
    <h2 className="display m-0 text-card-title">Your player card</h2>
    <p className="m-0 text-xs text-fg-secondary">You can change your display name, rating, stats, preferred foot, play style and portrait. Your team, position and jersey are set by your captain or a dictator.</p>
    {player.email && <p className="m-0 text-sm text-fg-muted">Email: <span className="font-bold text-fg">{player.email}</span> <span className="text-xs text-fg-secondary">(your sign-in email; it cannot be changed here)</span></p>}
    <CardEditor player={player} position={player.seasons?.find((s) => s.is_current && s.position)?.position || player.seasons?.find((s) => s.position)?.position} onSaved={load} />
    {player.seasons?.length > 0 && <div>
      <p className="text-note display tracking-normal text-fg-secondary">Seasons</p>
      <ul aria-label="Your seasons" className="mt-1 space-y-1 text-sm text-fg-muted">
        {player.seasons.map((s, i) => <li key={i}>{s.division} · {s.season}{s.is_current ? ' (current)' : ''}: {s.team}{s.jersey_number != null ? ` · #${s.jersey_number}` : ''}{s.position ? ` · ${s.position}` : ''}</li>)}
      </ul>
    </div>}
  </section>;
}
