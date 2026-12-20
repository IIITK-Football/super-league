/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Button } from '../../ui';
import { Choices } from '../../ui/Choices';
import { fieldClass, fieldLabelClass } from '../../ui/controls';
import { Pick, SavePanel, SourceFields, sourcePayload } from './CompetitionEditors';

const labelClass = 'grid min-w-0 gap-2 ' + fieldLabelClass;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const TIEBREAKER_NAMES = {
  points: 'Points',
  goal_diff: 'Goal difference',
  goals_for: 'Goals scored',
  wins: 'Wins',
  h2h_points: 'Head-to-head points',
  h2h_goal_diff: 'Head-to-head goal difference',
  h2h_goals_for: 'Head-to-head goals scored',
  lots: 'Lots (by hand)',
};
export const DEFAULT_RULES = {
  tiebreakers: ['points', 'goal_diff', 'goals_for', 'h2h_points', 'h2h_goal_diff', 'h2h_goals_for', 'lots'],
  points: { win: 3, draw: 1, loss: 0 },
  advance_per_group: 1,
  uneven: 'discard_vs_last',
};

// Every stage as the stages route wants it, so one stage's rules can change without touching the others.
const stagePayload = (stage) => ({
  id: stage.id, kind: stage.kind, name: stage.name, advance_top_n: stage.kind === 'league' ? stage.advance_top_n ?? null : null,
});

// The pools of a pools stage and which team is in which: the number of pools, then one choice per team.
export function PoolsEditor({ stage, teams, commit, ...panel }) {
  const [initial] = useState(() => {
    const assigned = {};
    for (const group of stage.groups ?? []) for (const id of group.team_ids) assigned[id] = group.code;
    return { count: Math.max(1, (stage.groups ?? []).length || 2), assigned };
  });
  const [draft, setDraft] = useState(initial);
  const codes = [...LETTERS].slice(0, draft.count);
  const names = new Map((stage.groups ?? []).map((group) => [group.code, group.name]));
  const save = () => commit('/stages/' + stage.id + '/groups', 'PUT', {
    groups: codes.map((code) => ({
      code, name: names.get(code) ?? 'Pool ' + code,
      team_ids: teams.filter((team) => draft.assigned[team.id] === code).map((team) => team.id),
    })),
  }, 'Pools saved.');
  const setCount = (count) => setDraft((all) => {
    const next = Math.min(26, Math.max(1, Number(count) || 1));
    const assigned = Object.fromEntries(Object.entries(all.assigned).filter(([, code]) => LETTERS.indexOf(code) < next));
    return { count: next, assigned };
  });
  return (
    <SavePanel {...panel} title={'Pools in ' + stage.name} initial={initial} draft={draft} save={save} saveLabel="Save pools">
      <label className={labelClass}>Number of pools
        <input className={fieldClass} type="number" inputMode="numeric" min={1} max={26} value={draft.count} onChange={(event) => setCount(event.target.value)} />
      </label>
      <p className="m-0 text-cell text-fg-secondary">
        {teams.filter((team) => draft.assigned[team.id]).length} of {teams.length} teams are in a pool.
      </p>
      {teams.map((team) => (
        <Pick key={team.id} label={team.name} value={draft.assigned[team.id] ?? ''} placeholder="Not in a pool"
          onChange={(code) => setDraft((all) => ({ ...all, assigned: { ...all.assigned, [team.id]: code } }))}
          options={[{ value: '', label: 'Not in a pool' }, ...codes.map((code) => ({ value: code, label: names.get(code) ?? 'Pool ' + code }))]} />
      ))}
    </SavePanel>
  );
}

// The rules of a pools stage: points, the tie-break order, how many go on, the best-placed setting and how uneven pools compare.
export function PoolRulesEditor({ stage, stages, commit, ...panel }) {
  const [initial] = useState(() => {
    const rules = { ...DEFAULT_RULES, ...(stage.rules ?? {}) };
    return {
      tiebreakers: rules.tiebreakers, win: rules.points?.win ?? 3, draw: rules.points?.draw ?? 1, loss: rules.points?.loss ?? 0,
      advance: rules.advance_per_group ?? 1, uneven: rules.uneven ?? 'discard_vs_last',
      bestCount: stage.best_placed?.count ?? 0, bestRank: stage.best_placed?.rank ?? 2,
    };
  });
  const [draft, setDraft] = useState(initial);
  const set = (field) => (event) => setDraft((all) => ({ ...all, [field]: event.target.value }));
  const order = draft.tiebreakers;
  const unused = Object.keys(TIEBREAKER_NAMES).filter((key) => !order.includes(key));
  const move = (at, offset) => setDraft((all) => {
    const next = [...all.tiebreakers];
    [next[at], next[at + offset]] = [next[at + offset], next[at]];
    return { ...all, tiebreakers: next };
  });
  const save = () => commit('/stages', 'PUT', {
    stages: stages.map((row) => row.id === stage.id ? {
      ...stagePayload(row),
      rules: {
        tiebreakers: draft.tiebreakers, points: { win: Number(draft.win), draw: Number(draft.draw), loss: Number(draft.loss) },
        advance_per_group: Number(draft.advance), uneven: draft.uneven,
      },
      best_placed: Number(draft.bestCount) > 0 ? { rank: Number(draft.bestRank), count: Number(draft.bestCount) } : null,
    } : stagePayload(row)),
  }, 'Pool rules saved.');
  return (
    <SavePanel {...panel} title={'Rules for ' + stage.name} initial={initial} draft={draft} save={save} saveLabel="Save rules" disabled={!order.length}>
      <div className="grid min-w-0 grid-cols-3 gap-3">
        {[['win', 'Win'], ['draw', 'Draw'], ['loss', 'Loss']].map(([field, name]) => (
          <label key={field} className={labelClass}>{name} points
            <input className={fieldClass} type="number" inputMode="numeric" min={-10} max={10} value={draft[field]} onChange={set(field)} />
          </label>
        ))}
      </div>
      <label className={labelClass}>Teams that go on from each pool
        <input className={fieldClass} type="number" inputMode="numeric" min={1} max={16} value={draft.advance} onChange={set('advance')} />
      </label>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <label className={labelClass}>Also take the best teams placed
          <input className={fieldClass} type="number" inputMode="numeric" min={1} max={16} value={draft.bestRank} onChange={set('bestRank')} />
        </label>
        <label className={labelClass}>How many of them
          <input className={fieldClass} type="number" inputMode="numeric" min={0} max={64} value={draft.bestCount} onChange={set('bestCount')} />
        </label>
      </div>
      <Pick label="Pools of different sizes" value={draft.uneven} onChange={(uneven) => setDraft((all) => ({ ...all, uneven }))}
        options={[{ value: 'discard_vs_last', label: 'Ignore results against extra bottom teams' }, { value: 'per_game', label: 'Compare averages per game' }]} />
      <fieldset className="m-0 grid min-w-0 gap-2 rounded-card border border-rule p-3">
        <legend className={fieldLabelClass}>Tie-break order</legend>
        {order.map((key, at) => (
          <div key={key} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="text-cell">{at + 1}. {TIEBREAKER_NAMES[key]}</span>
            <span className="flex gap-2">
              <Button disabled={at === 0} onClick={() => move(at, -1)} aria-label={'Move ' + TIEBREAKER_NAMES[key] + ' up'}>Up</Button>
              <Button disabled={at === order.length - 1} onClick={() => move(at, 1)} aria-label={'Move ' + TIEBREAKER_NAMES[key] + ' down'}>Down</Button>
              <Button disabled={order.length === 1} onClick={() => setDraft((all) => ({ ...all, tiebreakers: all.tiebreakers.filter((item) => item !== key) }))}
                aria-label={'Remove ' + TIEBREAKER_NAMES[key]}>Remove</Button>
            </span>
          </div>
        ))}
        {unused.length > 0 && <Pick label="Add a tie-breaker" value="" placeholder="Choose one"
          onChange={(key) => key && setDraft((all) => ({ ...all, tiebreakers: [...all.tiebreakers, key] }))}
          options={unused.map((key) => ({ value: key, label: TIEBREAKER_NAMES[key] }))} />}
      </fieldset>
    </SavePanel>
  );
}

// A hand order for one pool, or for the best-placed table: start from the computed order and move teams.
export function OrderEditor({ stage, scope, title, rows, teamName, commit, ...panel }) {
  const [initial] = useState(() => {
    const saved = stage.overrideSettings?.[scope];
    const current = rows.map((row) => row.teamId);
    const order = (saved?.teamIds ?? []).filter((id) => current.includes(id));
    return {
      mode: (saved?.enabled ?? Boolean(stage.overrides?.[scope])) ? 'manual' : 'automatic',
      order: [...order, ...current.filter((id) => !order.includes(id))],
      reason: saved?.reason ?? '',
    };
  });
  const [draft, setDraft] = useState(initial);
  const move = (at, offset) => setDraft((all) => {
    const next = [...all.order];
    [next[at], next[at + offset]] = [next[at + offset], next[at]];
    return { ...all, order: next };
  });
  const path = '/stages/' + stage.id + '/overrides';
  return (
    <SavePanel {...panel} title={title} initial={initial} draft={draft} saveLabel="Save order"
      disabled={draft.mode === 'manual' && !draft.order.length}
      save={() => commit(path, 'PUT', draft.mode === 'automatic' ? { scope, mode: draft.mode } : {
        scope, mode: draft.mode, team_ids: draft.order, reason: draft.reason.trim() || null,
      }, 'Order saved.')}>
      <Choices label="Ranking mode" required value={draft.mode}
        choices={[{ value: 'automatic', label: 'Automatic' }, { value: 'manual', label: 'Hand order' }]}
        onChange={(mode) => setDraft((all) => ({ ...all, mode }))} />
      {draft.mode === 'automatic' ? <p className="m-0 text-cell text-fg-secondary">Rankings follow match results and pool rules. Any saved hand order is kept for later.</p> : <>
      {draft.order.map((id, at) => (
        <div key={id} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <span className="text-cell">{at + 1}. {teamName(id)}</span>
          <span className="flex gap-2">
            <Button disabled={at === 0} onClick={() => move(at, -1)} aria-label={'Move ' + teamName(id) + ' up'}>Up</Button>
            <Button disabled={at === draft.order.length - 1} onClick={() => move(at, 1)} aria-label={'Move ' + teamName(id) + ' down'}>Down</Button>
          </span>
        </div>
      ))}
      <label className={labelClass}>Reason (optional)
        <input className={fieldClass} maxLength={200} value={draft.reason} placeholder="Drawn by lots"
          onChange={(event) => setDraft((all) => ({ ...all, reason: event.target.value }))} />
      </label>
      </>}
    </SavePanel>
  );
}

const STYLES = [
  { value: 'fixed', label: 'Fixed table' },
  { value: 'seeded', label: 'Seeded' },
  { value: 'draw', label: 'Drawn' },
];
const STYLE_NOTE = {
  fixed: 'You write the first-round pairings. Later rounds follow from them.',
  seeded: 'The first seed meets the last, the second the one before it, and the best seeds meet late.',
  draw: 'The entrants are drawn at random. Two entrants from one pool are never drawn against each other.',
};

// Builds a knockout stage's slots: a fixed table, seeded entrants or a draw, with an optional third-place match.
export function BracketBuilder({ stage, stages, teams, hasSlots, entrantsCount, commit, ...panel }) {
  const pools = stages.filter((row) => row.kind === 'groups' && row.sort_order < stage.sort_order);
  const [draft, setDraft] = useState({ style: pools.length ? 'seeded' : 'fixed', third: false, pairs: 4 });
  const [initial] = useState(draft);
  const [sides, setSides] = useState({});
  const pairCount = Number(draft.pairs);
  const side = (at, which) => sides[at + which] ?? null;
  const valid = draft.style !== 'fixed'
    ? entrantsCount >= 2 && (entrantsCount & (entrantsCount - 1)) === 0
    : Array.from({ length: pairCount }).every((_, at) => side(at, 'home') && side(at, 'away'));
  const save = () => commit('/stages/' + stage.id + '/bracket', 'POST', {
    style: draft.style, third_place: draft.third, replace: hasSlots,
    ...(draft.style === 'fixed' ? { pairs: Array.from({ length: pairCount }).map((_, at) => [sourcePayload(side(at, 'home')), sourcePayload(side(at, 'away'))]) } : {}),
  }, 'Bracket built.');
  return (
    <SavePanel {...panel} title={'Build the ' + stage.name + ' bracket'} initial={initial} draft={draft} save={save} saveLabel="Build bracket" disabled={!valid}>
      {hasSlots && <p role="status" className="m-0 text-cell text-fg-secondary">This replaces the slots the stage has now. Fixtures stay in the season.</p>}
      <Choices label="Style" required value={draft.style} onChange={(style) => setDraft((all) => ({ ...all, style }))} choices={STYLES} />
      <p className="m-0 text-cell text-fg-secondary">{STYLE_NOTE[draft.style]}</p>
      <Choices label="Third-place match" required value={draft.third ? 'yes' : 'no'} onChange={(value) => setDraft((all) => ({ ...all, third: value === 'yes' }))}
        choices={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />
      {draft.style === 'fixed' ? <>
        <Pick label="Matches in the first round" value={String(draft.pairs)} onChange={(pairs) => setDraft((all) => ({ ...all, pairs }))}
          options={[1, 2, 4, 8, 16, 32].map((n) => ({ value: String(n), label: String(n) }))} />
        {Array.from({ length: pairCount }).map((_, at) => (
          <fieldset key={at} className="m-0 grid min-w-0 gap-3 rounded-card border-0 p-0">
            <legend className={fieldLabelClass}>Match {at + 1}</legend>
            <SourceFields side={'Match ' + at + ' home'} source={side(at, 'home')} leagues={[]} pools={pools} previous={[]} teams={teams}
              onChange={(value) => setSides((all) => ({ ...all, [at + 'home']: value }))} />
            <SourceFields side={'Match ' + at + ' away'} source={side(at, 'away')} leagues={[]} pools={pools} previous={[]} teams={teams}
              onChange={(value) => setSides((all) => ({ ...all, [at + 'away']: value }))} />
          </fieldset>
        ))}
      </> : <p className="m-0 text-cell">
        {entrantsCount} entrants from the pools: each pool&apos;s place winners in pool order, then the best-placed teams.
        {!valid && ' A bracket needs 2, 4, 8, 16, 32 or 64 entrants. Change the number of teams that go on, or use a fixed table.'}
      </p>}
    </SavePanel>
  );
}
