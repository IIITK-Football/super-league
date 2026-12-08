/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// When registration opens and closes, squad limits and who may apply, read as facts and changed in the panel; and the
// division's hostels as rows (retired, never deleted).
import { Button } from '../../ui/Button';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { fetchApi } from '../../../hooks/useApi';
import { fieldClass, fieldLabelClass, primaryClass, secondaryClass } from '../../ui/controls';
import { Badge, EditPanel, Facts, Notice, Row, RowList, Section } from '../kit';
import { fromLocalInput, patternProblem, toLocalInput } from '../registrationForm';

const when = (value) => (value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null);
export const settingsFrom = (s) => ({
  opens_at: toLocalInput(s?.opens_at), closes_at: toLocalInput(s?.closes_at), teaming_closes_at: toLocalInput(s?.teaming_closes_at),
  squad_min: String(s?.squad_min ?? 7), squad_max: String(s?.squad_max ?? 12), max_teams: s?.max_teams == null ? '' : String(s.max_teams),
  captain_applications: !!s?.captain_applications, roll_patterns: (s?.roll_patterns || []).join('\n'),
});
const rollPatterns = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

export function settingsProblem(s) {
  const min = Number(s.squad_min); const max = Number(s.squad_max);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 40) return 'Squad sizes are whole numbers from 1 to 40.';
  if (min > max) return 'The minimum squad is above the maximum.';
  if (s.max_teams && !(Number.isInteger(Number(s.max_teams)) && Number(s.max_teams) >= 1)) return 'The team limit is a whole number, or empty.';
  if (s.opens_at && s.closes_at && new Date(s.closes_at) <= new Date(s.opens_at)) return 'Registration must close after it opens.';
  if (s.closes_at && s.teaming_closes_at && new Date(s.teaming_closes_at) < new Date(s.closes_at)) return 'Teaming cannot close before registration does.';
  const bad = rollPatterns(s.roll_patterns).map((p) => [p, patternProblem(p)]).find(([, problem]) => problem);
  return bad ? `Roll-number pattern "${bad[0]}": ${bad[1]}` : null;
}

function windowState(s) {
  if (!s?.opens_at || !s?.closes_at) return ['Not scheduled', 'quiet'];
  const now = Date.now();
  if (now < new Date(s.opens_at).getTime()) return ['Opens soon', 'plain'];
  if (now < new Date(s.closes_at).getTime()) return ['Open', 'good'];
  return ['Closed', 'quiet'];
}

export function WindowTab({ season, data, reload }) {
  const base = `/admin/seasons/${season.id}/registration`;
  const s = data.settings;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(settingsFrom(s));
  const [hostelPanel, setHostelPanel] = useState(false);
  const [hostel, setHostel] = useState('');
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  const [panelError, setPanelError] = useState('');
  useEffect(() => { if (editing) { setDraft(settingsFrom(s)); setPanelError(''); } }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(draft) !== JSON.stringify(settingsFrom(s));
  const set = (key) => (event) => setDraft({ ...draft, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value });

  const save = async (event) => {
    event.preventDefault();
    const problem = settingsProblem(draft);
    if (problem) { setPanelError(problem); return; }
    setState({ ...state, busy: true }); setPanelError('');
    try {
      await fetchApi(`${base}/settings`, { method: 'PUT', body: JSON.stringify({
        opens_at: fromLocalInput(draft.opens_at), closes_at: fromLocalInput(draft.closes_at), teaming_closes_at: fromLocalInput(draft.teaming_closes_at),
        squad_min: Number(draft.squad_min), squad_max: Number(draft.squad_max), max_teams: draft.max_teams ? Number(draft.max_teams) : null,
        captain_applications: draft.captain_applications, roll_patterns: rollPatterns(draft.roll_patterns),
      }) });
      await reload();
      setEditing(false);
      setState({ busy: false, error: '', notice: 'Settings saved.' });
    } catch (failure) { setPanelError(failure.message); setState((x) => ({ ...x, busy: false })); }
  };

  const saveHostel = async (payload, notice) => {
    setState({ busy: true, error: '', notice: '' });
    try {
      await fetchApi(`/admin/divisions/${data.season.division_id}/hostels`, { method: 'POST', body: JSON.stringify(payload) });
      await reload();
      setState({ busy: false, error: '', notice });
      return true;
    } catch (failure) { setState({ busy: false, error: failure.message, notice: '' }); return false; }
  };
  const addHostel = async (event) => {
    event.preventDefault();
    if (await saveHostel({ name: hostel.trim() }, `${hostel.trim()} added.`)) { setHostel(''); setHostelPanel(false); }
  };

  const [phase, tone] = windowState(s);
  const patterns = s?.roll_patterns?.length ? s.roll_patterns : null;
  const label = `grid gap-2 ${fieldLabelClass}`;

  return (
    <div className="grid grid-cols-1 gap-8">
      <Notice tone="bad">{hostelPanel ? '' : state.error}</Notice>
      <Notice>{state.notice}</Notice>
      <Section title="Window and limits" action={<button type="button" onClick={() => setEditing(true)} className={secondaryClass}>Edit</button>}>
        <Facts items={[
          ['Registration', <Badge key="p" tone={tone}>{phase}</Badge>],
          ['Opens', when(s?.opens_at) ?? 'Not set'],
          ['Closes', when(s?.closes_at) ?? 'Not set'],
          ['Teaming closes', when(s?.teaming_closes_at) ?? 'Not set'],
          ['Squad size', `${s?.squad_min ?? 7} to ${s?.squad_max ?? 12} players`],
          ['Team limit', s?.max_teams ? `${s.max_teams} teams` : 'None'],
          ['Captain applications', s?.captain_applications ? 'Allowed' : 'Off'],
          ['Roll numbers', patterns ? <span key="r" className="font-mono">{patterns.join(', ')}</span> : 'Everyone'],
        ]} />
      </Section>

      <Section title="Hostels" action={<button type="button" onClick={() => setHostelPanel(true)} className={secondaryClass}><Plus aria-hidden="true" className="size-4" /> Add hostel</button>}>
        {!data.hostels.length ? <p className="m-0 text-cell text-fg-secondary">No hostels yet. Applicants choose theirs from this list.</p> : (
          <RowList label="Hostel list">
            {data.hostels.map((h) => (
              <Row key={h.id} title={<span className={h.retired_at ? 'text-fg-secondary line-through' : ''}>{h.name}</span>}
                aside={h.retired_at ? <Badge tone="quiet">Retired</Badge> : null}
                actions={<button type="button" disabled={state.busy} className={secondaryClass}
                  onClick={() => saveHostel({ id: h.id, name: h.name, retired: !h.retired_at }, h.retired_at ? `${h.name} is back.` : `${h.name} retired.`)}>
                  {h.retired_at ? 'Bring back' : 'Retire'}</button>} />
            ))}
          </RowList>
        )}
      </Section>

      <EditPanel id="window-editor" open={editing} title="Window and limits" onClose={() => setEditing(false)} dirty={dirty} error={panelError}
        footer={<Button variant="primary" type="submit" form="window-form" loading={state.busy} disabled={!dirty}>Save</Button>}>
        <form id="window-form" onSubmit={save} className="grid grid-cols-1 gap-4">
          {[['opens_at', 'Registration opens'], ['closes_at', 'Registration closes'], ['teaming_closes_at', 'Teaming closes']].map(([key, text]) => (
            <label key={key} className={label}>{text}<input type="datetime-local" value={draft[key]} onChange={set(key)} className={`${fieldClass} min-w-0`} /></label>
          ))}
          <p className="m-0 text-note text-fg-secondary">After the close the server refuses new registrations and edits.</p>
          <div className="grid grid-cols-2 gap-4">
            <label className={label}>Minimum squad<input inputMode="numeric" value={draft.squad_min} onChange={set('squad_min')} className={fieldClass} /></label>
            <label className={label}>Maximum squad<input inputMode="numeric" value={draft.squad_max} onChange={set('squad_max')} className={fieldClass} /></label>
          </div>
          <label className={label}>Team limit (optional)<input inputMode="numeric" value={draft.max_teams} onChange={set('max_teams')} className={fieldClass} /></label>
          <label className="flex min-h-target items-center gap-3 text-base text-fg"><input type="checkbox" checked={draft.captain_applications} onChange={set('captain_applications')} className="size-5 accent-(--color-accent)" /> Applicants may ask to captain</label>
          <label className={label}>Allowed roll numbers, one pattern per line
            <textarea rows={3} value={draft.roll_patterns} onChange={set('roll_patterns')} spellCheck="false" className={`${fieldClass} py-3 font-mono text-cell normal-case`} /></label>
          <p className="-mt-2 m-0 text-note text-fg-secondary">Empty lets everyone register.</p>
        </form>
      </EditPanel>

      <EditPanel id="hostel-editor" open={hostelPanel} title="Add a hostel" onClose={() => setHostelPanel(false)} dirty={Boolean(hostel.trim())} error={hostelPanel ? state.error : ''}
        footer={<button type="submit" form="hostel-form" disabled={state.busy || !hostel.trim()} className={primaryClass}>Add hostel</button>}>
        <form id="hostel-form" onSubmit={addHostel} className="grid grid-cols-1 gap-4">
          <label className={label}>Hostel name<input value={hostel} maxLength={80} onChange={(e) => setHostel(e.target.value)} className={`${fieldClass} normal-case`} /></label>
        </form>
      </EditPanel>
    </div>
  );
}
