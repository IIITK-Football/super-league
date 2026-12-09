/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The team's own details: name, short name, crest and colour. They belong to the team in every season, so a change
// shows everywhere at once. Saving needs the captain's writable assignment; a past season is read only.
import { useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../lib/api';
import { Button, Crest, Field } from '../ui';
import { EditPanel, Facts, PageHeader, Section } from '../admin/kit';
import { teamNote, useCaptainScope } from './scope';

function logoProblem(file) {
  if (file.type !== 'image/png') return Promise.resolve('The crest must be a PNG file.');
  if (file.size > 5 * 1024 * 1024) return Promise.resolve('The crest must be no larger than 5 MB.');
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img.naturalWidth === 256 && img.naturalHeight === 256 ? '' : `The crest must be exactly 256 × 256 pixels; this one is ${img.naturalWidth} × ${img.naturalHeight}.`); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve('That image could not be opened.'); };
    img.src = url;
  });
}

function TeamSheet({ entry, team, onClose, onSaved }) {
  const [name, setName] = useState(team.name ?? '');
  const [short, setShort] = useState(team.short_name ?? '');
  const [color, setColor] = useState(team.team_color || '#ffffff');
  const [picked, setPicked] = useState(Boolean(team.team_color));
  const [logo, setLogo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = name !== (team.name ?? '') || short !== (team.short_name ?? '') || (picked && color !== (team.team_color || '#ffffff')) || Boolean(logo);

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = await logoProblem(file);
    if (problem) { setError(problem); return; }
    setError(''); setLogo(file);
  };
  const save = async (event) => {
    event.preventDefault();
    if (!logo && !team.logo_url) { setError('Add the team crest before saving.'); return; }
    if (!picked && !team.team_color) { setError('Choose the team colour before saving.'); return; }
    setBusy(true); setError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const form = new FormData();
      form.append('team_entry_id', entry);
      form.append('team_color', color);
      if (name.trim() && name.trim() !== team.name) form.append('team_name', name.trim());
      if (short.trim() !== (team.short_name || '')) form.append('short_name', short.trim());
      if (logo) form.append('logo', logo);
      const response = await fetch(`${API_BASE_URL}/captain/team-branding`, { method: 'POST', credentials: 'include', headers: { Authorization: `Bearer ${session?.access_token || ''}` }, body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'The team details were refused.');
      onSaved({ ...team, ...result.data });
      onClose();
    } catch (failure) {
      setError(`The team was not saved: ${String(failure.message).replace(/\.$/, '')}.`);
    } finally { setBusy(false); }
  };
  return (
    <EditPanel open id="team-details" title="Team details" onClose={onClose} dirty={dirty} error={error}
      footer={<Button variant="primary" type="submit" form="team-details-form" loading={busy} disabled={!dirty}>Save</Button>}>
      <form id="team-details-form" onSubmit={save} className="grid gap-5">
        <Field label="Team name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <Field label="Short name" value={short} maxLength={4} onChange={(e) => setShort(e.target.value.toUpperCase())} />
        <label className="grid gap-2 font-body">
          <span className="text-label font-bold uppercase text-fg-secondary">Team colour</span>
          <input type="color" value={color} onChange={(e) => { setColor(e.target.value); setPicked(true); }} className="h-[50px] w-full rounded-input border border-surface-input bg-surface-input p-1" />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Crest name={name || 'Team'} logoUrl={team.logo_url} color={color} size={48} />
          <label className="display inline-flex min-h-target cursor-pointer items-center gap-2 rounded-pill border border-rule px-5 text-pill text-fg hover:bg-surface-row-hover">
            <ImagePlus aria-hidden="true" className="size-4" /> {logo ? 'Another crest' : 'Change crest'}
            <input type="file" accept="image/png" className="sr-only" aria-label="Crest file" onChange={choose} />
          </label>
          {logo && <span className="text-cell text-fg-secondary">{logo.name}</span>}
        </div>
        <p className="m-0 text-note text-fg-secondary">The crest is a 256 × 256 PNG.</p>
      </form>
    </EditPanel>
  );
}

export default function TeamPage() {
  const { current, readOnly, updateTeam } = useCaptainScope();
  const [open, setOpen] = useState(false);
  const team = current.team ?? {};
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Team" meta={teamNote(current)}
        action={!readOnly && <Button variant="primary" onClick={() => setOpen(true)}>Edit team details</Button>} />
      {readOnly && <p role="status" className="m-0 rounded-card border border-rule p-4 text-cell text-fg">This is a past season: the team details can be read, not changed.</p>}
      <Section title="Details">
        <div className="flex items-center gap-4"><Crest name={team.name ?? 'Team'} logoUrl={team.logo_url} color={team.team_color} size={64} /></div>
        <Facts items={[['Name', team.name], ['Short name', team.short_name], ['Colour', team.team_color]]} />
      </Section>
      {open && <TeamSheet entry={current.entry} team={team} onClose={() => setOpen(false)} onSaved={updateTeam} />}
    </div>
  );
}
