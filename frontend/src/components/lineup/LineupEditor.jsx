/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The captain's lineup editor: pick a formation, tap a position to choose a player from the squad, keep it as a private
// draft, and submit it in the window the server allows. The window follows the server's clock; a dictator can always edit.
import { useEffect, useMemo, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, Choices } from '../ui';
import { ErrorState, Skeleton } from '../ui/states';
import { Badge, EditPanel, Notice, PageHeader, Row, RowList, Section, useConfirm } from '../admin/kit';
import Pitch from './Pitch';
import { slotName, windowState } from './formation';

const hhmm = (date) => date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const day = (value) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Picker({ slot, formation, roster, used, current, onChoose, onClose }) {
  const free = roster.filter((p) => p.player_id === current || !used.has(p.player_id));
  return (
    <EditPanel open title={slotName(formation, slot)} onClose={onClose}
      footer={current ? <Button onClick={() => onChoose(null)}>Leave empty</Button> : undefined}>
      {free.length === 0
        ? <p className="m-0 text-cell text-fg-secondary">Every player in the squad is already in the lineup.</p>
        : <RowList label="Squad">
          {free.map((p) => <Row key={p.player_id} title={p.name} label={p.name}
            meta={[p.position, p.jersey_number != null && `#${p.jersey_number}`].filter(Boolean).join(' · ')}
            aside={p.player_id === current ? 'Chosen' : p.overall_rating} onOpen={() => onChoose(p.player_id)} />)}
        </RowList>}
    </EditPanel>
  );
}

export default function LineupEditor({ matchId, entryId }) {
  const confirm = useConfirm();
  const [view, setView] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [edit, setEdit] = useState(null); // unsaved choices: { formation, chosen }; null shows what is saved
  const [picking, setPicking] = useState(null);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchApi(`/matches/${matchId}/lineups`, { signal: controller.signal }).then((answer) => {
      if (!controller.signal.aborted) setView(answer.data);
    }).catch((failure) => { if (!controller.signal.aborted) setLoadError(failure.message); });
    return () => controller.abort();
  }, [matchId, reload]);

  const team = view?.teams.find((t) => t.team_entry_id === entryId);
  const byKey = useMemo(() => new Map((view?.formations ?? []).map((f) => [f.key, f])), [view]);

  if (!view) {
    return loadError ? <ErrorState thing="the lineup" problem={loadError} onRetry={() => { setLoadError(''); setReload((n) => n + 1); }} />
      : <Skeleton shape="table" label="Loading the lineup" />;
  }
  if (!team?.can_edit) return <ErrorState problem="You cannot set this team's lineup." />;

  const savedKey = team.formation ?? view.formations[0]?.key;
  const saved = Array(byKey.get(savedKey)?.size ?? 0).fill(null);
  for (const s of team.slots ?? []) saved[s.slot - 1] = s.player_id;
  const formation = edit?.formation ?? savedKey;
  const chosen = edit?.chosen ?? saved;
  const dirty = edit !== null;
  const shape = byKey.get(formation);
  const roster = team.roster ?? [];
  const rosterById = new Map(roster.map((p) => [p.player_id, p]));
  // A dictator is not bound by the window; a captain is.
  const dictator = view.can_override === true;
  const win = windowState(view, { override: dictator });
  const submitted = team.mine_status === 'submitted';
  const filled = chosen.filter(Boolean).length;
  const complete = shape && filled === shape.size;
  const slots = chosen.map((id, i) => id && rosterById.has(id) ? { slot: i + 1, ...rosterById.get(id) } : null).filter(Boolean);

  const changeFormation = (key) => {
    const next = byKey.get(key);
    setEdit({ formation: key, chosen: Array.from({ length: next.size }, (_, i) => chosen[i] ?? null) });
    setNotice('');
  };
  const choose = (player) => {
    setEdit({ formation, chosen: chosen.map((id, i) => (i === picking - 1 ? player : id)) });
    setPicking(null);
    setNotice('');
  };
  const put = async (submit) => {
    setSaving(submit ? 'submit' : 'draft');
    setError('');
    setNotice('');
    try {
      const answer = await fetchApi(`/matches/${matchId}/lineups/${entryId}`, { method: 'PUT', body: JSON.stringify({ formation, slots: chosen, submit }) });
      setView(answer.data);
      setEdit(null);
      setNotice(submit ? 'Lineup submitted.' : 'Draft saved. Only you can see it.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving('');
    }
  };
  const submit = async () => {
    if (!(await confirm({ title: submitted ? 'Change the submitted lineup?' : 'Submit this lineup?',
      body: 'It is shown to everyone once both teams have submitted, or at kickoff.', confirmLabel: submitted ? 'Save change' : 'Submit lineup' }))) return;
    await put(true);
  };

  const windowText = {
    locked: 'Kickoff has passed. Lineups can no longer be changed.',
    'no-time': 'This match has no kickoff time yet, so a lineup can only be saved as a draft.',
    before: `You can submit from ${hhmm(win.opens ?? new Date())}, 30 minutes before kickoff. Until then, save a private draft.`,
    open: `Submitting is open until kickoff at ${win.kickoff ? hhmm(win.kickoff) : ''}.`,
    override: 'You can change this lineup at any time.',
  }[win.key];
  const closed = win.key === 'locked';
  const reason = !complete ? 'Choose a player for every position first' : !win.canSubmit ? windowText : undefined;

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Lineup" meta={view.kickoff ? `Kickoff ${day(view.kickoff)}` : 'Kickoff to be set'}
        action={<Badge tone={submitted ? 'good' : 'quiet'}>{submitted ? 'Submitted' : team.mine_status === 'draft' ? 'Draft, private' : 'Not started'}</Badge>} />
      <p role="status" className="m-0 rounded-card border border-rule p-4 text-cell text-fg">{windowText}</p>
      <Notice>{notice}</Notice>
      <Notice tone="bad">{!picking && error}</Notice>
      <Section title="Formation">
        <Choices label="Formation" hideLabel choices={view.formations.map((f) => ({ value: f.key, label: `${f.label} ${f.key}` }))}
          value={formation} onChange={changeFormation} required />
      </Section>
      <Section title={`Starting positions · ${filled} of ${shape?.size ?? 0}`}>
        {shape && <Pitch formation={shape} slots={slots} onPick={closed ? undefined : setPicking} />}
      </Section>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" loading={saving === 'submit'} disabled={!!saving || !complete || !win.canSubmit} reason={reason} onClick={submit}>
          {submitted ? 'Save change' : 'Submit lineup'}
        </Button>
        {!submitted && <Button loading={saving === 'draft'} disabled={!!saving || closed || !dirty} onClick={() => put(false)}>Save draft</Button>}
        <Button href={`/matches/${matchId}`}>Match page</Button>
      </div>
      {picking && <Picker slot={picking} formation={shape} roster={roster} used={new Set(chosen.filter(Boolean))}
        current={chosen[picking - 1]} onChoose={choose} onClose={() => setPicking(null)} />}
    </div>
  );
}
