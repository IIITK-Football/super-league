/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Which division and season the dictator is working on. It lives in the address:
//   /dictator/<division>/<season>/<page>[/<sub>]   the season's own work
//   /dictator/club/<page>[/<sub>]                  club-wide work
// so back, forward, reload and a shared link keep the place. Chosen once, in the bar, for every page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Check } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { Sheet } from '../../ui/Sheet';
import { cn } from '../../../utils/cn';

const ScopeContext = createContext(null);
export const CLUB = 'club';

// The parts of a dashboard address.
export function parseDashboardPath(pathname) {
  const parts = pathname.replace(/^\/dictator\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === CLUB) return { club: true, page: parts[1] ?? null, sub: parts[2] ?? null };
  return { club: false, division: parts[0] ?? null, season: parts[1] ?? null, page: parts[2] ?? null, sub: parts[3] ?? null };
}

// The season a division opens on: its current one, else the first listed.
export const landingSeason = (seasons) => seasons.find((s) => s.is_current) ?? seasons[0] ?? null;

export function DashboardScopeProvider({ children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const where = parseDashboardPath(pathname);
  const [divisions, setDivisions] = useState(null);
  const [seasons, setSeasons] = useState({});
  const [failure, setFailure] = useState('');
  const [remembered, setRemembered] = useState({ division: null, season: null });

  const loadDivisions = useCallback(async () => {
    const { data, error } = await supabase.from('divisions')
      .select('id, slug, name, short_name, visibility, archived_at, sort_order')
      .is('archived_at', null).order('sort_order', { ascending: true }).order('name', { ascending: true });
    if (error) { setFailure(error.message); return; }
    setFailure('');
    setDivisions(data ?? []);
  }, []);
  const loadSeasons = useCallback(async (divisionId) => {
    const { data, error } = await supabase.from('seasons')
      .select('id, slug, name, starts_on, ends_on, status, format, is_current, visibility, archived_at, sort_order, division_id')
      .eq('division_id', divisionId).is('archived_at', null)
      .order('sort_order', { ascending: true }).order('slug', { ascending: false });
    if (error) { setFailure(error.message); return; }
    setSeasons((all) => ({ ...all, [divisionId]: data ?? [] }));
  }, []);
  useEffect(() => { loadDivisions(); }, [loadDivisions]);

  // The division and season in the address, else the last ones used, else the first division's landing season.
  const wantedDivision = where.club ? remembered.division : where.division;
  const division = divisions ? (divisions.find((d) => d.slug === wantedDivision) ?? divisions[0] ?? null) : null;
  useEffect(() => { if (division && !seasons[division.id]) loadSeasons(division.id); }, [division, seasons, loadSeasons]);
  const divisionSeasons = division ? seasons[division.id] : undefined;
  const wantedSeason = where.club ? remembered.season : where.season;
  const season = divisionSeasons ? (divisionSeasons.find((s) => s.slug === wantedSeason) ?? landingSeason(divisionSeasons)) : null;
  useEffect(() => {
    if (division && season && (remembered.division !== division.slug || remembered.season !== season.slug)) {
      setRemembered({ division: division.slug, season: season.slug });
    }
  }, [division, season, remembered]);

  const seasonPath = useCallback((page = 'overview', sub, at = { division: division?.slug, season: season?.slug }) =>
    `/dictator/${encodeURIComponent(at.division)}/${encodeURIComponent(at.season)}/${page}${sub ? `/${sub}` : ''}`, [division, season]);
  const clubPath = (page, sub) => `/dictator/${CLUB}/${page}${sub ? `/${sub}` : ''}`;
  const ready = Boolean(divisions && (division === null || divisionSeasons));

  // Fill in an address that names too little (/dictator, a division alone, or a season that is gone).
  useEffect(() => {
    if (!ready || where.club || !division || !season) return;
    if (where.division !== division.slug || where.season !== season.slug || !where.page) {
      navigate(seasonPath(where.page ?? 'overview', where.sub), { replace: true });
    }
  }, [ready, where.club, where.division, where.season, where.page, where.sub, division, season, navigate, seasonPath]);

  const value = useMemo(() => ({
    where, divisions: divisions ?? [], seasons: divisionSeasons ?? [], division, season, ready, failure,
    seasonPath, clubPath,
    reload: async () => { await loadDivisions(); if (division) await loadSeasons(division.id); },
    seasonsOf: async (divisionId) => {
      if (!seasons[divisionId]) await loadSeasons(divisionId);
    },
    allSeasons: seasons,
    // The same page in another division and season.
    choose: (divisionSlug, seasonSlug) => navigate(seasonPath(where.club ? 'overview' : (where.page ?? 'overview'),
      where.club ? undefined : where.sub, { division: divisionSlug, season: seasonSlug })),
  }), [where, divisions, divisionSeasons, division, season, ready, failure, seasonPath, loadDivisions, loadSeasons, seasons, navigate]);
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useDashboardScope() {
  const scope = useContext(ScopeContext);
  if (!scope) throw new Error('useDashboardScope needs a DashboardScopeProvider');
  return scope;
}

// The bar's division and season: one control that opens every division with its seasons.
export function ScopePicker({ className }) {
  const scope = useDashboardScope();
  const [open, setOpen] = useState(false);
  const { divisions, division, season, allSeasons } = scope;
  useEffect(() => { if (open) divisions.forEach((d) => scope.seasonsOf(d.id)); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = division ? `${division.short_name || division.name}${season ? ` · ${season.name}` : ''}` : 'Choose a division';
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        aria-label={`Division and season: ${division?.name ?? 'none'}${season ? `, ${season.name}` : ''}`}
        className={cn('display flex min-h-[52px] min-w-0 items-center gap-2 border-l-2 border-fg-on-chrome bg-surface-chrome px-3 text-base text-fg-on-chrome hover:bg-surface-chrome-hover', className)}>
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </button>
      <Sheet id="dashboard-scope" label="Division and season" open={open} onClose={() => setOpen(false)}>
        <h2 className="display m-0 text-card-title">Division and season</h2>
        <div className="grid gap-6">
          {divisions.map((d) => (
            <section key={d.id} aria-label={d.name} className="grid gap-1">
              <h3 className="m-0 flex items-baseline justify-between gap-3 text-label font-bold uppercase text-fg-secondary">
                {d.name}{d.visibility !== 'public' && <span className="font-normal normal-case">Hidden</span>}
              </h3>
              {!allSeasons[d.id] ? <span className="h-11 animate-pulse rounded-input bg-surface-card" aria-label="Loading seasons" />
                : !allSeasons[d.id].length ? <p className="m-0 py-2 text-cell text-fg-secondary">No seasons yet</p>
                  : allSeasons[d.id].map((s) => {
                    const on = d.id === division?.id && s.id === season?.id;
                    return (
                      <button key={s.id} type="button" aria-current={on ? 'true' : undefined}
                        onClick={() => { setOpen(false); scope.choose(d.slug, s.slug); }}
                        className={cn('row-hover flex min-h-target items-center justify-between gap-3 rounded-input px-3 text-left text-base',
                          on ? 'bg-surface-card text-accent' : 'text-fg')}>
                        <span className="min-w-0 break-words">{s.name}{s.is_current && <span className="ml-2 text-note text-fg-secondary">Current</span>}</span>
                        {on && <Check aria-hidden="true" className="size-4 shrink-0" />}
                      </button>
                    );
                  })}
            </section>
          ))}
        </div>
      </Sheet>
    </>
  );
}
