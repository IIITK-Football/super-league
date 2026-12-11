/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Which division and season the dictator is working on. It lives in the address:
//   /dictator/<division>/<season>/<page>[/<sub>]   the season's own work
//   /dictator/club/<page>[/<sub>]                  club-wide work
// so back, forward, reload and a shared link keep the place. Chosen once, in the bar, for every page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import { Menu } from '../../ui/Menu';
import { seasonLabel } from '../../../lib/seasonLabel';
import { DivisionPicker } from '../../ui/SiteBar';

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
      .select('id, slug, name, short_name, visibility, archived_at, sort_order, logo_url, primary_color')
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
    if (error) { setFailure(error.message); return null; }
    setSeasons((all) => ({ ...all, [divisionId]: data ?? [] }));
    return data ?? [];
  }, []);
  useEffect(() => { loadDivisions(); }, [loadDivisions]);
  // Every division's seasons up front (there are few), so choosing another division changes the page at once.
  useEffect(() => { divisions?.forEach((d) => loadSeasons(d.id)); }, [divisions, loadSeasons]);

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
    // Another division, on its landing season.
    chooseDivision: async (divisionSlug) => {
      const next = (divisions ?? []).find((d) => d.slug === divisionSlug);
      if (!next) return;
      const list = seasons[next.id] ?? await loadSeasons(next.id) ?? [];
      const landing = landingSeason(list);
      if (where.club || !landing) { setRemembered({ division: next.slug, season: landing?.slug ?? null }); if (!where.club) navigate(`/dictator/${encodeURIComponent(next.slug)}`); return; }
      navigate(seasonPath(where.page ?? 'overview', where.sub, { division: next.slug, season: landing.slug }));
    },
  }), [where, divisions, divisionSeasons, division, season, ready, failure, seasonPath, loadDivisions, loadSeasons, seasons, navigate]);
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

// For a screen that also works outside the dashboard: reloads the bar's divisions and seasons when there is one.
export function useScopeReload() {
  const scope = useContext(ScopeContext);
  return scope?.reload ?? (async () => {});
}

export function useDashboardScope() {
  const scope = useContext(ScopeContext);
  if (!scope) throw new Error('useDashboardScope needs a DashboardScopeProvider');
  return scope;
}

// The division menu for the bar, each division shown by its crest. On a season page it moves to the same page in the
// chosen division's landing season; on a club page it only changes the division the season pages will open on.
export function DivisionMenu({ className }) {
  const scope = useDashboardScope();
  const { divisions, division } = scope;
  if (!division) return null;
  return <DivisionPicker divisions={divisions} currentSlug={division.slug} onChoose={scope.chooseDivision} className={className} />;
}

// The season menu beside a season page's title, newest first.
export function SeasonMenu({ className }) {
  const scope = useDashboardScope();
  const { seasons, season, division } = scope;
  if (!season) return null;
  const newestFirst = [...seasons].sort((a, b) => String(b.starts_on ?? b.slug).localeCompare(String(a.starts_on ?? a.slug)));
  return (
    <Menu label="Season" className={className} value={season.slug}
      options={newestFirst.map((s) => ({ value: s.slug, label: seasonLabel(s.name, division.name), note: s.is_current ? 'Current' : null }))}
      onChange={(slug) => scope.choose(division.slug, slug)} />
  );
}
