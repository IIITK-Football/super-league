import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// The season a visitor lands on in a division: its current season, else the newest.
const landingSeason = (seasons) => {
  const list = seasons ?? [];
  const current = list.find((s) => s.is_current);
  if (current) return current.slug;
  return [...list].sort((a, b) => String(b.starts_on ?? '').localeCompare(String(a.starts_on ?? '')) || String(b.slug).localeCompare(String(a.slug)))[0]?.slug ?? null;
};

const columns = 'id, slug, name, short_name, logo_url, primary_color, sort_order, archived_at';

const readDivisions = async (publicOnly, withSeasons) => {
  let query = supabase.from('divisions').select(withSeasons ? `${columns}, seasons(slug, is_current, starts_on)` : columns);
  if (publicOnly) query = query.eq('visibility', 'public').is('archived_at', null);
  if (withSeasons) query = query.eq('seasons.visibility', 'public').is('seasons.archived_at', null);
  const { data, error } = await query.order('sort_order', { ascending: true }).order('name', { ascending: true });
  const divisions = (data || []).filter((d) => !d.archived_at)
    .map((d) => (withSeasons ? { ...d, landing_season: landingSeason(d.seasons), seasons: undefined } : d));
  return { divisions, loading: false, error: error?.message || '' };
};

// The public navigation is on every page, so its read is shared by callers and kept for a minute. Only that read:
// dashboard tools (including a public-only list inside them) read every time, so they never show a stale answer.
const KEEP_MS = 60_000;
let kept = null; // { at, promise, value }

export const clearDivisionsCache = () => { kept = null; };

const fresh = () => (kept && Date.now() - kept.at < KEEP_MS ? kept : null);

const navigationDivisions = () => {
  if (fresh()) return kept.promise;
  const entry = { at: Date.now(), value: null };
  const drop = () => { if (kept === entry) kept = null; };
  entry.promise = readDivisions(true, true).then((value) => {
    if (value.error) drop();
    else entry.value = value;
    return value;
  }, (error) => { drop(); throw error; });
  kept = entry;
  return entry.promise;
};

// The divisions the viewer may see, in their configured order (row level security hides hidden or archived
// divisions from everyone but dictators). Divisions are data, so tools list them instead of hard-coding them.
// `withSeasons` adds each division's `landing_season` slug, so a link can name the division and a season.
export function useDivisions({ publicOnly = false, withSeasons = false } = {}) {
  const shared = publicOnly && withSeasons;
  const [state, setState] = useState(() => (shared && fresh()?.value) || { divisions: [], loading: true, error: '' });
  useEffect(() => {
    let cancelled = false;
    (shared ? navigationDivisions() : readDivisions(publicOnly, withSeasons))
      .then((value) => { if (!cancelled) setState(value); });
    return () => { cancelled = true; };
  }, [shared, publicOnly, withSeasons]);
  return state;
}
