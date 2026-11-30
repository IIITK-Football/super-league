import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { GlassPanel } from '../components/GlassPanel';
import { Send, User } from 'lucide-react';
import { API_BASE_URL } from '../lib/api';

// The first visit's profile: a nickname. Only the World Cup archive (`worldCup`) also asks for a champion pick.
// eslint-disable-next-line react/prop-types -- this codebase does not use prop-types
export function Onboarding({ worldCup = false }) {
  const { user, profile, setProfile, signOut } = useAuth();
  const [nickname, setNickname] = useState(profile?.nickname || '');
  const [wcFlair, setWcFlair] = useState(profile?.wc_team_flair || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  
  const [wcTeams, setWcTeams] = useState([]);

  useEffect(() => {
    if (!worldCup) return;
    const fetchAllTeams = async () => {
      
      const fallbackWcTeams = [
        { id: 'ar', name: 'Argentina' }, { id: 'br', name: 'Brazil' },
        { id: 'fr', name: 'France' }, { id: 'es', name: 'Spain' },
        { id: 'de', name: 'Germany' }, { id: 'nl', name: 'Netherlands' },
        { id: 'gb-eng', name: 'England' }, { id: 'pt', name: 'Portugal' },
        { id: 'it', name: 'Italy' }, { id: 'uy', name: 'Uruguay' },
        { id: 'us', name: 'USA' }, { id: 'mx', name: 'Mexico' }
      ].sort((a, b) => a.name.localeCompare(b.name));

      try {
        const { data: wcData } = await supabase.from('wc_teams').select('*').order('name');
        if (wcData && wcData.length > 0) {
          setWcTeams(wcData);
        } else {
          setWcTeams(fallbackWcTeams);
        }
      } catch (e) {
        setWcTeams(fallbackWcTeams);
      }
    };
    fetchAllTeams();
  }, [worldCup]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!nickname.trim() || (worldCup && !wcFlair)) return;
    
    setSaving(true);
    setError(null);

    if (worldCup) {
      try {
        const API_URL = API_BASE_URL;
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch(`${API_URL}/wc/flair`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify({ user_id: user.id, wc_team_flair: wcFlair })
        });
        if (!res.ok) throw new Error('Failed to update World Cup flair via API');
      } catch (err) {
        console.error(err);
        setError("Failed to save World Cup profile. Are you sure you are online?");
        setSaving(false);
        return;
      }
    }

    const updatedProfile = { nickname: nickname.trim(), ...(worldCup ? { wc_team_flair: wcFlair } : {}) };

    // 1. Update the user's own profile row (created at sign-up). The email is the Auth account's and is never written
    //    here. If the row is somehow missing, create it without an email.
    let { data: savedRows, error: updateError } = await supabase
      .from('user_profiles')
      .update(updatedProfile)
      .eq('id', user.id)
      .select('id');
    if (!updateError && (!savedRows || savedRows.length === 0)) {
      ({ error: updateError } = await supabase.from('user_profiles').insert({ id: user.id, ...updatedProfile }));
    }

    if (updateError) {
      console.error("Profile saving error:", updateError.message);
      setError("Failed to save profile. Are you sure you are online?");
      setSaving(false);
      return;
    }

    // 2. Update local state
    // This will trigger AuthContext to update, and ProtectedRoute will automatically 
    // evaluate to true and seamlessly render the original requested page!
    setProfile({ ...profile, id: user.id, email: user.email, ...updatedProfile });
  };

  return (
    <div className="min-h-screen bg-surface-page text-fg flex items-center justify-center p-4 relative overflow-hidden">
                  
      <GlassPanel className="max-w-3xl w-full p-8 text-center relative z-10 bg-surface-card ">
        <User className="w-12 h-12 text-accent mx-auto mb-6" />
        <h1 className="text-3xl display tracking-normal mb-2 text-fg">
          Welcome to Super League
        </h1>
        <p className="text-fg-secondary font-medium mb-8 text-sm">
          You logged in with {user.email}. Complete your profile to access predictions and leaderboards.
        </p>

        {error && (
          <div className="bg-surface-card border border-danger text-danger p-3 rounded-input mb-6 text-sm font-bold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 text-left">
          <div>
            <label className="block text-xs display tracking-normal text-fg-secondary mb-2 ml-1">
              Enter Nickname
            </label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="e.g. MasterPredictor99"
              className="w-full bg-surface-input border border-rule rounded-card px-5 py-4 text-fg font-bold placeholder:text-fg-muted outline-none focus:border-rule transition-colors"
              required
              maxLength={20}
              minLength={3}
            />
          </div>

          {worldCup && (
          <div className="grid grid-cols-1 gap-4">
            <div>
              <label className="block text-note display tracking-normal text-fg-secondary mb-2 ml-1">
                Predict Your 2026 World Champion
              </label>
              <select
                value={wcFlair}
                onChange={(e) => setWcFlair(e.target.value)}
                className="w-full bg-surface-input border border-rule rounded-card px-4 py-3 text-sm text-fg font-bold outline-none focus:border-accent transition-colors appearance-none cursor-pointer"
                required
              >
                <option value="" disabled>Select Country...</option>
                {wcTeams.map((t) => <option key={t.id} value={t.name} className="bg-surface-card">{t.name}</option>)}
              </select>
            </div>
          </div>
          )}

          <button
            type="submit"
            disabled={saving || !nickname || (worldCup && !wcFlair)}
            className="w-full group h-14 bg-accent text-fg-on-accent hover:bg-accent-hover rounded-card font-bold uppercase tracking-normal transition-all duration-300 flex items-center justify-center gap-2 mt-4 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Enter The League"}
            <Send className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>
        </form>

        <button 
          onClick={() => signOut()}
          className="mt-8 text-xs text-fg-secondary hover:text-fg uppercase tracking-normal font-bold transition-colors"
        >
          Cancel & Log Out
        </button>
      </GlassPanel>
    </div>
  );
}
