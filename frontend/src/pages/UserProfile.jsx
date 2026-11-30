import { useState, useEffect } from 'react';
import { PasswordSettings } from '../components/PasswordSettings';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom'; // IMPORT NAVIGATE
import { useApi } from '../hooks/useApi';
import { supabase } from '../lib/supabase';
import { GlassPanel } from '../components/GlassPanel';
import { Send, User, LogOut, Trophy, Medal } from 'lucide-react';
import teamStyles from './Teams.module.css';
import { cn } from '../utils/cn';
import { API_BASE_URL } from '../lib/api';
import { useDivisions } from '../hooks/useDivisions';
import MyPlayerCard from '../components/players/MyPlayerCard';

const getTeamColorClass = (teamName) => {
    if (!teamName) return teamStyles.defaultTeam;
    const cleanName = teamName.trim();
    const map = {
        'KFC': teamStyles.kfc,
        'HRZxKadayadis': teamStyles.hrzx,
        'MILF': teamStyles.milf,
        'BBC': teamStyles.bbc,
        'AL Balal': teamStyles.alBalal,
        'AC Nilan': teamStyles.acNilan,
        'Red Wolves': teamStyles.redWolves,
        'DILF': teamStyles.dilf,
        'FAAAH United': teamStyles.faaah,
        'KULASTHREE FC': teamStyles.kulasthree,
        'Fivestars': teamStyles.fivestars
    };
    return map[cleanName] || teamStyles.defaultTeam;
};

export function UserProfile() {
    const { user, profile, setProfile, signOut } = useAuth();
    const navigate = useNavigate(); // USE NAVIGATE
    const { data: lbResp, loading: lbLoading } = useApi('/predictions/leaderboard');

    const leaderboard = lbResp?.data?.overall || [];
    const myEntry = leaderboard.find(entry => entry.user_id === user?.id);
    const myPoints = myEntry ? myEntry.total_points : 0;
    const myRank = myEntry ? leaderboard.findIndex(e => e.user_id === user?.id) + 1 : null;

    const [nickname, setNickname] = useState(profile?.nickname || '');
    // The club the user supports in each division (division_flairs), keyed by division id.
    const { divisions } = useDivisions();
    const [flairs, setFlairs] = useState({});
    const [savedFlairs, setSavedFlairs] = useState({});
    const [wcFlair, setWcFlair] = useState(profile?.wc_team_flair || ''); // NEW WC FLAIR STATE

    const [saving, setSaving] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState(null);

    const [teamsByDivision, setTeamsByDivision] = useState({});
    const [wcTeams, setWcTeams] = useState([]); // NEW WC TEAMS LIST

    useEffect(() => {
        const fetchAllTeams = async () => {
            // The clubs of each division's current season
            const { data: currentSeasons } = await supabase.from('seasons')
                .select('division_id, team_entries(team:teams(id, name))').eq('is_current', true);
            const byDivision = {};
            for (const season of currentSeasons || []) {
                byDivision[season.division_id] = (season.team_entries || []).map((e) => e.team).filter(Boolean)
                    .sort((a, b) => a.name.localeCompare(b.name));
            }
            setTeamsByDivision(byDivision);

            if (user) {
                const { data: mine } = await supabase.from('division_flairs').select('division_id, team_name').eq('user_id', user.id);
                const map = Object.fromEntries((mine || []).map((f) => [f.division_id, f.team_name]));
                setFlairs(map);
                setSavedFlairs(map);
            }

            // Fetch World Cup Teams (Assuming they are in 'wc_teams' table or similar from your API)
            try {
               const res = await fetch(`${API_BASE_URL}/wc/teams`);
               const json = await res.json();
               if (json.success && json.data) {
                 // Sort them alphabetically for the dropdown
                 const sortedWcTeams = json.data.sort((a, b) => a.name.localeCompare(b.name));
                 setWcTeams(sortedWcTeams);
               }
            } catch (err) {
               console.error("Failed to fetch WC teams for profile", err);
            }
        };
        fetchAllTeams();
    }, [user]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        // Require WC flair now too!
        if (!nickname.trim() || !wcFlair) return;

        setSaving(true);
        setError(null);
        setSuccess(false);

        const updatedProfile = {
            nickname: nickname.trim(),
            wc_team_flair: wcFlair, // SAVE WC FLAIR
        };

        const { error: updateError } = await supabase
            .from('user_profiles')
            .update(updatedProfile)
            .eq('id', user.id);

        if (updateError) {
            console.error("Profile saving error:", updateError.message);
            setError("Failed to update profile. Please try again.");
            setSaving(false);
            return;
        }

        // Division clubs: save the chosen ones, remove the cleared ones.
        const chosen = Object.entries(flairs).filter(([, team]) => team);
        const cleared = Object.keys(savedFlairs).filter((id) => !flairs[id]);
        const { error: flairError } = chosen.length
            ? await supabase.from('division_flairs').upsert(chosen.map(([division_id, team_name]) => ({ user_id: user.id, division_id, team_name })), { onConflict: 'user_id,division_id' })
            : { error: null };
        const { error: clearError } = cleared.length
            ? await supabase.from('division_flairs').delete().eq('user_id', user.id).in('division_id', cleared)
            : { error: null };
        if (flairError || clearError) {
            setError("Your profile was saved, but your clubs were not. Please try again.");
            setSaving(false);
            return;
        }
        setSavedFlairs(Object.fromEntries(chosen));

        setProfile({ ...profile, id: user.id, email: user.email, ...updatedProfile });
        setSaving(false);
        setSuccess(true);

        setTimeout(() => setSuccess(false), 3000);
    };

    const hasChanges =
        nickname !== (profile?.nickname || '') ||
        divisions.some((d) => (flairs[d.id] || '') !== (savedFlairs[d.id] || '')) ||
        wcFlair !== (profile?.wc_team_flair || ''); // CHECK FOR WC CHANGES

    if (!user) return null;

    return (
        <div className="space-y-8 animate-in fade-in duration-500 pb-12 w-full max-w-2xl mx-auto mt-8">
            <div className="text-center space-y-4 mb-8">
                <h1 className="text-4xl sm:text-5xl display tracking-normal text-fg">
                    Your Profile
                </h1>
            </div>

            <GlassPanel className="p-8 sm:p-10 relative z-10 border border-rule bg-surface-card ">
                <div className="flex flex-col items-center justify-center mb-8">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-accent text-fg-on-accent flex items-center justify-center font-bold text-4xl mb-4">
                        {nickname ? nickname.charAt(0).toUpperCase() : <User size={40} />}
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-2xl font-bold text-fg">{profile?.nickname || 'Unknown'}</span>
                    </div>

                    <div className="flex flex-wrap justify-center gap-2 mt-3">
                        {divisions.filter((d) => savedFlairs[d.id]).map((d) => (
                            <span key={d.id} title={d.name} className={cn("px-3 py-1 rounded-full text-note text-fg font-bold leading-none tracking-wide shadow-custom border border-rule", getTeamColorClass(savedFlairs[d.id]))}>
                                {savedFlairs[d.id]}
                            </span>
                        ))}
                        {/* Display WC Flair Badge */}
                        {profile?.wc_team_flair && (
                            <span className="px-3 py-1 rounded-full text-note text-fg-on-accent bg-[var(--fifa-gold)] display leading-none tracking-wide shadow-custom border border-rule ">
                                {profile.wc_team_flair}
                            </span>
                        )}
                    </div>

                    {!lbLoading && (
                        <div className="flex items-center gap-4 mt-6 w-full max-w-xs">
                            <div className="flex-1 bg-surface-card border border-rule rounded-card p-4 text-center">
                                <div className="flex items-center justify-center gap-1.5 mb-1">
                                    {myRank && myRank <= 3 && <Trophy size={14} className="text-accent" />}
                                    <span className="text-2xl font-bold text-fg">{myRank ? `#${myRank}` : '—'}</span>
                                </div>
                                <p className="text-note font-bold text-fg-secondary uppercase tracking-normal">Rank</p>
                            </div>
                            <div className="flex-1 bg-surface-card border border-rule rounded-card p-4 text-center">
                                <div className="flex items-center justify-center gap-1.5 mb-1">
                                    <Medal size={14} className="text-fg-secondary" />
                                    <span className="text-2xl font-bold text-fg">{myPoints.toLocaleString()}</span>
                                </div>
                                <p className="text-note font-bold text-fg-secondary uppercase tracking-normal">Season Fantasy Pts</p>
                            </div>
                        </div>
                    )}
                </div>

                {error && (
                    <div className="bg-surface-card border border-danger text-danger p-3 rounded-input mb-6 text-sm font-bold text-center">
                        {error}
                    </div>
                )}

                {success && (
                    <div className="bg-surface-card border border-accent text-fg p-3 rounded-input mb-6 text-sm font-bold text-center">
                        Profile updated successfully!
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-6 text-left">
                    <div>
                        <label className="block text-xs display tracking-normal text-fg-secondary mb-2 ml-1">
                            Nickname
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
                        <p className="text-note text-fg-secondary uppercase tracking-wider mt-2 ml-1">Visible on global leaderboards.</p>
                    </div>

                    {/* Team Flair Grid - Now 3 Columns on large screens */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {divisions.map((d) => (
                            <div key={d.id}>
                                <label htmlFor={`flair-${d.slug}`} className="block text-note display tracking-normal text-fg-secondary mb-2 ml-1">
                                    {d.name} Club
                                </label>
                                <select
                                    id={`flair-${d.slug}`}
                                    value={flairs[d.id] || ''}
                                    onChange={(e) => setFlairs((current) => ({ ...current, [d.id]: e.target.value }))}
                                    className="w-full bg-surface-input border border-rule rounded-card px-4 py-3 text-sm text-fg font-bold outline-none focus:border-rule transition-colors appearance-none cursor-pointer"
                                >
                                    <option value="">No club</option>
                                    {(teamsByDivision[d.id] || []).map((t) => <option key={t.id} value={t.name} className="bg-surface-card">{t.name}</option>)}
                                </select>
                            </div>
                        ))}

                        {/* NEW WORLD CUP FLAIR DROPDOWN */}
                        <div>
                            <label className="block text-note display tracking-normal text-[var(--fifa-gold)] mb-2 ml-1">
                                World Cup Nation
                            </label>
                            <select
                                value={wcFlair}
                                onChange={(e) => setWcFlair(e.target.value)}
                                className="w-full bg-surface-input border border-[var(--fifa-gold)]/50 rounded-card px-4 py-3 text-sm text-fg font-bold outline-none focus:border-[var(--fifa-gold)] transition-colors appearance-none cursor-pointer"
                                required
                            >
                                <option value="" disabled>Select Nation...</option>
                                {wcTeams.map((t) => <option key={t.id} value={t.name} className="bg-surface-card">{t.name}</option>)}
                            </select>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={saving || !nickname || !wcFlair || !hasChanges}
                        className="w-full group h-14 bg-accent text-fg-on-accent hover:bg-accent-hover rounded-card font-bold uppercase tracking-normal transition-all duration-300 flex items-center justify-center gap-2 mt-4 disabled:opacity-50"
                    >
                        {saving ? "Saving..." : hasChanges ? "Save Changes" : "No Changes"}
                        {hasChanges && !saving && <Send className="w-4 h-4 group-hover:translate-x-1 transition-transform" />}
                    </button>
                </form>

                <div className="mt-8 pt-8 border-t border-rule">
                    <PasswordSettings />
                </div>

                <div className="mt-8 pt-8 border-t border-rule text-center">
                    <button
                        onClick={() => {
                            signOut();
                            navigate('/'); // REPLACE setView WITH navigate
                        }}
                        className="flex items-center gap-2 text-xs text-danger hover:text-danger uppercase tracking-normal font-bold transition-colors mx-auto"
                    >
                        <LogOut size={16} /> Log Out
                    </button>
                </div>
            </GlassPanel>

            <GlassPanel className="p-8 sm:p-10 relative z-10 border border-rule bg-surface-card ">
                <MyPlayerCard />
            </GlassPanel>
        </div>
    );
}
