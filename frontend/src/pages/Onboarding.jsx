import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { AccountScreen } from '../components/site/AccountScreen';
import { errorClass, fieldClass, fieldLabelClass, primaryClass, quietClass } from '../components/ui/controls';
import { Send } from 'lucide-react';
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
    <AccountScreen back={null} title="Welcome to Super League" intro={`You logged in with ${user.email}. Complete your profile to access predictions and leaderboards.`}>
        {error && (
          <div role="alert" className={errorClass}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div>
            <label className={fieldLabelClass}>
              Enter Nickname
            </label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="e.g. MasterPredictor99"
              className={`${fieldClass} mt-2`}
              required
              maxLength={20}
              minLength={3}
            />
          </div>

          {worldCup && (
          <div className="grid grid-cols-1 gap-4">
            <div>
              <label className={fieldLabelClass}>
                Predict Your 2026 World Champion
              </label>
              <select
                value={wcFlair}
                onChange={(e) => setWcFlair(e.target.value)}
                className={`${fieldClass} mt-2`}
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
            className={`${primaryClass} w-full`}
          >
            {saving ? "Saving..." : "Enter The League"}
            <Send className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>
        </form>

        <button 
          onClick={() => signOut()}
          className={`${quietClass} justify-self-start`}
        >
          Cancel & Log Out
        </button>
    </AccountScreen>
  );
}
