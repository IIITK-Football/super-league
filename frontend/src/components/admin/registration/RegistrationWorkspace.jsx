/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The season's registration in four pages under one header: Applicants (the live funnel), Review (identity
// exceptions, with a count), Window & hostels, and Form. Each has its own address, /…/registration/<page>.
import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import { fetchApi } from '../../../hooks/useApi';
import { Skeleton } from '../../ui/states';
import { secondaryClass } from '../../ui/controls';
import { PageHeader } from '../kit';
import { useDashboardScope } from '../kit/scope';
import { Applicants } from './Applicants';
import { Review } from './Review';
import { WindowTab } from './WindowTab';
import { FormTab } from './FormTab';

const SUBS = ['review', 'window', 'form'];

export default function RegistrationWorkspace({ season }) {
  const scope = useDashboardScope();
  const sub = scope.where.sub;
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState('');
  const [queue, setQueue] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const load = useCallback(async () => {
    try { setData((await fetchApi(`/admin/seasons/${season.id}/registration`)).data); setFailure(''); }
    catch (error) { setFailure(error.message); }
  }, [season.id]);
  const countQueue = useCallback(async () => {
    const { data: requests } = await supabase.rpc('registration_review_queue', { p_season: season.id });
    setQueue(requests?.length ?? 0);
  }, [season.id]);
  useEffect(() => { load(); countQueue(); }, [load, countQueue]);

  if (sub && !SUBS.includes(sub)) return <Navigate to={scope.seasonPath('registration')} replace />;
  const tabs = [
    { to: scope.seasonPath('registration'), label: 'Applicants' },
    { to: scope.seasonPath('registration', 'review'), label: 'Review', badge: queue || null },
    { to: scope.seasonPath('registration', 'window'), label: 'Window & hostels' },
    { to: scope.seasonPath('registration', 'form'), label: 'Form' },
  ];
  const needsData = sub === 'window' || sub === 'form';
  let body;
  if (!sub) body = <Applicants season={season} questions={data?.draft?.questions ?? []} refreshKey={refresh} />;
  else if (sub === 'review') body = <Review season={season} onChanged={() => { countQueue(); setRefresh((n) => n + 1); }} />;
  else if (needsData && failure && !data) body = <div role="alert" className="flex flex-wrap items-center gap-3 text-cell"><span>{failure}</span><button type="button" className={secondaryClass} onClick={load}>Try again</button></div>;
  else if (needsData && !data) body = <Skeleton shape="table" label="Loading registration" />;
  else if (sub === 'window') body = <WindowTab season={season} data={data} reload={load} />;
  else body = <FormTab season={season} data={data} reload={load} />;

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Registration" meta={`${scope.division.name} · ${season.name}`} tabs={tabs} />
      {body}
    </div>
  );
}
