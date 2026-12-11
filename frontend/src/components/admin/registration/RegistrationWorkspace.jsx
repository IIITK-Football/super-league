/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The season's registration on one page, in four short parts: Applicants (the live funnel), Review (identity
// exceptions, with a count), Window & hostels, and Form. A rail (a menu on smaller screens) jumps between them and the
// address keeps the part (/…/registration#review). Another season swaps the content in place.
import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import { fetchApi } from '../../../hooks/useApi';
import { Skeleton } from '../../ui/states';
import { secondaryClass } from '../../ui/controls';
import { JumpRail, RailSection } from '../../ui/JumpRail';
import { staleClass, useStaleWhileLoading } from '../../ui/useStaleWhileLoading';
import { PageHeader } from '../kit';
import { useDashboardScope } from '../kit/scope';
import { Applicants } from './Applicants';
import { Review } from './Review';
import { WindowTab } from './WindowTab';
import { FormTab } from './FormTab';
import { SquadRulesTab } from './SquadRulesTab';
import { Exports } from './Exports';

export const PARTS = [['applicants', 'Applicants'], ['review', 'Review'], ['window', 'Window & hostels'], ['squad', 'Squad rules'], ['form', 'Form'], ['exports', 'Exports']];

function Needs({ load, children }) {
  if (load.data) return <div className={staleClass(load.refreshing)} aria-busy={load.refreshing || undefined}>{children(load.data)}</div>;
  if (load.error) return <div role="alert" className="flex flex-wrap items-center gap-3 text-cell"><span>{load.error}</span><button type="button" className={secondaryClass} onClick={load.reload}>Try again</button></div>;
  return <Skeleton shape="table" label="Loading registration" />;
}

export default function RegistrationWorkspace({ season }) {
  const scope = useDashboardScope();
  const sub = scope.where.sub;
  const [queue, setQueue] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const settings = useStaleWhileLoading(async () => (await fetchApi(`/admin/seasons/${season.id}/registration`)).data, [season.id]);
  const countQueue = useCallback(async () => {
    const { data: requests } = await supabase.rpc('registration_review_queue', { p_season: season.id });
    setQueue(requests?.length ?? 0);
  }, [season.id]);
  useEffect(() => { countQueue(); }, [countQueue]);

  // The old sub-page addresses (/registration/review) open the same part of the one page.
  if (sub) return <Navigate to={`${scope.seasonPath('registration')}${PARTS.some(([id]) => id === sub) ? `#${sub}` : ''}`} replace />;

  const sections = PARTS.map(([id, label]) => ({ id, label, badge: id === 'review' ? queue || null : null }));
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Registration" meta={scope.division.name} />
      <JumpRail sections={sections}>
        <RailSection id="applicants" label="Applicants">
          <Applicants season={season} questions={settings.data?.draft?.questions ?? []} refreshKey={refresh} teamingPath={scope.seasonPath('teaming')} />
        </RailSection>
        <RailSection id="review" label="Review">
          <Review season={season} onChanged={() => { countQueue(); setRefresh((n) => n + 1); }} />
        </RailSection>
        <RailSection id="window" label="Window & hostels">
          <Needs load={settings}>{(data) => <WindowTab season={season} data={data} reload={settings.reload} />}</Needs>
        </RailSection>
        <RailSection id="squad" label="Squad rules">
          <SquadRulesTab season={season} />
        </RailSection>
        <RailSection id="form" label="Form">
          <Needs load={settings}>{(data) => <FormTab season={season} data={data} reload={settings.reload} />}</Needs>
        </RailSection>
        <RailSection id="exports" label="Exports">
          <Exports season={season} />
        </RailSection>
      </JumpRail>
    </div>
  );
}
