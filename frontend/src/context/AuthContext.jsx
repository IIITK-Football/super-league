import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { createAuthApi } from '../lib/authApi';
import { COLLEGE_EMAIL_MESSAGE, isCollegeEmail } from '../lib/authRules';

// Roles are independent grants: captain, scorer, editor and dictator. A normal user holds none and no role implies
// another. Only the agreed roles count; anything else in the list is ignored.
const KNOWN_ROLES = ['captain', 'scorer', 'editor', 'dictator'];
export function appRoles(stored) {
  return Array.isArray(stored) ? KNOWN_ROLES.filter((r) => stored.includes(r)) : [];
}

const AuthContext = createContext({});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  // null while loading; an array (possibly empty: a normal user) once known.
  const [roles, setRoles] = useState(null);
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
      if (!nextUser || !isCollegeEmail(nextUser.email)) {
        currentUserId = undefined;
        setUser(null);
        setProfile(null);
        setRoles(null);
        setLoading(false);
        if (nextUser) {
          timer = setTimeout(() => {
            void supabase.auth.signOut();
            alert(`Access Denied: ${COLLEGE_EMAIL_MESSAGE}`);
          }, 0);
        }
        return;
      }

      if (currentUserId !== nextUser.id) {
        currentUserId = nextUser.id;
        setLoading(true);
        setProfile(null);
        setRoles(null);
      }
      setUser(nextUser);
      // Defer Supabase calls until the auth event callback has released its lock.
      timer = setTimeout(async () => {
        try {
          const [nextProfile, { data: held }] = await Promise.all([
            fetchProfile(nextUser.id),
            supabase.rpc('my_roles'),
          ]);
          if (!active || version !== revision) return;
          setProfile(nextProfile);
          setRoles(appRoles(held));
        } catch {
          if (active && version === revision) setRoles([]);
        } finally {
          if (active && version === revision) setLoading(false);
        }
      }, 0);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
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

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, profile, roles, hasRole: (r) => Boolean(roles?.includes(r)), loading, ...authApi, signOut, setProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
