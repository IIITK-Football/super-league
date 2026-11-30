import { useLeague } from '../context/LeagueContext';
import { useApi } from '../hooks/useApi';
import { EmptyState, ErrorState, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import { RulesBlocks } from '../components/rules/RulesBlocks';

// The latest published rules of the selected season. A dictator builds and publishes them at /dictator.
export function Rules() {
  const { seasonScope } = useLeague();
  const { data, loading, refetch } = useApi('/rules');
  const rules = data?.success ? data.data.rules : null;

  let content;
  if (loading || !seasonScope.ready) content = <Skeleton shape="article" label="Loading the rules" />;
  else if (!data?.success) content = <ErrorState problem={data?.message || 'The rules could not be loaded.'} onRetry={refetch} />;
  else if (!rules) content = <EmptyState body="Rules have not been published for this season yet." />;
  else content = <RulesBlocks blocks={rules.blocks} />;

  return (
    <>
      <PageHead title={`${seasonScope.divisionRecord?.name ?? ''} Rules`} season />
      {seasonScope.season && <p className="mt-0 mb-5 text-label font-bold uppercase text-fg-secondary">
        {seasonScope.season.name}{rules ? ` · updated ${new Date(rules.published_at).toLocaleDateString()}` : ''}
      </p>}
      {content}
    </>
  );
}
