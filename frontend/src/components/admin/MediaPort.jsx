import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button } from '../ui';
import { ErrorState, Skeleton } from '../ui/states';
import { Badge, Facts, Notice, PageHeader, Row, RowList, Section, useConfirm } from './kit';

const endpoint = '/admin/media/port';
const NAMES = { players: 'Player portraits', logos: 'Team and division logos', news: 'News images', playstyles: 'Play-style icons', video: 'Home video', screenshots: 'Share screenshots' };
const number = new Intl.NumberFormat('en');
const megabytes = (bytes) => `${(Number(bytes) / 1048576).toFixed(1)} MB`;

// Copies every stored file into its organised bucket, checks each copy, then (only then) changes the stored addresses.
// The old buckets are never written, and Undo puts every address back.
// Kinds the site asks for by name (play-style icons, the home video, share screenshots): the Worker reads the new bucket
// first, so they have no stored addresses for step 3 to change.
const BY_NAME = new Set(['playstyles', 'video', 'screenshots']);

export default function MediaPort() {
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [plan, setPlan] = useState(null);
  const confirm = useConfirm();

  const load = useCallback(() => fetchApi(endpoint).then(({ data }) => { setStatus(data); setLoadError(''); }).catch((error) => setLoadError(error.message)), []);
  useEffect(() => { load(); }, [load]);

  const run = async (name, work, done) => {
    if (busy) return;
    setBusy(name);
    setProblem('');
    setNotice('');
    try {
      const message = await work();
      setNotice(done(message));
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy('');
      load();
    }
  };
  const post = (path, body = {}) => fetchApi(`${endpoint}/${path}`, { method: 'POST', body: JSON.stringify(body) }).then(({ data }) => data);

  const makePlan = () => run('plan', async () => { const data = await post('plan'); setPlan(data); return data; },
    (data) => `Planned ${number.format(data.moves)} files and ${number.format(data.rewrites)} stored addresses.`);
  const copyAll = () => run('copy', async () => {
    let totals = { verified: 0, failed: 0 };
    for (;;) {
      const data = await post('copy', { limit: 8 });
      totals = { verified: totals.verified + data.verified, failed: totals.failed + data.failed };
      setStatus((current) => current && { ...current, remaining: data.remaining });
      if (data.remaining === 0 || data.processed === 0) return { ...totals, left: data.remaining, failedTotal: data.failedTotal };
    }
  }, (data) => `Copied and verified ${number.format(data.verified)} files${data.failedTotal ? `; ${data.failedTotal} could not be copied` : ''}.`);
  const apply = async () => {
    if (!(await confirm({ title: 'Point the stored addresses at the new buckets?', body: 'Every address is replaced only after its copy was verified. The old buckets stay as they are, and Undo puts every address back.', confirmLabel: 'Change addresses' }))) return;
    run('apply', () => post('apply'), (data) => `Changed ${number.format(data.rewritten)} stored addresses.`);
  };
  const undo = async () => {
    if (!(await confirm({ title: 'Put every address back?', body: 'Each address returns to exactly what it was before. The copies in the new buckets stay.', confirmLabel: 'Undo', danger: true }))) return;
    run('undo', () => post('undo'), (data) => `Restored ${number.format(data.restored)} stored addresses.`);
  };

  if (!status) {
    return <div className="grid gap-6"><PageHeader title="Media" />{loadError
      ? <ErrorState thing="the media port" problem={loadError} onRetry={() => { setLoadError(''); load(); }} />
      : <Skeleton shape="table" label="Loading the media port" />}</div>;
  }
  const counts = status.counts ?? [];
  const sum = (field) => counts.reduce((n, row) => n + Number(row[field]), 0);
  const planned = sum('planned') + sum('failed');
  const verified = sum('verified');
  const applied = sum('applied');
  const unbound = status.targets.filter((target) => !target.bound);
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Media" meta="Move every stored file into its organised bucket, with every copy checked, and undo at any point." />
      <Notice>{notice}</Notice>
      {problem && <Notice tone="bad">{problem}</Notice>}
      {unbound.length > 0 && <Notice tone="bad">{`No new bucket is connected for ${unbound.map((t) => NAMES[t.purpose].toLowerCase()).join(', ')} in this environment.`}</Notice>}
      <Facts items={[['Environment', status.environment], ['Planned', number.format(planned)], ['Verified', number.format(verified)], ['Addresses changed', number.format(applied)]]} />
      <Section title="Steps">
        <div className="flex min-w-0 flex-wrap gap-3">
          <Button variant="primary" loading={busy === 'plan'} disabled={!!busy || applied > 0} onClick={makePlan}>1. Plan</Button>
          <Button variant="primary" loading={busy === 'copy'} disabled={!!busy || planned === 0} onClick={copyAll}>2. Copy and verify</Button>
          <Button variant="primary" loading={busy === 'apply'} disabled={!!busy || planned > 0 || verified === 0 || applied > 0} onClick={apply}>3. Change addresses</Button>
          <Button variant="danger" loading={busy === 'undo'} disabled={!!busy || applied === 0} onClick={undo}>Undo</Button>
        </div>
      </Section>
      {plan && (
        <Notice tone={plan.missingCount || plan.unplaced ? 'bad' : 'good'}>
          {`${number.format(plan.objects)} files found. ${plan.missingCount} stored addresses point at a missing file and stay as they are; ${plan.unplaced} point outside these buckets.`}
        </Notice>
      )}
      <Section title="By kind">
        <RowList label="Media by kind">
          {PURPOSES_ORDER.map((purpose) => {
            const row = counts.find((c) => c.purpose === purpose);
            return (
              <Row key={purpose} title={NAMES[purpose]} label={NAMES[purpose]}
                meta={row ? `${number.format(row.verified)} verified, ${number.format(row.planned)} to copy${row.bytes ? `, ${megabytes(row.bytes)}` : ''}` : 'Not planned yet'}
                aside={row && Number(row.failed) > 0 ? <Badge tone="bad">{`${row.failed} failed`}</Badge>
                  : row && Number(row.applied) > 0 ? <Badge tone="good">Changed</Badge>
                  // Read by name, never by a stored address: once every file is copied, the site already reads the new bucket.
                  : row && BY_NAME.has(purpose) && Number(row.verified) > 0 && Number(row.planned) === 0 ? <Badge tone="good">In use</Badge>
                  : undefined} />
            );
          })}
        </RowList>
        <p className="m-0 text-cell text-fg-muted">Play-style icons, the home video and share screenshots are read by name, not by a stored address, so step 3 has nothing to change for them: once copied and verified, the site uses the new copies.</p>
      </Section>
      <Section title="Old buckets, only ever read">
        <RowList label="Old buckets">
          {status.sources.map((source) => (
            <Row key={source.name} title={source.name} label={source.name} meta={NAMES[source.purpose]} aside={<Badge tone={source.bound ? 'good' : 'plain'}>{source.bound ? 'Connected' : 'Not connected'}</Badge>} />
          ))}
        </RowList>
      </Section>
    </div>
  );
}
const PURPOSES_ORDER = ['players', 'logos', 'news', 'playstyles', 'video', 'screenshots'];
