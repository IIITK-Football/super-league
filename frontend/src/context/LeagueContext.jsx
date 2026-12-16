import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { supabase } from '../lib/supabase';
import { loadLeague } from '../lib/league';

const LeagueContext = createContext(undefined);

// A division is a data record, named by its slug (any division a dictator creates). Each division remembers the season
// chosen for it; without a choice its current season is used. With no stored choice the first public division by sort
// order is used, found once the divisions load.
const DIVISION_STORAGE_KEY = 'league:division';
const SEASON_STORAGE_PREFIX = 'league:season:';
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const readStorage = (key) => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null; // Storage can be unavailable in private/restricted browsing contexts.
  }
};
const writeStorage = (key, value) => {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Keep the in-memory selection working if storage is unavailable.
  }
};

function getInitialDivision() {
  if (typeof window === 'undefined') return '';
  const saved = readStorage(DIVISION_STORAGE_KEY);
  return saved && SLUG.test(saved) ? saved : '';
}

// Current season first, then the most recent.
const orderSeasons = (list) => [...list].sort((a, b) =>
  Number(b.is_current) - Number(a.is_current)
  || a.sort_order - b.sort_order
  || String(b.starts_on ?? '').localeCompare(String(a.starts_on ?? ''))
  || String(b.slug).localeCompare(String(a.slug)));

// A `transient` provider holds a choice for one page only (the home page): it opens on `initialDivision`, ignores the
// seasons chosen elsewhere and never changes the visitor's site-wide selection.
// eslint-disable-next-line react/prop-types -- this codebase does not use prop-types
export function LeagueProvider({ children, transient = false, initialDivision }) {
  // The division read from storage at start, until the visitor chooses one: if it no longer exists (data reset or
  // renamed) it is dropped and the first division is used.
  const storedStart = useRef(null);
  const [division, setDivisionInternal] = useState(() => {
    if (initialDivision && SLUG.test(initialDivision)) return initialDivision;
    const saved = getInitialDivision();
    storedStart.current = saved || null;
    return saved;
  });
  const divisionRef = useRef(division);

  // Nothing chosen yet: use the first public division by sort order.
  useEffect(() => {
    if (divisionRef.current) return undefined;
    let cancelled = false;
    loadLeague()
      .then((league) => league
        ? { data: league.record }
        : supabase.from('divisions').select('slug').eq('visibility', 'public').is('archived_at', null)
          .order('sort_order', { ascending: true }).limit(1).maybeSingle())
      .then(({ data }) => {
        // A route can select its division before React commits that update.
        if (cancelled || divisionRef.current || !data?.slug) return;
        divisionRef.current = data.slug;
        setDivisionInternal(data.slug);
      });
    return () => { cancelled = true; };
  }, [division]);

  // Persist immediately when the division changes, so a route-triggered full page reload cannot reset it.
  // Supports both setDivision('some-division') and setDivision(current => ...).
  const setDivision = useCallback((nextDivision) => {
    const resolved = typeof nextDivision === 'function' ? nextDivision(divisionRef.current) : nextDivision;
    if (!resolved || !SLUG.test(resolved)) return;
    storedStart.current = null;
    divisionRef.current = resolved;
    if (!transient) writeStorage(DIVISION_STORAGE_KEY, resolved);
    setDivisionInternal(resolved);
  }, [transient]);

  // Seasons of the selected division that the viewer may see (row level security hides hidden/archived ones).
  const [seasonState, setSeasonState] = useState({ division: null, divisionRecord: null, seasons: [], sectionTypes: [], loading: true, error: '' });
  const [reachable, setReachable] = useState(''); // the season key already asked for by name (see below)
  const storedSeason = useCallback((slug) => (transient ? null : readStorage(`${SEASON_STORAGE_PREFIX}${slug}`)), [transient]);
  const [seasonChoice, setSeasonChoice] = useState(() => ({ [division]: storedSeason(division) }));

  useEffect(() => {
    if (!division) return undefined;
    let cancelled = false;
    setSeasonState((s) => ({ ...s, loading: true, error: '' }));
    setReachable('');
    (async () => {
      const league = await loadLeague(division);
      const [{ data: record, error: divisionError }, types] = league
        ? [{ data: league.record, error: null }, { data: league.sectionTypes, error: null }]
        : await Promise.all([
          supabase.from('divisions').select('id, slug, name, short_name, logo_url, primary_color')
            .eq('slug', division).eq('visibility', 'public').is('archived_at', null).maybeSingle(),
          supabase.from('section_types').select('key, label, default_enabled, default_sort_order'),
        ]);
      if (!record && !divisionError && !transient && storedStart.current === division) {
        storedStart.current = null;
        writeStorage(DIVISION_STORAGE_KEY, null);
        if (!cancelled) { divisionRef.current = ''; setDivisionInternal(''); }
        return;
      }
      let seasons = [];
      let error = divisionError?.message || types.error?.message || '';
      if (record) {
        const { data, error: seasonsError } = league
          ? { data: league.seasons, error: null }
          : await supabase.from('seasons')
            .select('id, slug, name, is_current, status, starts_on, ends_on, format, sort_order, season_sections(section_key, label, enabled, nav_visible, sort_order, requires_login)')
            .eq('division_id', record.id).eq('visibility', 'public').is('archived_at', null);
        seasons = orderSeasons(data || []);
        error = seasonsError?.message || error;
      }
      if (!cancelled) setSeasonState({
        division, divisionRecord: record || null, seasons, sectionTypes: types.data || [], loading: false, error,
      });
    })();
    return () => { cancelled = true; };
  }, [division]);

  // Choose a season of a division by slug (null = its current season). Called by the dropdown and by URLs.
  const setSeasonSlug = useCallback((slug, forDivision) => {
    const target = forDivision || divisionRef.current;
    const value = slug && SLUG.test(slug) ? slug : null;
    if (!transient) writeStorage(`${SEASON_STORAGE_PREFIX}${target}`, value);
    setSeasonChoice((c) => ({ ...c, [target]: value }));
  }, [transient]);

  const loaded = seasonState.division === division && !seasonState.loading;
  const requestedSeasonSlug = seasonChoice[division] ?? storedSeason(division) ?? null;

  // A season (or its whole division) set to "registration link only" is invisible to the public reads above. A page that
  // names such a season, or a division found by no public read, asks the database for it; the answer is that season,
  // marked registration-only: its registration page is the one thing it shows (the other pages lead to the home page).
  // It is never remembered as the visitor's division or season, so the rest of the site goes on as before.
  const reachableKey = `${division}/${requestedSeasonSlug}`;
  const publicMiss = loaded && (requestedSeasonSlug
    ? !seasonState.divisionRecord || !seasonState.seasons.some((s) => s.slug === requestedSeasonSlug)
    : !seasonState.divisionRecord);
  useEffect(() => {
    if (!publicMiss || reachable === reachableKey) return undefined;
    let cancelled = false;
    supabase.rpc('registration_scope', { p_division: division, p_season: requestedSeasonSlug }).then(({ data }) => {
      if (cancelled) return;
      if (data?.season) {
        setSeasonState((s) => (s.division !== division ? s : {
          ...s,
          divisionRecord: s.divisionRecord || data.division,
          seasons: orderSeasons([...s.seasons.filter((x) => x.slug !== data.season.slug), data.season]),
          linkOnly: data.season.slug,
          divisionLinkOnly: !s.divisionRecord,
        }));
        if (!transient) {
          writeStorage(`${SEASON_STORAGE_PREFIX}${division}`, null);
          if (readStorage(DIVISION_STORAGE_KEY) === division && !seasonState.divisionRecord) writeStorage(DIVISION_STORAGE_KEY, null);
        }
      }
      setReachable(reachableKey);
    });
    return () => { cancelled = true; };
  }, [publicMiss, reachable, reachableKey, division, requestedSeasonSlug, transient, seasonState.divisionRecord]);

  const ready = loaded && !(publicMiss && reachable !== reachableKey);
  const seasons = ready ? seasonState.seasons : [];
  const currentSeason = seasons.find((s) => s.is_current) || null;
  const chosen = requestedSeasonSlug ? seasons.find((s) => s.slug === requestedSeasonSlug) : null;
  const linkSeason = ready && seasonState.linkOnly ? seasons.find((s) => s.slug === seasonState.linkOnly) : null;
  const season = requestedSeasonSlug ? chosen || null : currentSeason || (seasonState.divisionLinkOnly ? linkSeason : null);
  const registrationOnly = Boolean(season && linkSeason && season.slug === linkSeason.slug);
  const sections = useMemo(() => {
    if (!season) return [];
    const overrides = new Map((season.season_sections || []).map((row) => [row.section_key, row]));
    return seasonState.sectionTypes.map((type) => {
      const row = overrides.get(type.key);
      const only = registrationOnly && type.key !== 'registration';
      return {
        key: type.key,
        label: row?.label ?? type.label,
        enabled: !only && (row?.enabled ?? type.default_enabled),
        requiresLogin: row?.requires_login ?? ['stats', 'fantasy'].includes(type.key),
        navVisible: !only && (row?.nav_visible ?? type.default_enabled),
        order: row?.sort_order ?? type.default_sort_order,
      };
    }).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  }, [season, seasonState.sectionTypes, registrationOnly]);

  const seasonScope = useMemo(() => ({
    ready,
    division,
    divisionRecord: ready ? seasonState.divisionRecord : null,
    seasons,
    season,
    currentSeason,
    sections,
    requestedSeasonSlug,
    // A season named (by URL or a stored choice) that is not among the visible seasons.
    seasonMissing: ready && Boolean(requestedSeasonSlug) && !chosen,
    // The season is reachable only by its registration link: nothing but its registration page is shown.
    registrationOnly,
    error: ready ? seasonState.error : '',
  }), [ready, division, seasonState, seasons, season, currentSeason, sections, requestedSeasonSlug, chosen, registrationOnly]);

  // ADDED 'matchTimeline' and 'player-profile' to your tracker comment!
  const [view, setViewInternal] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('view') || 'fantasy';
  }); // 'home' | 'matches' | 'standings' | 'teams' | 'fantasy' | 'leaderboard' | 'news' | 'legends' | 'rules' | 'login' | 'player-profile' | 'matchTimeline'

  const setView = (newView) => {
    setViewInternal(newView);
    window.history.pushState({ view: newView }, '', `?view=${newView}`);
  };

  const goBack = () => {
    // Basic back handling, returns home if we can't pop
    if (window.history.length > 1) {
      window.history.back();
    } else {
      setView('home');
    }
  };

  useEffect(() => {
    const handlePopState = (e) => {
      if (e.state && e.state.view) {
        setViewInternal(e.state.view);
      } else {
        const params = new URLSearchParams(window.location.search);
        setViewInternal(params.get('view') || 'home');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [fantasyPrediction, setFantasyPrediction] = useState(null);
  const [selectedArticle, setSelectedArticle] = useState(null);

  return (
    <LeagueContext.Provider value={{
      division, setDivision,
      seasonScope, setSeasonSlug,
      view, setView, goBack,
      fantasyPrediction, setFantasyPrediction,
      selectedArticle, setSelectedArticle
    }}>
      {children}
    </LeagueContext.Provider>
  );
}

export function useLeague() {
  const context = useContext(LeagueContext);
  if (context === undefined) {
    throw new Error('useLeague must be used within a LeagueProvider');
  }
  return context;
}

// The query string that scopes an API request to the selected division and season.
export function scopeQuery(seasonScope) {
  const params = new URLSearchParams({ division: seasonScope.division });
  if (seasonScope.season) params.set('season', seasonScope.season.slug);
  return params.toString();
}
