/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLatestSearch } from '../../hooks/useLatestSearch';
import { fieldClass, fieldLabelClass, secondaryClass } from '../ui/controls';
import { Skeleton } from '../ui/states';

// Finds a verified account by its Auth email (at least two characters; unverified accounts are never offered) for a
// dictator, through verified_accounts_for_linking. Each result says whether the account already has a player, or
// whether an unlinked player is waiting for it (the same email): the caller decides what choosing it means.
// onPick(account): { user_id, email, linked_player_id, linked_player_name, linked_player_place, key_player_id,
// key_player_name, key_player_place }. pickLabel(account) names the action (default "Choose").
export default function AccountPicker({ label = 'Verified account', idPrefix = 'Account', onPick, pickLabel = () => 'Choose', canPick = () => true }) {
  const [query, setQuery] = useState('');
  const accounts = useLatestSearch((text) => supabase.rpc('verified_accounts_for_linking', { p_query: text }), query, { minLength: 2 });

  return <div className="grid gap-3">
    <label className={`grid gap-2 ${fieldLabelClass}`}>{label}
      <span className="relative block">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-secondary" aria-hidden="true" />
        <input type="search" aria-label={`${idPrefix} email search`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Sign-in email"
          className={`${fieldClass} pl-11`} />
      </span>
    </label>
    <p aria-live="polite" className="m-0 text-note text-fg-secondary empty:hidden">
      {accounts.status === 'idle' && query.trim() && 'Type at least two characters of the email.'}
      {accounts.status === 'loading' && <Skeleton shape="field" count={1} label="Searching accounts" />}
      {accounts.status === 'ready' && !accounts.results.length && `No verified account matches “${query.trim()}”. The person must sign up and confirm their email first.`}
    </p>
    {accounts.status === 'error' && <p role="alert" className="m-0 text-note text-danger">
      The account search failed ({accounts.error}). <button type="button" onClick={accounts.retry} className="underline">Try again</button>
    </p>}
    {accounts.status === 'ready' && accounts.results.length > 0 && <ul aria-label={`${idPrefix} matches`} className="m-0 grid list-none border-t border-rule p-0">{accounts.results.map((a) => (
      <li key={a.user_id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-2 text-cell">
        <span className="min-w-0 break-words"><span className="text-fg">{a.email}</span>
          {a.linked_player_id && <span className="block text-note text-fg-secondary">Has a player: {a.linked_player_name}{a.linked_player_place ? ` · ${a.linked_player_place}` : ''}</span>}
          {!a.linked_player_id && a.key_player_id && <span className="block text-note text-accent">Waiting player (same email): {a.key_player_name}{a.key_player_place ? ` · ${a.key_player_place}` : ''}</span>}
        </span>
        {canPick(a) && <button type="button" onClick={() => { onPick(a); setQuery(''); }} aria-label={`${pickLabel(a)} ${a.email}`} className={secondaryClass}>{pickLabel(a)}</button>}
      </li>))}</ul>}
  </div>;
}
