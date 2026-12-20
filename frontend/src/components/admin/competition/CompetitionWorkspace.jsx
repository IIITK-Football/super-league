/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { fetchApi } from '../../../hooks/useApi';
import { Button } from '../../ui';
import { JumpRail, RailSection } from '../../ui/JumpRail';
import { EmptyState, ErrorState, Skeleton } from '../../ui/states';
import { Badge, EditPanel, Facts, Notice, PageHeader, Row, RowList, Section, ShortList, useConfirm } from '../kit';
import { AssignmentEditor, SlotEditor, StagesEditor } from './CompetitionEditors';
import { PosterBatch } from '../../poster/PosterBatch';
import { neededInSeason } from '../../../lib/poster/posterFlow';
import { BracketBuilder, OrderEditor, PoolRulesEditor, PoolsEditor } from './PoolEditors';

const sections = [
  { id: 'stages', label: 'Stages' },
  { id: 'pools', label: 'Pools' },
  { id: 'brackets', label: 'Brackets' },
  { id: 'stage-fixtures', label: 'Fixtures' },
];
const states = { unscheduled: 'No fixture', scheduled: 'Scheduled', live: 'Live', decided: 'Decided', level: 'Level' };
const scheduleDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function fixtureName(match, teamName) {
  return teamName(match.home_team_id) + ' vs ' + teamName(match.away_team_id);
}

function fixtureOption(match, teamName, mapped) {
  return {
    id: match.id,
    name: [fixtureName(match, teamName), match.date && scheduleDate.format(new Date(match.date)), mapped?.code].filter(Boolean).join(' · '),
  };
}

function ConflictEditor({ conflict, teamName, commit, onClose, saving, error }) {
  const confirm = useConfirm();
  const pair = ({ home, away }) => teamName(home) + ' vs ' + teamName(away);
  const decide = async (replace) => {
    if (replace && !(await confirm({ title: 'Replace the bracket fixture?', body: 'The played match keeps its result and history. A new fixture takes its bracket slot.',
      confirmLabel: 'Replace fixture' }))) return;
    await commit('/slots/' + conflict.slotId + '/decision', 'POST', { decision: replace ? 'replace' : 'keep' },
      replace ? 'New fixture scheduled. The played result was kept.' : 'Played fixture kept in the bracket.');
  };
  return (
    <EditPanel open title={'Review ' + conflict.code} onClose={() => { if (!saving) onClose(); }} error={error}
      footer={<>
        <Button variant="primary" loading={saving} onClick={() => decide(false)}>Keep played fixture</Button>
        <Button disabled={saving} onClick={() => decide(true)}>Replace fixture</Button>
      </>}>
      <Facts items={[[ 'Played fixture', pair(conflict.actual) ], [ 'Expected teams', pair(conflict.expected) ]]} />
    </EditPanel>
  );
}

export default function CompetitionWorkspace({ season }) {
  const confirm = useConfirm();
  const endpoint = '/admin/seasons/' + season.id + '/competition';
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [posters, setPosters] = useState(null); // fixtures created in bulk, drawn one by one: { key, ids }
  useEffect(() => {
    const controller = new AbortController();
    fetchApi(endpoint, { signal: controller.signal }).then((answer) => {
      if (!controller.signal.aborted) setData(answer.data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    });
    return () => controller.abort();
  }, [endpoint, reload]);

  const open = (panel) => { setError(''); setNotice(''); setEditor(panel); };
  const onClose = () => { setError(''); setEditor(null); };
  // New fixtures get their share posters drawn here, with progress; a failed one keeps its fixture and offers Try again.
  const drawNewPosters = async () => {
    try { setPosters({ key: Date.now(), ids: await neededInSeason(season.id) }); } catch (failure) { setError(failure.message); }
  };
  const commit = async (path, method, body, message, after) => {
    if (saving) return;
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const answer = await fetchApi(endpoint + path, { method, body: JSON.stringify(body) });
      setData(answer.data);
      setEditor(null);
      setNotice(message);
      if (after) await after();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };
  const header = <PageHeader title="Stages and brackets" />;
  if (!data) {
    return <div className="grid min-w-0 gap-6">{header}{
      loadError ? <ErrorState thing="the competition" problem={loadError} onRetry={() => { setLoadError(''); setReload((count) => count + 1); }} />
        : <Skeleton shape="table" label="Loading stages and brackets" />
    }</div>;
  }

  const { competition, stages, slots, teams, matches } = data;
  const byTeam = new Map(teams.map((team) => [team.id, team]));
  const teamName = (id) => byTeam.get(id)?.name ?? 'To be decided';
  const byStage = new Map(stages.map((stage) => [stage.id, stage]));
  const byMatch = new Map(slots.map((slot) => [slot.match_id, slot]));
  const resolved = new Map(competition.stages.flatMap((stage) => (stage.slots ?? []).map((slot) => [slot.id, slot])));
  const conflicts = new Set(competition.conflicts.map((conflict) => conflict.slotId));
  const pending = new Map(competition.proposals.map((proposal) => [proposal.slotId, proposal]));
  const knockout = stages.filter((stage) => stage.kind === 'knockout');
  const poolStages = stages.filter((stage) => stage.kind === 'groups');
  const resolvedPools = new Map(competition.stages.filter((stage) => stage.kind === 'groups').map((stage) => [stage.id, stage]));
  // What a seeded or drawn bracket after this stage would be given: the pools' winners and the best-placed teams.
  const entrantsAfter = (stage) => {
    const pools = poolStages.filter((row) => row.sort_order < stage.sort_order).at(-1);
    if (!pools) return 0;
    return (pools.groups ?? []).length * Number(pools.rules?.advance_per_group ?? 1) + Number(pools.best_placed?.count ?? 0);
  };
  const makeFixtures = async (stage) => {
    if (await confirm({ title: 'Create the pool fixtures?', body: 'Every team plays every other team in its pool once. Fixtures are created once per stage.', confirmLabel: 'Create fixtures' })) {
      commit('/stages/' + stage.id + '/fixtures', 'POST', { legs: 1 }, 'Pool fixtures created.', drawNewPosters);
    }
  };
  const slotsIn = (stage) => slots.filter((slot) => slot.stage_id === stage.id)
    .sort((a, b) => a.round_order - b.round_order || a.position - b.position);
  const panel = { commit, onClose, saving, error };

  return (
    <div className="grid min-w-0 gap-6">
      {header}
      <Notice>{notice}</Notice>
      {posters && <PosterBatch key={posters.key} ids={posters.ids} auto />}
      {!editor && <Notice tone="bad">{error}</Notice>}
      <JumpRail sections={sections}>
        <RailSection id="stages" label="Stages">
          <Section label="Competition format" action={<Button variant="primary" disabled={saving} onClick={() => open({ type: 'stages' })}>Edit stages</Button>}>
            {competition.implicit && <p className="m-0 text-cell text-fg-secondary">This season uses the default stages.</p>}
            <RowList label="Stage order">
              {competition.stages.map((stage) => <Row key={stage.id ?? stage.sortOrder} title={stage.name}
                meta={stage.advanceTopN ? 'Top ' + stage.advanceTopN + ' advance' : undefined} aside={stage.kind === 'league' ? 'League' : stage.kind === 'groups' ? 'Pools' : 'Knockout'} />)}
            </RowList>
          </Section>
        </RailSection>
        <RailSection id="pools" label="Pools">
          {poolStages.length === 0 && <EmptyState body="Add a Pools stage to split the teams into pools that each play a round robin." />}
          {poolStages.map((stage) => {
            const live = resolvedPools.get(stage.id);
            const matchCount = matches.filter((match) => match.stage_id === stage.id).length;
            return (
              <Section key={stage.id} title={stage.name} action={<>
                <Button disabled={saving} onClick={() => open({ type: 'pools', stage })}>Pools and teams</Button>
                <Button disabled={saving} onClick={() => open({ type: 'pool-rules', stage })}>Rules</Button>
                <Button variant="primary" disabled={saving || (stage.groups ?? []).length === 0 || matchCount > 0} onClick={() => makeFixtures(stage)}>Create fixtures</Button>
              </>}>
                {(live?.groups ?? []).length ? <RowList label={stage.name + ' pools'}>
                  {live.groups.map((group) => (
                    <Row key={group.id} title={group.name} label={'Order ' + group.name}
                      meta={group.table.map((row) => row.teamName).join(', ') || 'No teams yet'}
                      aside={group.table.some((row) => row.needsLots) ? <Badge tone="bad">Needs lots</Badge> : stage.overrides?.[group.code] ? <Badge>Ordered by hand</Badge> : group.complete ? <Badge tone="good">Complete</Badge> : undefined}
                      disabled={saving || group.table.length < 2}
                      onOpen={() => open({ type: 'order', stage, scope: group.code, title: 'Order of ' + group.name, rows: group.table })} />
                  ))}
                  {live.best && <Row title={'Best ' + live.best.rank + (live.best.rank === 2 ? 'nd' : live.best.rank === 1 ? 'st' : live.best.rank === 3 ? 'rd' : 'th') + '-placed teams'}
                    label="Order the best-placed teams" meta={live.best.rows.map((row) => row.teamName + (row.needsLots ? ' (pending)' : live.best.complete && !row.qualifies ? ' (out)' : '')).join(', ')}
                    aside={live.best.needsLots ? <Badge tone="bad">Needs lots</Badge> : stage.overrides?.best ? <Badge>Ordered by hand</Badge> : undefined} disabled={saving}
                    onOpen={() => open({ type: 'order', stage, scope: 'best', title: 'Order of the best-placed teams', rows: live.best.rows })} />}
                </RowList> : <EmptyState body="This stage has no pools yet. Choose Pools and teams." />}
              </Section>
            );
          })}
        </RailSection>
        <RailSection id="brackets" label="Brackets">
          {knockout.length === 0 && <EmptyState body="Add a knockout stage to draw a bracket." />}
          {competition.conflicts.length > 0 && <Section title="Fixtures to review">
            <RowList label="Bracket conflicts">
              {competition.conflicts.map((conflict) => <Row key={conflict.slotId} title={conflict.code}
                meta="The played fixture differs from the expected teams" aside={<Badge tone="bad">Review</Badge>}
                label={'Review ' + conflict.code} disabled={saving} onOpen={() => open({ type: 'conflict', conflict })} />)}
            </RowList>
          </Section>}
          {competition.proposals.length > 0 && <Section title="Fixtures ready to fill"
            action={<Button variant="primary" loading={!editor && saving}
              onClick={() => commit('/fill', 'POST', {}, 'Bracket fixtures updated.', drawNewPosters)}>Fill available slots</Button>}>
            <RowList label="Expected fixtures">
              {competition.proposals.map((proposal) => <Row key={proposal.slotId} title={proposal.code}
                meta={teamName(proposal.home) + ' vs ' + teamName(proposal.away)} />)}
            </RowList>
          </Section>}
          {knockout.map((stage) => (
            <Section key={stage.id} title={stage.name} action={<>
              <Button disabled={saving} onClick={() => open({ type: 'bracket', stage })}>Build bracket</Button>
              <Button disabled={saving || slotsIn(stage).length >= 64} onClick={() => open({ type: 'slot', stage })}>Add slot</Button>
            </>}>
              {slotsIn(stage).length ? <RowList label={stage.name + ' slots'}>
                {slotsIn(stage).map((slot) => {
                  const active = resolved.get(slot.id);
                  const showSide = (side) => side?.teamId ? teamName(side.teamId) : side?.label ?? 'To be decided';
                  return <Row key={slot.id} title={slot.code + ' · ' + slot.round_label} label={'Open slot ' + slot.code}
                    meta={showSide(active?.home) + ' vs ' + showSide(active?.away)}
                    aside={conflicts.has(slot.id) ? <Badge tone="bad">Review</Badge> : pending.has(slot.id) ? <Badge tone="good">Ready</Badge> : states[active?.state]}
                    disabled={saving} onOpen={() => open({ type: 'slot-actions', stage, slot })} />;
                })}
              </RowList> : <EmptyState body="This bracket has no slots yet." />}
            </Section>
          ))}
        </RailSection>
        <RailSection id="stage-fixtures" label="Fixtures">
          <ShortList items={matches} label="Competition fixtures" searchLabel="Search fixtures"
            matches={(match, query) => fixtureName(match, teamName).toLowerCase().includes(query)}
            empty="There are no fixtures for this season yet."
            render={(match) => {
              const slot = byMatch.get(match.id);
              const stage = byStage.get(match.stage_id);
              return <Row key={match.id} title={fixtureName(match, teamName)} meta={slot?.code ?? stage?.name ?? 'Default stage'}
                aside={match.date && scheduleDate.format(new Date(match.date))}
                disabled={saving} onOpen={stages.length && !slot ? () => open({ type: 'fixture-stage', match }) : undefined} />;
            }} />
        </RailSection>
      </JumpRail>
      {editor?.type === 'stages' && <StagesEditor data={data} {...panel} />}
      {editor?.type === 'pools' && <PoolsEditor stage={editor.stage} teams={teams} {...panel} />}
      {editor?.type === 'pool-rules' && <PoolRulesEditor stage={editor.stage} stages={stages} {...panel} />}
      {editor?.type === 'order' && <OrderEditor stage={editor.stage} scope={editor.scope} title={editor.title} rows={editor.rows} teamName={teamName} {...panel} />}
      {editor?.type === 'bracket' && <BracketBuilder stage={editor.stage} stages={stages} teams={teams} hasSlots={slotsIn(editor.stage).length > 0} entrantsCount={entrantsAfter(editor.stage)} {...panel} />}
      {editor?.type === 'slot' && <SlotEditor stage={editor.stage} slot={editor.slot} slots={slotsIn(editor.stage)} stages={stages} teams={teams} {...panel} />}
      {editor?.type === 'slot-actions' && <EditPanel open title={editor.slot.code + ' · ' + editor.slot.round_label} onClose={onClose}>
        <Button variant="primary" onClick={() => open({ ...editor, type: 'slot-match' })}>Assign fixture</Button>
        <Button onClick={() => open({ ...editor, type: 'slot' })}>Edit slot</Button>
      </EditPanel>}
      {editor?.type === 'slot-match' && <AssignmentEditor {...panel} title={'Assign fixture to ' + editor.slot.code} label="Fixture"
        initial={editor.slot.match_id ?? ''} empty="No fixture"
        options={matches.map((match) => fixtureOption(match, teamName, byMatch.get(match.id)))}
        onSave={(match_id) => commit('/slots/' + editor.slot.id + '/match', 'PUT', { match_id }, 'Fixture assignment saved.')} />}
      {editor?.type === 'fixture-stage' && <AssignmentEditor {...panel} title={fixtureName(editor.match, teamName)} label="Stage"
        initial={editor.match.stage_id ?? ''} empty="Default stage" options={stages}
        onSave={(stage_id) => commit('/matches/' + editor.match.id + '/stage', 'PUT', { stage_id }, 'Stage assignment saved.')} />}
      {editor?.type === 'conflict' && <ConflictEditor conflict={editor.conflict} teamName={teamName} {...panel} />}
    </div>
  );
}
