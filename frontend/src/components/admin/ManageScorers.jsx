import { useEffect, useRef, useState } from 'react';
import { seasonLabel } from '../../lib/seasonLabel';
import { Activity, Copy, Link2, Loader2, Save, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchApi } from '../../hooks/useApi';
import { useLatestSearch } from '../../hooks/useLatestSearch';
import { primaryClass } from '../ui/controls';
import { Skeleton } from '../ui/states';
import { Field } from '../ui/Field';
import { useConfirm } from './kit';

// Scorers. A scorer holds the scorer grant and an assignment scoped to one season (every match of it) or one match, with
// an optional expiry. The dictator assigns and revokes here through the dictator-only database functions
// (assign_scorer, revoke_scorer), which add or remove the grant with the last assignment. Assignments are listed with
// the person's directory label (verified email, name as context; never a profile email or raw id). Assigning someone
// who captains a team in that season or match shows a warning: a captain scores their own team's match only with an
// explicit assignment, and the warning makes that deliberate.
//
// Instead of assigning directly, the dictator can copy an invitation link for the chosen account and scope. It expires
// in seven days, and only that account, signed in, can accept it, once; accepting grants the same scoped assignment.
// The season's invitations are listed with their state, and an open one can be withdrawn.
const inputClass = 'w-full rounded-input border border-rule bg-surface-input px-3 py-2 text-sm text-fg outline-none focus:border-accent';
const labelClass = 'text-note display tracking-normal text-fg-secondary';
const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'No expiry');
const named = (m) => `${m.home?.name ?? 'Home'} vs ${m.away?.name ?? 'Away'}`;
const inviteState = (i) => (i.consumed_at ? 'Accepted' : i.revoked_at ? 'Withdrawn' : new Date(i.expires_at) <= new Date() ? 'Expired' : `Open until ${new Date(i.expires_at).toLocaleString()}`);

// The same page assigns referees (SL-125) with `kind="referee"`: a referee runs the clock and books cards only, through
// assign_referee and revoke_referee. Invitation links are for scorers only.
const WORDS = {
  scorer: {
    one: 'scorer', title: 'Scorer', can: 'score', none: 'No scorers are assigned yet.', list: 'Scorer assignments',
    intro: 'Assign a scorer to a season or to one match. Scorers use Live Matches only; they cannot change fixtures, teams, rosters, roles or news.',
  },
  referee: {
    one: 'referee', title: 'Referee', can: 'referee', none: 'No referees are assigned yet.', list: 'Referee assignments',
    intro: 'Assign a referee to a season or to one match. A referee runs the clock and books yellow and red cards on one phone screen; the scorer records goals and the result.',
  },
};

export default function ManageScorers({ kind = 'scorer' }) { // eslint-disable-line react/prop-types
  const w = WORDS[kind];
  const scorer = kind === 'scorer';
  const confirm = useConfirm();
  const [state, setState] = useState({ status: 'loading', rows: [], labels: {}, error: '' });
  const [divisions, setDivisions] = useState([]);
  const [divisionId, setDivisionId] = useState('');
  const [seasons, setSeasons] = useState([]);
  const [seasonId, setSeasonId] = useState('');
  const [matches, setMatches] = useState([]);
  const [matchId, setMatchId] = useState('');
  const [expires, setExpires] = useState('');
  const [picked, setPicked] = useState({ id: '', label: '' });
  const [query, setQuery] = useState('');
  const [captainWarning, setCaptainWarning] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [invites, setInvites] = useState({ status: 'idle', rows: [], labels: {} });
  const [link, setLink] = useState({ url: '', copied: false });
  const latest = useRef({ list: 0, seasons: 0, matches: 0, warning: 0, invites: 0 });
  const search = useLatestSearch((text) => supabase.rpc('account_directory', { p_query: text, p_limit: 20 }), query, { minLength: 2 });

  const load = async () => {
    const n = ++latest.current.list;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const { data, error: err } = await supabase
      .from(`${kind}_assignments`)
      .select('id, user_id, season_id, match_id, expires_at, season:seasons(name, division:divisions(name)), match:matches(id, date, home:teams!home_team_id(name), away:teams!away_team_id(name), season:seasons(name))')
      .order('assigned_at', { ascending: false });
    if (n !== latest.current.list) return;
    if (err) { setState({ status: 'error', rows: [], labels: {}, error: err.message }); return; }
    const ids = [...new Set((data || []).map((r) => r.user_id))];
    const { data: people } = ids.length ? await supabase.rpc('account_directory', { p_ids: ids, p_limit: 200 }) : { data: [] };
    if (n !== latest.current.list) return;
    setState({ status: 'ready', rows: data || [], labels: Object.fromEntries((people || []).map((p) => [p.user_id, p.label])), error: '' });
  };

  useEffect(() => {
    load();
    (async () => {
      const { data, error: err } = await supabase.from('divisions').select('id, name').order('sort_order', { ascending: true });
      if (err) setError(err.message);
      setDivisions(data || []);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const chooseDivision = async (id) => {
    const n = ++latest.current.seasons;
    latest.current.matches += 1;
    setDivisionId(id); setSeasons([]); setSeasonId(''); setMatches([]); setMatchId(''); setError('');
    if (!id) return;
    const { data, error: err } = await supabase.from('seasons').select('id, name, is_current').eq('division_id', id).order('sort_order', { ascending: true });
    if (n !== latest.current.seasons) return;
    if (err) setError(err.message);
    setSeasons(data || []);
  };
  const chooseSeason = async (id) => {
    const n = ++latest.current.matches;
    setSeasonId(id); setMatches([]); setMatchId('');
    if (!id) return;
    const { data, error: err } = await supabase.from('matches').select('id, date, status, home:teams!home_team_id(id, name), away:teams!away_team_id(id, name)').eq('season_id', id).order('date', { ascending: true });
    if (n !== latest.current.matches) return;
    if (err) setError(err.message);
    setMatches(data || []);
  };

  // Does the chosen person captain a team in this season (or one of the chosen match's teams)? Shown, never blocking.
  useEffect(() => {
    const n = ++latest.current.warning;
    setCaptainWarning('');
    if (!scorer || !picked.id || !seasonId) return;
    (async () => {
      const { data } = await supabase.from('captain_assignments').select('team_entry:team_entries!inner(team_id, season_id, team:teams(name))').eq('user_id', picked.id);
      if (n !== latest.current.warning) return;
      const match = matches.find((m) => m.id === matchId);
      const hits = (data || []).map((r) => r.team_entry).filter((e) => e && e.season_id === seasonId
        && (!match || e.team_id === match.home?.id || e.team_id === match.away?.id));
      if (hits.length) setCaptainWarning(`${picked.label} captains ${hits.map((h) => h.team?.name || 'a team').join(', ')} in ${match ? 'this match' : 'this season'}. A captain scores their own team's match only with an explicit assignment like this one.`);
    })();
  }, [scorer, picked.id, picked.label, seasonId, matchId, matches]);

  const assign = async () => {
    if (!picked.id) { setError(`Find and choose the ${w.one}’s account first.`); return; }
    if (!seasonId) { setError('Choose a season; add a match to limit the assignment to one match.'); return; }
    setBusy('assign'); setError(''); setMessage('');
    const { error: err } = await supabase.rpc(`assign_${kind}`, {
      p_user: picked.id,
      p_season: matchId ? null : seasonId,
      p_match: matchId || null,
      p_expires_at: expires ? new Date(expires).toISOString() : null,
    });
    setBusy('');
    if (err) setError(err.code === '23505' ? `This ${w.one} already has that assignment.` : err.message || `Could not assign the ${w.one}.`);
    else { setMessage(`${picked.label} can now ${w.can} ${matchId ? 'that match' : 'every match of the season'}.`); setPicked({ id: '', label: '' }); setExpires(''); }
    load();
  };

  const loadInvites = async (season = seasonId) => {
    const n = ++latest.current.invites;
    if (!season || !scorer) { setInvites({ status: 'idle', rows: [], labels: {} }); return; }
    setInvites((i) => ({ ...i, status: 'loading' }));
    try {
      const { data } = await fetchApi(`/admin/scorer-invitations?season=${season}`);
      const ids = [...new Set((data || []).map((r) => r.user_id))];
      const { data: people } = ids.length ? await supabase.rpc('account_directory', { p_ids: ids, p_limit: 200 }) : { data: [] };
      if (n !== latest.current.invites) return;
      setInvites({ status: 'ready', rows: data || [], labels: Object.fromEntries((people || []).map((p) => [p.user_id, p.label])) });
    } catch (err) {
      if (n === latest.current.invites) setInvites({ status: 'error', rows: [], labels: {}, error: err.message });
    }
  };
  useEffect(() => { loadInvites(seasonId); }, [seasonId]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyLink = async (url) => {
    try { await navigator.clipboard.writeText(url); setLink({ url, copied: true }); } catch { setLink({ url, copied: false }); }
  };
  const invite = async () => {
    if (!picked.id) { setError('Find and choose the scorer’s account first.'); return; }
    if (!seasonId) { setError('Choose a season; add a match to limit the invitation to one match.'); return; }
    setBusy('invite'); setError(''); setMessage(''); setLink({ url: '', copied: false });
    try {
      const { data } = await fetchApi('/admin/scorer-invitations', {
        method: 'POST',
        body: JSON.stringify({
          user_id: picked.id, season_id: matchId ? null : seasonId, match_id: matchId || null,
          assignment_expires_at: expires ? new Date(expires).toISOString() : null,
        }),
      });
      await copyLink(`${window.location.origin}${data.path}`);
      setMessage(`Invitation for ${picked.label} made. Only that account can accept it, until ${new Date(data.expires_at).toLocaleString()}.`);
    } catch (err) {
      setError(err.message || 'Could not make the invitation.');
    }
    setBusy('');
    loadInvites();
  };
  const withdraw = async (row) => {
    const who = invites.labels[row.user_id] || 'this account';
    if (!(await confirm({ title: `Withdraw the invitation for ${who}?`, body: 'The link stops working.', confirmLabel: 'Withdraw', danger: true }))) return;
    setBusy(row.id); setError(''); setMessage('');
    try {
      await fetchApi(`/admin/scorer-invitations/${row.id}`, { method: 'DELETE' });
      setMessage(`The invitation for ${who} was withdrawn.`);
    } catch (err) {
      setError(err.message || 'Could not withdraw the invitation.');
    }
    setBusy('');
    loadInvites();
  };
  const matchName = (id) => { const m = matches.find((x) => x.id === id); return m ? named(m) : 'One match'; };

  const revoke = async (row) => {
    const who = state.labels[row.user_id] || `this ${w.one}`;
    if (!(await confirm({ title: `Revoke ${who}?`, body: 'Matches already scored keep their data.', confirmLabel: 'Revoke', danger: true }))) return;
    setBusy(row.id); setError(''); setMessage('');
    const { error: err } = await supabase.rpc(`revoke_${kind}`, { p_assignment: row.id });
    setBusy('');
    if (err) setError(err.message);
    else setMessage(`${who} no longer ${scorer ? 'scores' : 'referees'} that assignment.`);
    load();
  };

  const options = search.results;
  return <div className="space-y-6 p-6">
    <div><h2 className="sr-only"><Activity size={20} /> {w.title}s</h2><p className="mt-1 text-xs uppercase tracking-normal text-fg-secondary">{w.intro}</p></div>
    {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-sm text-danger">{error}</p>}
    {message && <p role="status" className="rounded-input border border-accent bg-surface-card p-3 text-sm text-fg">{message}</p>}

    <section aria-label="Assignments" className="space-y-3">
      {state.status === 'loading' && <Skeleton shape="row" count={2} label="Loading assignments" />}
      {state.status === 'error' && <p role="alert" className="text-sm text-danger">Assignments could not be loaded ({state.error}). <button type="button" onClick={load} className="underline">Try again</button></p>}
      {state.status === 'ready' && !state.rows.length && <p className="text-fg-secondary">{w.none}</p>}
      {state.status === 'ready' && state.rows.length > 0 && <ul aria-label={w.list} className="divide-y divide-rule overflow-hidden rounded-card border border-rule">
        {state.rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 bg-surface-card p-4">
          <div className="min-w-0">
            <p className="break-words font-bold text-fg">{state.labels[row.user_id] || 'An account that is no longer available'}</p>
            <p className="text-xs text-fg-secondary">
              {row.match ? `${named(row.match)} (${row.match.season?.name ?? 'match'})` : `Every match of ${row.season?.division?.name ?? ''} ${row.season?.name ?? 'the season'}`}
              {' · '}{row.expires_at && new Date(row.expires_at) < new Date() ? <span className="text-accent">Expired {when(row.expires_at)}</span> : when(row.expires_at)}
            </p>
          </div>
          <button type="button" onClick={() => revoke(row)} disabled={busy !== ''} className="flex items-center gap-1 rounded-input border border-danger px-3 py-2 text-note display tracking-wider text-danger disabled:opacity-40"><Trash2 size={13} /> Revoke</button>
        </li>)}
      </ul>}
    </section>

    <section aria-label={`Assign a ${w.one}`} className="space-y-4 rounded-card border border-rule bg-surface-card p-5">
      <h3 className="display m-0 text-card-title">Assign a {w.one}</h3>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0">
        <label className={labelClass}>Find an account
          <input type="search" aria-label={`Find ${w.one}`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or college email" className={`${inputClass} mt-1 normal-case tracking-normal`} />
        </label>
        <Field label={w.title} value={picked.id} onChange={(e) => setPicked({ id: e.target.value, label: options.find((a) => a.user_id === e.target.value)?.label || '' })}
          options={[{ value: '', label: options.length ? 'Choose from the search results' : 'Search to choose an account' }, ...options.map((a) => ({ value: a.user_id, label: a.label }))]} />
        <p aria-live="polite" className="text-xs text-fg-secondary md:col-span-2">
          {search.status === 'idle' && query.trim() && 'Type at least two letters.'}
          {search.status === 'loading' && <Skeleton shape="field" count={1} label="Searching accounts" />}
          {search.status === 'ready' && (options.length ? `${options.length} account${options.length === 1 ? '' : 's'} found` : 'No account matches.')}
          {search.status === 'error' && <span role="alert" className="text-danger">Search failed ({search.error}). <button type="button" onClick={search.retry} className="underline">Try again</button></span>}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4 [&>*]:min-w-0">
        <Field label="Division" value={divisionId} onChange={(e) => chooseDivision(e.target.value)}
          options={[{ value: '', label: divisions.length ? 'Choose a division' : 'No divisions yet' }, ...divisions.map((d) => ({ value: d.id, label: d.name }))]} />
        <Field label="Season" value={seasonId} disabled={!divisionId} onChange={(e) => chooseSeason(e.target.value)}
          options={[{ value: '', label: divisionId && !seasons.length ? 'This division has no seasons' : 'Choose a season' }, ...seasons.map((x) => ({ value: x.id, label: seasonLabel(x.name, divisions.find((d) => d.id === divisionId)?.name), note: x.is_current ? 'Current' : null }))]} />
        <Field label="One match (optional)" value={matchId} disabled={!seasonId} onChange={(e) => setMatchId(e.target.value)}
          options={[{ value: '', label: 'Every match of the season' }, ...matches.map((m) => ({ value: m.id, label: `${named(m)} · ${m.date ? new Date(m.date).toLocaleDateString() : 'no date'}` }))]} />
        <label className={`${labelClass} min-w-0`}>Expires (optional)
          {/* Safari gives a date-time field a wide minimum width; it must shrink to a phone. */}
          <input type="datetime-local" aria-label="Expires" value={expires} onChange={(e) => setExpires(e.target.value)} className={`${inputClass} mt-1 block min-w-0 max-w-full`} />
        </label>
      </div>
      {captainWarning && <p role="note" className="rounded-input border border-accent bg-surface-card p-3 text-sm text-accent">{captainWarning}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={assign} disabled={busy !== '' || !picked.id || !seasonId} className={primaryClass}>
          {busy === 'assign' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Assign {w.one}
        </button>
        {scorer && <button type="button" onClick={invite} disabled={busy !== '' || !picked.id || !seasonId} className="flex items-center gap-2 rounded-input border border-rule px-4 py-2 text-note display tracking-wider text-fg disabled:opacity-40">
          {busy === 'invite' ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Copy invite link
        </button>}
      </div>
      {link.url && <div className="grid gap-2">
        <label className={labelClass}>Invitation link
          <input readOnly aria-label="Invitation link" value={link.url} onFocus={(e) => e.target.select()} className={`${inputClass} mt-1 normal-case tracking-normal`} />
        </label>
        <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-fg-secondary">
          {link.copied ? 'Copied. Send it to the scorer.' : 'Copy the link and send it to the scorer.'}
          {!link.copied && <button type="button" onClick={() => copyLink(link.url)} className="flex items-center gap-1 underline"><Copy size={12} /> Copy</button>}
        </p>
      </div>}
    </section>

    {scorer && seasonId && <section aria-label="Invitations" className="space-y-3">
      <h3 className="display m-0 text-card-title">Invitations this season</h3>
      {invites.status === 'loading' && <Skeleton shape="row" count={1} label="Loading invitations" />}
      {invites.status === 'error' && <p role="alert" className="text-sm text-danger">Invitations could not be loaded ({invites.error}). <button type="button" onClick={() => loadInvites()} className="underline">Try again</button></p>}
      {invites.status === 'ready' && !invites.rows.length && <p className="text-fg-secondary">No invitations for this season yet.</p>}
      {invites.status === 'ready' && invites.rows.length > 0 && <ul aria-label="Scorer invitations" className="divide-y divide-rule overflow-hidden rounded-card border border-rule">
        {invites.rows.map((row) => {
          const state = inviteState(row);
          return <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 bg-surface-card p-4">
            <div className="min-w-0">
              <p className="break-words font-bold text-fg">{invites.labels[row.user_id] || 'An account that is no longer available'}</p>
              <p className="text-xs text-fg-secondary">{row.match_id ? matchName(row.match_id) : 'Every match of the season'} · {state}</p>
            </div>
            {state.startsWith('Open') && <button type="button" onClick={() => withdraw(row)} disabled={busy !== ''} className="flex items-center gap-1 rounded-input border border-danger px-3 py-2 text-note display tracking-wider text-danger disabled:opacity-40"><Trash2 size={13} /> Withdraw</button>}
          </li>;
        })}
      </ul>}
    </section>}
  </div>;
}
