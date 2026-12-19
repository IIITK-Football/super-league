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
const ENTRY_FIELDS = `id, team_id, season_id, season:seasons(${SEASON_FIELDS}), team:teams(id, name, short_name, logo_url, team_color)`;

async function readEntries(userId, managing) {
  if (!managing) {
    const { data, error } = await supabase.from('captain_assignments')
      .select(`team_entry:team_entries!inner(${ENTRY_FIELDS})`).eq('user_id', userId);
    if (error) throw error;
    return (data ?? []).map((assignment) => assignment.team_entry).filter(Boolean);
  }

  const pageSize = 500;
  const entries = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await supabase.from('team_entries').select(ENTRY_FIELDS)
      .order('id').range(start, start + pageSize - 1);
    if (error) throw error;
    entries.push(...data);
    if (data.length < pageSize) return entries;
  }
}

// A captain writes only while the season is current or upcoming and not completed or archived; the database says the
// same. A completed or archived season opens read-only.
export const seasonReadOnly = (season) => Boolean(season) && (season.status === 'completed' || season.archived_at != null);

export function CaptainScopeProvider({ children, managing = false }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const where = parseCaptainPath(pathname);
  const [state, setState] = useState({ status: 'loading', teams: [], assigned: [], error: '' });

  const load = useCallback(async () => {
    if (!user?.id) return;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    try {
      const [assigned, entries] = await Promise.all([readEntries(user.id, false), managing ? readEntries(user.id, true) : null]);
      const teams = (entries ?? assigned).map(({ id, ...entry }) => ({ ...entry, entry: id }))
        .sort((a, b) => Number(b.season?.is_current === true) - Number(a.season?.is_current === true) || (a.team?.name ?? '').localeCompare(b.team?.name ?? ''));
      setState({ status: 'ready', teams, assigned: assigned.map(({ id }) => id), error: '' });
    } catch (error) {
      setState({ status: 'error', teams: [], assigned: [], error: error.message });
    }
  }, [user?.id, managing]);
  useEffect(() => { load(); }, [load]);

  const defaultTeam = managing ? state.teams.find((team) => state.assigned.includes(team.entry)) : state.teams[0];
  const current = state.teams.find((team) => team.entry === where.entry)
    ?? (managing && where.entry ? null : defaultTeam ?? null);
  const path = useCallback((page, sub, entry = current?.entry) => `/captain/${entry}/${page}${sub ? `/${sub}` : ''}`, [current?.entry]);
  const choose = useCallback((entry) => navigate(`/captain/${entry}/${where.page && PAGES.includes(where.page) ? where.page : 'squad'}`), [navigate, where.page]);
  // The team's details changed (name, colours, crest): every page shows the new ones.
  const updateTeam = useCallback((team) => setState((s) => ({ ...s, teams: s.teams.map((t) => (t.team_id === team.id ? { ...t, team: { ...t.team, ...team } } : t)) })), []);

  const value = useMemo(() => ({
    where, status: state.status, error: state.error, teams: state.teams, current, managing, readOnly: seasonReadOnly(current?.season), path, choose, reload: load, updateTeam,
  }), [where, state, current, managing, path, choose, load, updateTeam]);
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
  const { teams, current, choose, managing } = useCaptainScope();
  if (!current) return null;
  return (
    <Menu label={managing ? 'Choose a team' : 'Your team'} tone="chrome" className={className} value={current.entry}
      options={teams.map((t) => ({ value: t.entry, label: t.team?.name ?? 'Your team', note: teamNote(t),
        icon: <Crest name={t.team?.name ?? 'Team'} logoUrl={t.team?.logo_url} color={t.team?.team_color} size={28} /> }))}
      onChange={choose} />
  );
}
export { teamNote };
