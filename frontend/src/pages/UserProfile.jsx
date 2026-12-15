import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useApi } from '../hooks/useApi';
import { useDivisions } from '../hooks/useDivisions';
import { supabase } from '../lib/supabase';
import { PasswordSettings } from '../components/PasswordSettings';
import MyPlayerCard from '../components/players/MyPlayerCard';
import { OpenRegistrations } from './registration/OpenRegistrations';
import { MyRegistrations } from './registration/MyRegistrations';
import { Link } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { Crest, Field, PillTabs, sectionLinks } from '../components/ui';
import { workspaceLinks } from '../components/site/siteLinks';
import { errorClass, fieldClass, fieldLabelClass, noticeClass, primaryClass } from '../components/ui/controls';

const panel = 'min-w-0 rounded-card bg-surface-card p-5';
const Figure = ({ label, value }) => ( // eslint-disable-line react/prop-types
  <div className="grid justify-items-end"><dt className="text-note font-bold uppercase text-fg-secondary">{label}</dt><dd className="display-italic m-0 text-stat leading-none text-accent">{value}</dd></div>
);

// Your account: who you are in the game, your nickname and clubs, your password and your player card.
// The World Cup champion pick belongs to the archive at /wc.
export function UserProfile() {
  const location = useLocation();
  const { user, profile, roles, setProfile, signOut } = useAuth();
  const { seasonScope } = useLeague();
  // The account cell leads to the card; `picked` is the reader's own choice since arriving.
  const [picked, setPicked] = useState({ at: null, key: null });
  const linkedTab = { '#player-card': 'card', '#registrations': 'registrations' }[location.hash];
  const tab = picked.at === location.key ? picked.key : linkedTab ?? 'details';
  const navigate = useNavigate();
  const { data: board, loading: boardLoading } = useApi('/predictions/leaderboard');
  const ranking = board?.data?.overall || [];
  const at = ranking.findIndex((entry) => entry.user_id === user?.id);

  const [nickname, setNickname] = useState(profile?.nickname || '');
  // The club the user supports in each division (division_flairs), keyed by division id.
  const { divisions } = useDivisions();
  const [flairs, setFlairs] = useState({});
  const [savedFlairs, setSavedFlairs] = useState({});
  const [teamsByDivision, setTeamsByDivision] = useState({});
  const [status, setStatus] = useState({ busy: false, error: '', message: '' });

  useEffect(() => {
    const load = async () => {
      // The clubs of each division's current season
      const { data: seasons } = await supabase.from('seasons')
        .select('division_id, team_entries(team:teams(id, name, logo_url))').eq('is_current', true);
      const byDivision = {};
      for (const season of seasons || []) {
        byDivision[season.division_id] = (season.team_entries || []).map((e) => e.team).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
      }
      setTeamsByDivision(byDivision);
      if (user) {
        const { data: mine } = await supabase.from('division_flairs').select('division_id, team_name').eq('user_id', user.id);
        const map = Object.fromEntries((mine || []).map((f) => [f.division_id, f.team_name]));
        setFlairs(map);
        setSavedFlairs(map);
      }
    };
    load();
  }, [user]);

  const edit = (change) => { change(); setStatus({ busy: false, error: '', message: '' }); };
  const changed = nickname !== (profile?.nickname || '') || divisions.some((d) => (flairs[d.id] || '') !== (savedFlairs[d.id] || ''));

  const save = async (e) => {
    e.preventDefault();
    if (!nickname.trim() || status.busy) return;
    setStatus({ busy: true, error: '', message: '' });
    const fail = (error) => setStatus({ busy: false, error, message: '' });
    const updated = { nickname: nickname.trim() };
    const { error: updateError } = await supabase.from('user_profiles').update(updated).eq('id', user.id);
    if (updateError) return fail('Failed to update profile. Please try again.');
    // Division clubs: save the chosen ones, remove the cleared ones.
    const chosen = Object.entries(flairs).filter(([, team]) => team);
    const cleared = Object.keys(savedFlairs).filter((id) => !flairs[id]);
    const { error: flairError } = chosen.length
      ? await supabase.from('division_flairs').upsert(chosen.map(([division_id, team_name]) => ({ user_id: user.id, division_id, team_name })), { onConflict: 'user_id,division_id' })
      : { error: null };
    const { error: clearError } = cleared.length
      ? await supabase.from('division_flairs').delete().eq('user_id', user.id).in('division_id', cleared)
      : { error: null };
    if (flairError || clearError) return fail('Your profile was saved, but your clubs were not. Please try again.');
    setSavedFlairs(Object.fromEntries(chosen));
    setProfile({ ...profile, id: user.id, email: user.email, ...updated });
    return setStatus({ busy: false, error: '', message: 'Profile updated.' });
  };

  if (!user) return null;
  const fantasy = sectionLinks(seasonScope.sections, { division: seasonScope.division, season: seasonScope.season?.slug }).find((l) => l.key === 'fantasy');
  const elsewhere = [...(fantasy ? [fantasy] : []), ...workspaceLinks(roles)];
  const part = (key) => ({ role: 'tabpanel', id: `account-panel-${key}`, 'aria-labelledby': `account-tab-${key}`, hidden: tab !== key });
  const name = profile?.nickname || 'Unknown';
  const supported = divisions.filter((d) => savedFlairs[d.id]).map((d) => ({ division: d, team: (teamsByDivision[d.id] || []).find((t) => t.name === savedFlairs[d.id]) ?? { name: savedFlairs[d.id] } }));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <header className="stage flex flex-wrap items-center gap-4 rounded-card p-5 laptop:p-6">
        <Crest name={name} size={72} />
        <div className="min-w-[10rem] flex-1">
          <h1 className="display-italic m-0 break-words text-h1 leading-none laptop:text-h1-lg">{name}</h1>
          <p className="m-0 mt-2 truncate text-cell text-fg-muted">{user.email}</p>
          {supported.length > 0 && (
            <ul aria-label="Your clubs" className="m-0 mt-3 flex list-none flex-wrap gap-4 p-0">
              {supported.map(({ division, team }) => <li key={division.id} title={division.name} className="flex items-center gap-2 text-label font-bold uppercase"><Crest name={team.name} logoUrl={team.logo_url} size={24} />{team.name}</li>)}
            </ul>
          )}
        </div>
        {!boardLoading && <dl className="m-0 ml-auto flex gap-6"><Figure label="Rank" value={at >= 0 ? at + 1 : '–'} /><Figure label="Fantasy points" value={at >= 0 ? ranking[at].total_points : 0} /></dl>}
      </header>

      <div className="flex flex-wrap gap-3">
        <PillTabs tabs={[{ key: 'card', label: 'Player card' }, { key: 'registrations', label: 'Registrations' }, { key: 'details', label: 'Details' }, { key: 'password', label: 'Password' }]}
          value={tab} onChange={(key) => setPicked({ at: location.key, key })} label="Your account" idPrefix="account" />
        {elsewhere.length > 0 && (
          <nav aria-label="Elsewhere" className="flex flex-wrap gap-3">
            {elsewhere.map((l) => <Link key={l.label} to={l.href} className="display inline-flex min-h-target items-center rounded-pill border border-rule px-4 text-pill text-fg-secondary no-underline hover:text-fg laptop:text-base">{l.label}</Link>)}
          </nav>
        )}
        <button type="button" onClick={() => { signOut(); navigate('/'); }} className="display inline-flex min-h-target items-center gap-2 rounded-pill border border-danger px-4 text-pill text-fg laptop:text-base">
          <LogOut aria-hidden="true" className="size-4" />Log out
        </button>
      </div>
      {/* Hidden rather than removed, so unsaved edits survive a change of pill. */}
      <div {...part('card')}><div className={panel}><MyPlayerCard reveal={null} /></div></div>
      <div {...part('details')}>
        <form onSubmit={save} className={`${panel} grid grid-cols-[minmax(0,1fr)] gap-3`}>
          <h2 className="display m-0 text-card-title">Your details</h2>
          <label className={`grid gap-2 ${fieldLabelClass}`}>Nickname
            <input type="text" value={nickname} onChange={(e) => edit(() => setNickname(e.target.value))} className={`${fieldClass} normal-case`} required maxLength={20} minLength={3} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {divisions.map((d) => (
              <Field key={d.id} label={`${d.name} club`} value={flairs[d.id] || ''} onChange={(e) => edit(() => setFlairs((all) => ({ ...all, [d.id]: e.target.value })))}
                options={[{ value: '', label: 'No club' }, ...(teamsByDivision[d.id] || []).map((t) => ({ value: t.name, label: t.name }))]} />
            ))}
          </div>
          {status.error && <p role="alert" className={errorClass}>{status.error}</p>}
          {status.message && <p role="status" className={noticeClass}>{status.message}</p>}
          <button type="submit" disabled={status.busy || !nickname || !changed} className={`${primaryClass} justify-self-start`}>
            {status.busy ? 'Saving...' : changed ? 'Save changes' : 'No changes'}
          </button>
        </form>
      </div>
      <div {...part('registrations')}>
        <div className={`${panel} grid gap-6`}>
          {tab === 'registrations' && <OpenRegistrations />}
          <MyRegistrations />
        </div>
      </div>
      <div {...part('password')}><div className={panel}><PasswordSettings /></div></div>
    </div>
  );
}
