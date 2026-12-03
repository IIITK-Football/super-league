import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// The season a visitor lands on in a division: its current season, else the newest.
const landingSeason = (seasons) => {
  const list = seasons ?? [];
  const current = list.find((s) => s.is_current);
  if (current) return current.slug;
  return [...list].sort((a, b) => String(b.starts_on ?? '').localeCompare(String(a.starts_on ?? '')) || String(b.slug).localeCompare(String(a.slug)))[0]?.slug ?? null;
};

// The divisions the viewer may see, in their configured order (row level security hides hidden or archived
// divisions from everyone but dictators). Divisions are data, so tools list them instead of hard-coding them.
// `withSeasons` adds each division's `landing_season` slug, so a link can name the division and a season.
export function useDivisions({ publicOnly = false, withSeasons = false } = {}) {
  const [state, setState] = useState({ divisions: [], loading: true, error: '' });
  useEffect(() => {
    let cancelled = false;
    const columns = 'id, slug, name, short_name, logo_url, primary_color, sort_order, archived_at';
    let query = supabase.from('divisions').select(withSeasons ? `${columns}, seasons(slug, is_current, starts_on)` : columns);
    if (publicOnly) query = query.eq('visibility', 'public').is('archived_at', null);
    if (withSeasons) query = query.eq('seasons.visibility', 'public').is('seasons.archived_at', null);
    query.order('sort_order', { ascending: true }).order('name', { ascending: true })
      .then(({ data, error }) => {
        if (cancelled) return;
        const divisions = (data || []).filter((d) => !d.archived_at)
          .map((d) => (withSeasons ? { ...d, landing_season: landingSeason(d.seasons), seasons: undefined } : d));
        setState({ divisions, loading: false, error: error?.message || '' });
      });
    return () => { cancelled = true; };
  }, [publicOnly, withSeasons]);
  return state;
}
