/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { Button, Crest, Field } from '../../components/ui';
import { Panel } from './Panel';

const Figure = ({ label, value }) => (
  <div className="grid justify-items-end">
    <dt className="text-note font-bold uppercase text-fg-secondary">{label}</dt>
    <dd className="display-italic m-0 text-stat leading-none text-accent">{value}</dd>
  </div>
);

// Who you are in this division's game: your club's crest, nickname, rank and points, and the two things you can change.
// The club you support is kept per division.
export function Persona({ division, clubs, rank, points, onSaved }) {
  const { user, profile, setProfile } = useAuth();
  const [flair, setFlair] = useState({ division: null, saved: '', value: '' });
  const [nickname, setNickname] = useState(profile?.nickname ?? '');
  const [status, setStatus] = useState({ busy: false, error: '', message: '' });

  useEffect(() => {
    if (!user || !division?.id) return undefined;
    let cancelled = false;
    supabase.from('division_flairs').select('team_name').eq('user_id', user.id).eq('division_id', division.id).maybeSingle()
      .then(({ data }) => { if (!cancelled) setFlair({ division: division.id, saved: data?.team_name ?? '', value: data?.team_name ?? '' }); });
    return () => { cancelled = true; };
  }, [user, division?.id]);

  const ready = flair.division === division?.id;
  const club = ready ? clubs.byName.get(flair.saved) : null;
  const name = profile?.nickname || 'Player';
  const unchanged = nickname.trim() === (profile?.nickname ?? '') && flair.value === flair.saved;

  const save = async (event) => {
    event.preventDefault();
    const next = nickname.trim();
    if (status.busy || next.length < 3) { setStatus({ busy: false, message: '', error: 'A nickname has at least three characters.' }); return; }
    setStatus({ busy: true, error: '', message: '' });
    const saved = await supabase.from('user_profiles').update({ nickname: next }).eq('id', user.id);
    let failed = saved.error;
    if (!failed && flair.value !== flair.saved) {
      const write = flair.value
        ? await supabase.from('division_flairs').upsert([{ user_id: user.id, division_id: division.id, team_name: flair.value }], { onConflict: 'user_id,division_id' })
        : await supabase.from('division_flairs').delete().eq('user_id', user.id).eq('division_id', division.id);
      failed = write.error;
    }
    if (failed) { setStatus({ busy: false, message: '', error: "Your changes weren't saved. Try again." }); return; }
    setProfile({ ...profile, nickname: next });
    setFlair((f) => ({ ...f, saved: f.value }));
    setStatus({ busy: false, error: '', message: 'Saved.' });
    onSaved?.();
  };

  return (
    <Panel title="Your persona">
      <div className="flex flex-wrap items-center gap-3 rounded-card bg-surface-card-2 p-4">
        <Crest name={flair.saved || name} logoUrl={club?.logoUrl} color={club?.color} size={56} />
        <div className="min-w-[9rem] flex-1">
          <p className="display-italic m-0 truncate text-xl sm:text-2xl">{name}</p>
          <p className="m-0 truncate text-label text-fg-secondary">{ready ? flair.saved || 'No club picked' : ' '}</p>
        </div>
        <dl className="m-0 ml-auto flex gap-4"><Figure label="Rank" value={rank ?? '–'} /><Figure label="Points" value={points} /></dl>
      </div>
      <form onSubmit={save} noValidate className="grid items-end gap-3 px-2 pt-4 laptop:grid-cols-[1fr_1fr_auto]">
        <Field label="Nickname" value={nickname} maxLength={20} autoComplete="nickname"
          onChange={(e) => { setNickname(e.target.value); setStatus((s) => ({ ...s, error: '', message: '' })); }} />
        <Field label={`Your club in ${division?.name ?? 'this division'}`} value={flair.value} disabled={!ready}
          onChange={(e) => { setFlair((f) => ({ ...f, value: e.target.value })); setStatus((s) => ({ ...s, error: '', message: '' })); }}
          options={[{ value: '', label: 'No club' }, ...[...clubs.byId.values()].map((t) => ({ value: t.name, label: t.name }))]} />
        <Button type="submit" loading={status.busy} disabled={unchanged} className="h-[50px]">Save</Button>
        {status.error && <p role="alert" className="m-0 text-cell text-danger laptop:col-span-3">{status.error}</p>}
        {status.message && <p role="status" className="m-0 text-cell text-accent laptop:col-span-3">{status.message}</p>}
      </form>
    </Panel>
  );
}
