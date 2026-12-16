import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { SIGNIN_RESTRICTED_MESSAGE } from '../lib/authRules';
import { createAuthApi } from '../lib/authApi';
import { rememberDomain } from '../lib/googleSignIn';
import { forgetPages } from '../hooks/pageCache';

// Roles are independent grants: captain, scorer, editor and dictator. A normal user holds none and no role implies
// another. Only the agreed roles count; anything else in the list is ignored.
const KNOWN_ROLES = ['captain', 'scorer', 'referee', 'editor', 'dictator'];
export function appRoles(stored) {
  return Array.isArray(stored) ? KNOWN_ROLES.filter((r) => stored.includes(r)) : [];
}

// The roles last read for an account, kept on the device so a scorer who reloads with no connection still reaches the
// scorer workspace and its queued changes. It only decides which screens show: every write is checked by the server.
const ROLE_KEY = (id) => `sl-roles:${id}`;
const networkFailure = (error) => Boolean(error) && (globalThis.navigator?.onLine === false || /fetch|network/i.test(String(error.message ?? error)));
export function rolesFromAnswer(userId, { data, error }, storage = globalThis.localStorage) {
  if (!error) {
    const held = appRoles(data);
    try { storage?.setItem(ROLE_KEY(userId), JSON.stringify(held)); } catch { /* storage unavailable */ }
    return held;
  }
  if (networkFailure(error)) {
    try { return appRoles(JSON.parse(storage?.getItem(ROLE_KEY(userId)) ?? 'null')); } catch { return []; }
  }
  return [];
}

const AuthContext = createContext({});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  // null while loading; an array (possibly empty: a normal user) once known.
  const [roles, setRoles] = useState(null);
  const [restriction, setRestriction] = useState('');
  const [loading, setLoading] = useState(true);
  const authApi = useMemo(() => createAuthApi(supabase, { origin: window.location.origin }), []);

  // Helper to fetch user's public profile strictly
  const fetchProfile = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        // Explicit columns: the email column is not readable through the Data API (the session has the user's email).
        .select('id, real_name, nickname, team_flair_id, wc_team_flair, created_at')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.error("Error fetching profile:", error);
        return null;
      }
      return data;
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  useEffect(() => {
    let revision = 0;
    let currentUserId;
    let timer;
    let active = true;

    function handleSession(session) {
      const version = ++revision;
      clearTimeout(timer);
      const nextUser = session?.user;
      // Who may have an account is decided by Auth when it is made; a session that exists is allowed.
      if (!nextUser) {
        currentUserId = undefined;
        setUser(null);
        setProfile(null);
        setRoles(null);
        setLoading(false);
        return;
      }

      if (currentUserId !== nextUser.id) {
        currentUserId = nextUser.id;
        setLoading(true);
        setProfile(null);
        setRoles(null);
      }
      setUser(nextUser);
      rememberDomain(nextUser.email);
      // Defer Supabase calls until the auth event callback has released its lock.
      timer = setTimeout(async () => {
        try {
          const [nextProfile, answer] = await Promise.all([
            fetchProfile(nextUser.id),
            supabase.rpc('my_roles'),
          ]);
          if (!active || version !== revision) return;
          if (answer.error?.message === 'Sign-in restricted for this account.') {
            setRestriction(SIGNIN_RESTRICTED_MESSAGE);
            await supabase.auth.signOut({ scope: 'local' });
            return;
          }
          setRestriction('');
          setProfile(nextProfile);
          setRoles(rolesFromAnswer(nextUser.id, answer));
        } catch {
          if (active && version === revision) setRoles([]);
        } finally {
          if (active && version === revision) setLoading(false);
        }
      }, 0);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      forgetPages();
      if (active) handleSession(session);
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active && revision === 0) handleSession(session);
    }).catch(() => {
      if (active && revision === 0) handleSession(null);
    });

    return () => {
      active = false;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, []);

  // Signing out ends this device's session only. The default ('global') also ended every other browser's session,
  // whose still-valid token then kept reading the database while the API refused it (a 401 on every save).
  const signOut = async () => {
    await supabase.auth.signOut({ scope: 'local' });
  };

  return (
    <AuthContext.Provider value={{ user, profile, roles, hasRole: (r) => Boolean(roles?.includes(r)), loading, restriction, ...authApi, signOut, setProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
