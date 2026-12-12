/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Which of the captain's teams they are working on. It lives in the address, like the dictator's scope:
//   /captain/<team entry>/<page>[/<match>]     pages: squad, signings, lineups, team
// so back, forward, reload and a shared link keep the place. Chosen once, in the bar.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { Menu } from '../ui/Menu';
import { Crest } from '../ui/Crest';

const Ctx = createContext(null);

export const PAGES = ['squad', 'signings', 'lineups', 'team'];

export function parseCaptainPath(pathname) {
  const parts = pathname.replace(/^\/captain\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return { entry: parts[0] ?? null, page: parts[1] ?? null, sub: parts[2] ?? null };
}

const SEASON_FIELDS = 'id, name, slug, is_current, status, archived_at, division:divisions(id, name, slug)';
// A captain writes only while the season is current or upcoming and not completed or archived; the database says the
// same. A completed or archived season opens read-only.
export const seasonReadOnly = (season) => Boolean(season) && (season.status === 'completed' || season.archived_at != null);

export function CaptainScopeProvider({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const where = parseCaptainPath(pathname);
  const [state, setState] = useState({ status: 'loading', teams: [], error: '' });

  const load = useCallback(async () => {
    if (!user?.id) return;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const { data, error } = await supabase.from('captain_assignments')
      .select(`id, team_entry:team_entries!inner(id, team_id, season_id, season:seasons(${SEASON_FIELDS}))`).eq('user_id', user.id);
    if (error) { setState({ status: 'error', teams: [], error: error.message }); return; }
    const own = (data || []).filter((a) => a.team_entry).map((a) => ({
      id: a.id, entry: a.team_entry.id, team_id: a.team_entry.team_id, season_id: a.team_entry.season_id, season: a.team_entry.season,
    }));
    const ids = [...new Set(own.map((t) => t.team_id).filter(Boolean))];
    let byId = {};
    if (ids.length) {
      const { data: rows, error: teamsError } = await supabase.from('teams').select('id, name, short_name, logo_url, team_color').in('id', ids);
      if (teamsError) { setState({ status: 'error', teams: [], error: teamsError.message }); return; }
      byId = Object.fromEntries((rows || []).map((t) => [t.id, t]));
    }
    const teams = own.map((t) => ({ ...t, team: byId[t.team_id] || null }))
      .sort((a, b) => Number(b.season?.is_current === true) - Number(a.season?.is_current === true) || (a.team?.name ?? '').localeCompare(b.team?.name ?? ''));
    setState({ status: 'ready', teams, error: '' });
  }, [user?.id]);
  useEffect(() => { load(); }, [load]);

  const current = state.teams.find((t) => t.entry === where.entry) ?? state.teams[0] ?? null;
  const path = useCallback((page, sub, entry = current?.entry) => `/captain/${entry}/${page}${sub ? `/${sub}` : ''}`, [current?.entry]);
  const choose = useCallback((entry) => navigate(`/captain/${entry}/${where.page && PAGES.includes(where.page) ? where.page : 'squad'}`), [navigate, where.page]);
  // The team's details changed (name, colours, crest): every page shows the new ones.
  const updateTeam = useCallback((team) => setState((s) => ({ ...s, teams: s.teams.map((t) => (t.team_id === team.id ? { ...t, team: { ...t.team, ...team } } : t)) })), []);

  const value = useMemo(() => ({
    where, status: state.status, error: state.error, teams: state.teams, current, readOnly: seasonReadOnly(current?.season), path, choose, reload: load, updateTeam,
  }), [where, state, current, path, choose, load, updateTeam]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCaptainScope() {
  const scope = useContext(Ctx);
  if (!scope) throw new Error('useCaptainScope needs a CaptainScopeProvider');
  return scope;
}

const teamNote = (t) => [t.season?.division?.name, t.season?.name].filter(Boolean).join(' ') + (t.season?.is_current ? '' : ' (past)');

// The team menu for the bar, each team shown by its crest. With one team it is plain text.
export function TeamMenu({ className }) {
  const { teams, current, choose } = useCaptainScope();
  if (!current) return null;
  return (
    <Menu label="Your team" tone="chrome" className={className} value={current.entry}
      options={teams.map((t) => ({ value: t.entry, label: t.team?.name ?? 'Your team', note: teamNote(t),
        icon: <Crest name={t.team?.name ?? 'Team'} logoUrl={t.team?.logo_url} color={t.team?.team_color} size={28} /> }))}
      onChange={choose} />
  );
}
export { teamNote };
