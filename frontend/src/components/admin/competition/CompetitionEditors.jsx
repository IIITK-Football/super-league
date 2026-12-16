/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId, useState } from 'react';
import { Badge, EditPanel, useConfirm } from '../kit';
import { Button } from '../../ui';
import { fieldClass, fieldLabelClass } from '../../ui/controls';
import { Choices } from '../../ui/Choices';
import { Menu } from '../../ui/Menu';

const labelClass = 'grid min-w-0 gap-2 ' + fieldLabelClass;

// A labelled choice from a list, drawn as the site's drop-down menu.
export function Pick({ label, value, onChange, options, placeholder }) {
  return (
    <div className="grid min-w-0 justify-items-start gap-2">
      <span className={fieldLabelClass}>{label}</span>
      <Menu label={label} value={value ?? ''} onChange={onChange} options={options} placeholder={placeholder} />
    </div>
  );
}
const kinds = { league: 'League', groups: 'Pools', knockout: 'Knockout' };

const stageDraft = ({ id, kind, name, advance_top_n, advanceTopN }, at) => ({
  key: id ?? String(at), id, kind, name, advance: advance_top_n ?? advanceTopN ?? '',
});

export function SavePanel({ title, footer, initial, draft, onClose, save, saving, error, children, disabled = false, saveLabel }) {
  const form = useId();
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  return (
    <EditPanel open title={title} onClose={() => { if (!saving) onClose(); }} dirty={dirty && !saving} error={error}
      footer={<>
        <Button form={form} type="submit" variant="primary" loading={saving} disabled={disabled}>{saveLabel}</Button>
        {footer}
      </>}>
      <form id={form} className="grid min-w-0 gap-5" onSubmit={(event) => { event.preventDefault(); if (!saving && !disabled) save(); }}>
        {children}
      </form>
    </EditPanel>
  );
}

export function StagesEditor({ data, commit, ...panel }) {
  const confirm = useConfirm();
  const [initial] = useState(() => (data.stages.length ? data.stages : data.competition.stages).map(stageDraft));
  const [draft, setDraft] = useState(initial);
  const patch = (at, change) => setDraft((all) => all.map((stage, index) => index === at ? { ...stage, ...change } : stage));
  const move = (at, offset) => setDraft((all) => {
    const next = [...all];
    const target = at + offset;
    [next[at], next[target]] = [next[target], next[at]];
    return next;
  });
  const remove = async (at, stage) => {
    if (stage.id && !(await confirm({ title: 'Remove this stage?', body: 'Fixtures stay in the season. This stage and its bracket slots are removed when you save.', confirmLabel: 'Remove stage', danger: true }))) return;
    setDraft((all) => all.filter((_, index) => index !== at));
  };
  const save = () => commit('/stages', 'PUT', { stages: draft.map(({ id, kind, name, advance }) => ({
    ...(id ? { id } : {}), kind, name: name.trim(), advance_top_n: kind === 'league' && advance !== '' ? Number(advance) : null,
  })) }, 'Stages saved.');
  return (
    <SavePanel {...panel} title="Edit stages" initial={initial} draft={draft} save={save} saveLabel="Save stages"
      disabled={!draft.length || draft.some((stage) => !stage.name.trim())}>
      {draft.map((stage, at) => (
        <fieldset key={stage.key} disabled={panel.saving} className="m-0 grid min-w-0 gap-3 rounded-card border border-rule p-3">
          <legend className={fieldLabelClass}>Stage {at + 1}</legend>
          <label className={labelClass}>Name
            <input className={fieldClass} value={stage.name} required maxLength={60} onChange={(event) => patch(at, { name: event.target.value })} />
          </label>
          <Choices label="Format" required value={stage.kind} onChange={(kind) => patch(at, { kind, advance: '' })}
            choices={Object.entries(kinds).map(([value, name]) => ({ value, label: name }))} />
          {stage.kind === 'league' && (
            <label className={labelClass}>Teams that advance
              <input className={fieldClass} type="number" inputMode="numeric" min={1} max={64} value={stage.advance}
                onChange={(event) => patch(at, { advance: event.target.value })} />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {draft.length > 1 && <>
              <Button disabled={at === 0} onClick={() => move(at, -1)} aria-label={'Move ' + stage.name + ' up'}>Move up</Button>
              <Button disabled={at === draft.length - 1} onClick={() => move(at, 1)} aria-label={'Move ' + stage.name + ' down'}>Move down</Button>
              <Button variant="danger" onClick={() => remove(at, stage)} aria-label={'Remove ' + stage.name}>Remove</Button>
            </>}
          </div>
        </fieldset>
      ))}
      <Button className="justify-self-start" disabled={draft.length >= 8 || panel.saving} onClick={() => setDraft((all) => [
        ...all, { key: crypto.randomUUID(), kind: all.some((stage) => stage.kind === 'league') ? 'knockout' : 'league', name: '', advance: '' },
      ])}>Add stage</Button>
    </SavePanel>
  );
}

const sourceKinds = {
  fixture: 'From the fixture',
  team: 'A team',
  seed: 'Rank in a league stage',
  group: 'Place in a pool',
  best: 'Best placed across pools',
  winner: 'Winner of an earlier slot',
  loser: 'Loser of an earlier slot',
};
const initialSource = { group: { kind: 'group', stage: '', group: '', rank: 1 }, best: { kind: 'best', stage: '', rank: 2, place: 1 }, team: { kind: 'team', team_id: '' }, seed: { kind: 'seed', stage: '', rank: 1 }, winner: { kind: 'winner', slot: '' }, loser: { kind: 'loser', slot: '' } };

export function SourceFields({ side, source, leagues, pools = [], previous, teams, onChange }) {
  const kind = source?.kind ?? 'fixture';
  const league = leagues.find((stage) => stage.id === source?.stage);
  const pool = pools.find((stage) => stage.id === source?.stage);
  const patch = (field, value) => onChange({ ...source, [field]: value });
  return (
    <fieldset className="m-0 grid min-w-0 gap-3 rounded-card border border-rule p-3">
      <legend className={fieldLabelClass}>{side}</legend>
      <Pick label={side + ' source'} value={kind} onChange={(value) => onChange(initialSource[value] ?? null)}
        options={Object.entries(sourceKinds)
          .filter(([value]) => !((value === 'seed' && !leagues.length) || (['group', 'best'].includes(value) && !pools.length) || (['winner', 'loser'].includes(value) && !previous.length)))
          .map(([value, name]) => ({ value, label: name }))} />
      {kind === 'team' && <Pick label={side + ' team'} value={source.team_id} onChange={(value) => patch('team_id', value)} placeholder="Choose a team"
        options={teams.map((team) => ({ value: team.id, label: team.name }))} />}
      {kind === 'seed' && <>
        <Pick label={side + ' league stage'} value={source.stage} onChange={(value) => patch('stage', value)} placeholder="Choose a league stage"
          options={leagues.map((stage) => ({ value: stage.id, label: stage.name }))} />
        <label className={labelClass}>{side} rank
          <input className={fieldClass} type="number" inputMode="numeric" required min={1} max={league?.advance_top_n ?? 64} value={source.rank}
            onChange={(event) => patch('rank', event.target.value)} />
        </label>
      </>}
      {(kind === 'group' || kind === 'best') && <Pick label={side + ' pools stage'} value={source.stage} onChange={(value) => {
        if (kind === 'group') onChange({ ...source, stage: value, group: '' });
        else patch('stage', value);
      }} placeholder="Choose a pools stage"
        options={pools.map((stage) => ({ value: stage.id, label: stage.name }))} />}
      {kind === 'group' && <>
        <Pick label={side + ' pool'} value={source.group} onChange={(value) => patch('group', value)} placeholder="Choose a pool"
          options={(pool?.groups ?? []).map((group) => ({ value: group.code, label: group.name }))} />
        <label className={labelClass}>{side} place in the pool
          <input className={fieldClass} type="number" inputMode="numeric" required min={1} max={64} value={source.rank} onChange={(event) => patch('rank', event.target.value)} />
        </label>
      </>}
      {kind === 'best' && <div className="grid min-w-0 grid-cols-2 gap-3">
        <label className={labelClass}>{side} rank within each pool
          <input className={fieldClass} type="number" inputMode="numeric" required min={1} max={64} value={source.rank} onChange={(event) => patch('rank', event.target.value)} />
        </label>
        <label className={labelClass}>{side} place across pools
          <input className={fieldClass} type="number" inputMode="numeric" required min={1} max={Math.max(1, pool?.groups?.length ?? 0)} value={source.place} onChange={(event) => patch('place', event.target.value)} />
        </label>
      </div>}
      {(kind === 'winner' || kind === 'loser') && <Pick label={side + ' earlier slot'} value={source.slot} onChange={(value) => patch('slot', value)}
        placeholder="Choose an earlier slot" options={previous.map((slot) => ({ value: slot.code, label: slot.code, note: slot.round_label }))} />}
    </fieldset>
  );
}

export const sourcePayload = (source) => {
  if (!source) return source;
  const { kind, stage, group, rank, place, slot, team_id } = source;
  switch (kind) {
    case 'seed': return { kind, stage, rank: Number(rank) };
    case 'group': return { kind, stage, group, rank: Number(rank) };
    case 'best': return { kind, stage, rank: Number(rank), place: Number(place) };
    case 'winner':
    case 'loser': return { kind, slot };
    case 'team': return { kind, team_id };
    default: return source;
  }
};
const slotPayload = ({ code, round_label, round_order, position, home_source, away_source, manual }) => ({
  code: code.trim(), round_label: round_label.trim(), round_order: Number(round_order), position: Number(position),
  home_source: sourcePayload(home_source), away_source: sourcePayload(away_source), manual,
});

export function SlotEditor({ slot, stage, slots, stages, teams, commit, ...panel }) {
  const confirm = useConfirm();
  const [initial] = useState(() => slot ?? { code: '', round_label: '', round_order: 1, position: 1, home_source: null, away_source: null, manual: false });
  const [draft, setDraft] = useState(initial);
  const patch = (field, value) => setDraft((row) => ({ ...row, [field]: value }));
  const rest = slots.filter((row) => row.id !== slot?.id);
  const write = (rows, message) => commit('/stages/' + stage.id + '/slots', 'PUT', { slots: rows.map(slotPayload) }, message);
  const remove = async () => {
    if (await confirm({ title: 'Remove this bracket slot?', body: 'Any linked fixture stays in the season.', confirmLabel: 'Remove slot', danger: true })) {
      await write(rest, 'Slot removed.');
    }
  };
  const leagues = stages.filter((row) => row.kind === 'league' && row.sort_order < stage.sort_order);
  const pools = stages.filter((row) => row.kind === 'groups' && row.sort_order < stage.sort_order);
  const previous = rest.filter((row) => row.round_order < Number(draft.round_order));
  return (
    <SavePanel {...panel} title={slot ? 'Edit ' + slot.code : 'Add bracket slot'} initial={initial} draft={draft}
      save={() => write([...rest, draft], 'Slot saved.')} saveLabel="Save slot"
      disabled={!draft.code.trim() || !draft.round_label.trim()}
      footer={slot && <Button variant="danger" disabled={panel.saving} onClick={remove}>Remove slot</Button>}>
      <fieldset disabled={panel.saving} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <label className={labelClass}>Slot code
          <input className={fieldClass} value={draft.code} pattern="[A-Z][A-Z0-9]{0,7}" maxLength={8} placeholder="SF1"
            required readOnly={Boolean(slot)} autoCapitalize="characters" onChange={(event) => patch('code', event.target.value.toUpperCase())} />
        </label>
        <label className={labelClass}>Round name
          <input className={fieldClass} value={draft.round_label} maxLength={40} required onChange={(event) => patch('round_label', event.target.value)} />
        </label>
        <div className="grid min-w-0 grid-cols-2 gap-3">
          <label className={labelClass}>Round order
            <input className={fieldClass} type="number" inputMode="numeric" min={1} max={12} required value={draft.round_order} onChange={(event) => patch('round_order', event.target.value)} />
          </label>
          <label className={labelClass}>Place in round
            <input className={fieldClass} type="number" inputMode="numeric" min={1} max={64} required value={draft.position} onChange={(event) => patch('position', event.target.value)} />
          </label>
        </div>
        <SourceFields side="Home" source={draft.home_source} leagues={leagues} pools={pools} previous={previous} teams={teams} onChange={(value) => patch('home_source', value)} />
        <SourceFields side="Away" source={draft.away_source} leagues={leagues} pools={pools} previous={previous} teams={teams} onChange={(value) => patch('away_source', value)} />
        {slot?.manual && <Badge>Fixture pinned</Badge>}
      </fieldset>
    </SavePanel>
  );
}

export function AssignmentEditor({ title, label, initial, empty, options, onSave, ...panel }) {
  const [value, setValue] = useState(initial);
  return (
    <SavePanel {...panel} title={title} initial={initial} draft={value} disabled={value === initial} save={() => onSave(value || null)} saveLabel="Save assignment">
      <Pick label={label} value={value} onChange={setValue} options={[{ value: '', label: empty }, ...options.map(({ id, name }) => ({ value: id, label: name }))]} />
    </SavePanel>
  );
}
