import { useState } from 'react';
import { seasonLabel } from '../../lib/seasonLabel';
import { Link2, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useRosterPicker } from '../../hooks/useRosterPicker';
import { Field } from '../ui/Field';
import AccountPicker from './AccountPicker';
import { primaryButton, ghostButton } from './adminStyles';
import { linkErrorMessage } from './PlayerAccountLink';

// Manual link, for a dictator: choose a verified account by its Auth email, then find the player through Division ->
// Season -> Team -> Player. Only players without an account are offered. The selectors only find the player: the link
// belongs to the player identity, so it applies to every roster and all history of that player.
export default function ManualLink({ onChanged }) {
  const picker = useRosterPicker();
  const [account, setAccount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const { choice } = picker;
  const eligible = picker.players.filter((p) => !p.linked);
  const chosen = eligible.find((p) => p.id === choice.playerId) || null;

  const link = async () => {
    if (!account || !chosen) return;
    setBusy(true); setError(''); setMessage('');
    const { error: err } = await supabase.rpc('link_player_account', { p_player: chosen.id, p_user: account.user_id });
    setBusy(false);
    if (err) { setError(linkErrorMessage(err)); return; }
    setMessage(`${chosen.first_name} ${chosen.last_name} is linked to ${account.email}, in every season they play.`);
    setAccount(null);
    picker.reloadPlayers();
    onChanged?.();
  };
  const loads = { Division: 'divisions', Season: 'seasons', Team: 'entries', Player: 'players' };
  const select = (label, value, onChange, list, placeholder) => <Field label={label} aria-busy={picker.loading === loads[label]} value={value} onChange={(e) => onChange(e.target.value)}
    disabled={picker.loading === loads[label]} options={[{ value: '', label: placeholder || 'Loading…' }, ...list]} />;

  return <details className="rounded-card border border-rule bg-surface-card p-5">
    <summary className="cursor-pointer text-sm display tracking-wider text-fg-muted">Link an account to a player</summary>
    <div className="mt-3 space-y-3">
      <p className="text-xs text-fg-secondary">1. Choose the person&apos;s verified account. 2. Find their player through the rosters. The link applies to the player in every season.</p>
      {account
        ? <p className="flex flex-wrap items-center gap-2 text-sm text-fg">Account: <span className="font-bold">{account.email}</span>
          <button type="button" onClick={() => setAccount(null)} className={ghostButton}>Change</button></p>
        : <AccountPicker label="1. Verified account" idPrefix="Manual" onPick={(a) => { setAccount(a); setMessage(''); setError(''); }}
          canPick={(a) => !a.linked_player_id} />}
      {account && <div className="grid gap-3 md:grid-cols-4">
        {select('Division', choice.divisionId, picker.chooseDivision, picker.divisions.map((d) => ({ value: d.id, label: d.name })),
          picker.loading === 'divisions' ? '' : 'Choose a division')}
        {select('Season', choice.seasonId, picker.chooseSeason, picker.seasons.map((x) => ({ value: x.id, label: seasonLabel(x.name, picker.divisions.find((d) => d.id === choice.divisionId)?.name), note: x.is_current ? 'Current' : null })),
          picker.loading === 'seasons' ? '' : !choice.divisionId ? 'Choose a division first' : 'Choose a season')}
        {select('Team', choice.entryId, picker.chooseEntry, picker.entries.map((e) => ({ value: e.id, label: e.name })),
          picker.loading === 'entries' ? '' : !choice.seasonId ? 'Choose a season first' : picker.entries.length ? 'Choose a team' : 'No teams in this season')}
        {select('Player', choice.playerId, picker.choosePlayer, eligible.map((p) => ({ value: p.id, label: `${p.jersey_number ?? '–'} · ${p.first_name} ${p.last_name}` })),
          picker.loading === 'players' ? '' : !choice.entryId ? 'Choose a team first' : eligible.length ? `Choose a player without an account (${eligible.length})` : 'Every player on this team has an account')}
      </div>}
      {picker.error && <p role="alert" className="text-xs text-danger">{picker.error}</p>}
      {account && <button type="button" onClick={link} disabled={!chosen || busy} className={primaryButton}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Link {chosen ? `${chosen.first_name} ${chosen.last_name}` : 'player'}</button>}
      {error && <p role="alert" className="rounded-input border border-danger bg-surface-card p-3 text-sm text-danger">{error}</p>}
      {message && <p role="status" className="rounded-input border border-accent bg-surface-card p-3 text-sm text-fg">{message}</p>}
    </div>
  </details>;
}
