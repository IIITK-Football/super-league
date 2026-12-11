/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Fantasy grading for the season's finished matches: grade a match once, grade it again when its events changed
// afterwards, or regrade every prediction. Each asks first, with the confirm card.
import { useState } from 'react';
import { fetchApi } from '../../../hooks/useApi';
import { Button, EmptyState, ErrorState, Skeleton } from '../../ui';
import { useStaleWhileLoading } from '../../ui/useStaleWhileLoading';
import { Badge, Notice, Row, RowList, Section, useConfirm } from '../kit';
import { useDashboardScope } from '../kit/scope';

export default function Grading() {
  const { division, season } = useDashboardScope();
  const confirm = useConfirm();
  const load = useStaleWhileLoading(async () => (await fetchApi(`/admin/matches?status=completed&division=${encodeURIComponent(division.slug)}&season=${encodeURIComponent(season.id)}`)).data ?? [], [division.slug, season.id]);
  const [busy, setBusy] = useState('');
  const [outcome, setOutcome] = useState(null);
  const matches = load.data;

  const run = async (key, path, body) => {
    setBusy(key); setOutcome(null);
    try {
      const result = await fetchApi(path, { method: 'POST', ...(body && { body: JSON.stringify(body) }) });
      setOutcome({ tone: 'good', text: result.message ?? 'Done.' });
      await load.reload();
    } catch (failure) {
      setOutcome({ tone: 'bad', text: `That did not finish: ${String(failure.message).replace(/\.$/, '')}.` });
    } finally { setBusy(''); }
  };
  const grade = async (m) => {
    const name = `${m.home_team_name} vs ${m.away_team_name}`;
    if (await confirm({ title: `${m.is_graded ? 'Grade again' : 'Grade'} ${name}?`, confirmLabel: m.is_graded ? 'Grade again' : 'Grade' })) run(m.id, '/admin/predictions/grade', { match_id: m.id });
  };
  const regradeAll = async () => {
    if (await confirm({ title: 'Regrade every prediction?', body: 'Points are recalculated for every prediction in the database and the leaderboard is synchronised. It may take a few seconds.', confirmLabel: 'Regrade all', danger: true })) run('all', '/admin/predictions/regrade-all');
  };
  const row = (m) => <Row key={m.id} title={`${m.home_team_name} ${m.home_score}–${m.away_score} ${m.away_team_name}`} label={`${m.home_team_name} vs ${m.away_team_name}`}
    meta={m.needs_regrade ? 'The match events changed after grading' : undefined}
    aside={busy === m.id ? 'Working…' : <span className="flex items-center gap-3">
      {m.is_graded && <Badge tone={m.needs_regrade ? 'bad' : 'quiet'}>{m.needs_regrade ? 'Needs regrade' : 'Graded'}</Badge>}
      <Button variant={m.is_graded ? undefined : 'primary'} disabled={Boolean(busy)} onClick={() => grade(m)}>{m.is_graded ? 'Grade again' : 'Grade'}</Button>
    </span>} />;
  const pending = (matches ?? []).filter((m) => !m.is_graded);
  const graded = (matches ?? []).filter((m) => m.is_graded);
  return (
    <div className="grid min-w-0 gap-6">
      <Notice tone={outcome?.tone}>{outcome?.text}</Notice>
      {load.error ? <ErrorState thing="the finished matches" problem={load.error} onRetry={load.reload} />
        : !matches ? <Skeleton shape="row" count={4} label="Loading matches" />
          : matches.length === 0 ? <EmptyState body="No match is finished in this season yet." /> : <>
            <Section title={`To grade (${pending.length})`}>
              {pending.length ? <RowList label="Matches to grade">{pending.map(row)}</RowList> : <p className="m-0 text-cell text-fg-secondary">All caught up.</p>}
            </Section>
            {graded.length > 0 && <Section title={`Graded (${graded.length})`} action={<Button variant="danger" loading={busy === 'all'} disabled={Boolean(busy)} onClick={regradeAll}>Regrade all predictions</Button>}>
              <RowList label="Graded matches">{graded.map(row)}</RowList>
            </Section>}
          </>}
    </div>
  );
}
