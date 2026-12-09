/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The captain's fixtures that need a lineup, each a row that opens its lineup editor.
import { Badge, PageHeader, Row, RowList, Section } from '../admin/kit';
import { ErrorState, Skeleton } from '../ui';
import { useStaleWhileLoading } from '../ui/useStaleWhileLoading';
import { fetchApi } from '../../hooks/useApi';
import LineupEditor from '../lineup/LineupEditor';
import { teamNote, useCaptainScope } from './scope';

const dayTime = (value) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const STATUS = { submitted: 'Submitted', draft: 'Draft' };

function Fixtures({ entry }) {
  const { current, path } = useCaptainScope();
  const fixtures = useStaleWhileLoading(async () => (await fetchApi(`/captain/entries/${entry}/lineup-fixtures`)).data, [entry]);
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Lineups" meta={teamNote(current)} />
      <Section title="Fixtures">
        {fixtures.error ? <ErrorState thing="the fixtures" problem={fixtures.error} onRetry={fixtures.reload} />
          : !fixtures.data ? <Skeleton shape="row" label="Loading fixtures" />
            : fixtures.data.length === 0 ? <p className="m-0 text-cell text-fg-secondary">No fixtures need a lineup right now.</p>
              : <RowList label="Fixtures">
                {fixtures.data.map((match) => <Row key={match.match_id} to={path('lineups', match.match_id)}
                  title={`${match.home ? 'vs' : 'at'} ${match.opponent}`} meta={match.date ? dayTime(match.date) : 'Kickoff to be set'}
                  aside={<Badge tone={match.lineup_status === 'submitted' ? 'good' : 'quiet'}>{match.lineup_status === 'submitted' ? (match.published ? 'Public' : STATUS.submitted) : STATUS[match.lineup_status] ?? 'Not set'}</Badge>} />)}
              </RowList>}
      </Section>
    </div>
  );
}

export default function LineupsPage() {
  const { current, where } = useCaptainScope();
  if (where.sub) return <LineupEditor key={`${where.sub}:${current.entry}`} matchId={where.sub} entryId={current.entry} />;
  return <Fixtures key={current.entry} entry={current.entry} />;
}
