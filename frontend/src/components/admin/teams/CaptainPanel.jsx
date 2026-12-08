/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A team's captain for this season. Accounts are found by name or college email through the dictator-only account
// directory; one person may captain several teams, so every account is offered. Assigning, changing and revoking go
// through assign_captain and revoke_captain, which keep the captain grant in step with the assignments. A team has one
// captain: changing replaces them explicitly. The captain shown afterwards is reloaded from the database.
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useLatestSearch } from '../../../hooks/useLatestSearch';
import { Skeleton } from '../../ui/states';
import { fieldClass, fieldLabelClass, secondaryClass } from '../../ui/controls';
import { EditPanel, useConfirm } from '../kit';
import { cn } from '../../../utils/cn';

export function CaptainPanel({ open, team, captain, onClose, onChanged }) {
  const confirm = useConfirm();
  const [text, setText] = useState('');
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  useEffect(() => { if (open) { setText(''); setState({ busy: false, error: '', notice: '' }); } }, [open]);
  const search = useLatestSearch((query) => supabase.rpc('account_directory', { p_query: query, p_limit: 20 }), text, { minLength: 2 });
  const options = search.results.filter((a) => a.user_id !== captain?.user_id);

  const assign = async (account) => {
    setState({ busy: true, error: '', notice: '' });
    // Changing an existing captain is explicit: the function refuses a second captain unless it is asked to replace.
    const { error } = await supabase.rpc('assign_captain', { p_entry: team.id, p_user: account.user_id, p_replace: Boolean(captain) });
    await onChanged();
    if (error) setState({ busy: false, error: error.code === '23505' ? 'This team already has a captain. Close this and open it again to change them.' : error.message || 'Could not save the captain.', notice: '' });
    else { setText(''); setState({ busy: false, error: '', notice: `${account.label} is now the captain of ${team.name}.` }); }
  };
  const revoke = async () => {
    if (!(await confirm({ title: `Revoke ${captain.label} as captain of ${team.name}?`, body: 'The team, its place in the season and its roster are kept.', confirmLabel: 'Revoke', danger: true }))) return;
    setState({ busy: true, error: '', notice: '' });
    const { error } = await supabase.rpc('revoke_captain', { p_entry: team.id });
    await onChanged();
    setState({ busy: false, error: error ? error.message : '', notice: error ? '' : `${captain.label} is no longer the captain of ${team.name}.` });
  };

  return (
    <EditPanel id="captain" open={open} title={`Captain of ${team.name}`} onClose={onClose} error={state.error} notice={state.notice}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-rule py-3">
        <span className="min-w-0 break-words text-name font-semibold">{captain ? captain.label : 'No captain'}</span>
        {captain && <button type="button" onClick={revoke} disabled={state.busy} className={cn(secondaryClass, 'border-danger text-danger')}>Revoke</button>}
      </div>
      <label className={`grid gap-2 ${fieldLabelClass}`}>{captain ? 'Change captain' : 'Find the captain'}
        <span className="relative block">
          <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-secondary" />
          <input type="search" aria-label={`Find captain for ${team.name}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or college email" className={`${fieldClass} pl-11`} />
        </span>
      </label>
      <p aria-live="polite" className="m-0 text-note text-fg-secondary empty:hidden">
        {search.status === 'idle' && text.trim() && 'Type at least two letters.'}
        {search.status === 'ready' && !options.length && 'No account matches.'}
      </p>
      {search.status === 'loading' && <Skeleton shape="row" count={2} label="Searching accounts" />}
      {search.status === 'error' && <p role="alert" className="m-0 flex flex-wrap items-center gap-3 text-cell text-danger">Search failed ({search.error}).
        <button type="button" onClick={search.retry} className={secondaryClass}>Try again</button></p>}
      {search.status === 'ready' && options.length > 0 && (
        <ul aria-label="Accounts" className="m-0 grid list-none border-t border-rule p-0">
          {options.map((a) => (
            <li key={a.user_id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-2">
              <span className="min-w-0 break-words text-cell text-fg">{a.label}</span>
              <button type="button" disabled={state.busy} onClick={() => assign(a)} aria-label={`Make ${a.label} captain`} className={secondaryClass}>{captain ? 'Make captain' : 'Assign'}</button>
            </li>
          ))}
        </ul>
      )}
    </EditPanel>
  );
}
