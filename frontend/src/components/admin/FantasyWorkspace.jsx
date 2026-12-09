/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A season's prediction game: switched on or off, which kinds of prediction it takes, and what each is worth. Read as
// facts, changed in the panel. Switching it off hides it from the menu and stops new or changed picks; people can still
// open the picks they saved and the standings. Points already given change only when matches are graded again.
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { StatField } from '../ui/StatField';
import { Skeleton } from '../ui/states';
import { useToast } from '../ui/Toast';
import { secondaryClass } from '../ui/controls';
import { Badge, EditPanel, Facts, Notice, PageHeader, Section, useConfirm } from './kit';
import { useDashboardScope } from './kit/scope';
import { useStaleWhileLoading } from '../ui/useStaleWhileLoading';

const POINTS = [
  ['exact_points', 'Exact score', 'scoreline_enabled'], ['outcome_points', 'Right result', 'outcome_enabled'], ['goal_penalty', 'Lost per goal out', 'scoreline_enabled'],
  ['scorer_points', 'Each right scorer', 'scoreline_enabled'], ['assist_points', 'Each right assist', 'scoreline_enabled'],
];
const toDraft = (data) => ({ enabled: data.enabled, ...Object.fromEntries(Object.entries(data.settings).map(([k, v]) => [k, typeof v === 'boolean' ? v : String(v)])) });
export const draftProblem = (d) => (!d.scoreline_enabled && !d.outcome_enabled ? 'Keep at least one kind of prediction on.'
  : POINTS.some(([key]) => d[key] === '' || !/^\d{1,4}$/.test(d[key])) ? 'Points are whole numbers from 0 to 9999.' : '');

export default function FantasyWorkspace({ season }) {
  const scope = useDashboardScope();
  const toast = useToast();
  const confirm = useConfirm();
  const load = useStaleWhileLoading(async () => (await fetchApi(`/admin/seasons/${season.id}/fantasy`)).data, [season.id]);
  const data = load.data;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [state, setState] = useState({ busy: false, error: '' });
  useEffect(() => { if (editing && data) { setDraft(toDraft(data)); setState({ busy: false, error: '' }); } }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = Boolean(draft && data) && JSON.stringify(draft) !== JSON.stringify(toDraft(data));
  const flip = (key) => (event) => setDraft({ ...draft, [key]: event.target.checked });

  const save = async (event) => {
    event.preventDefault();
    const problem = draftProblem(draft);
    if (problem) { setState({ busy: false, error: problem }); return; }
    if (data.enabled && !draft.enabled && !(await confirm({ title: 'Switch predictions off?', body: 'They leave the menu and nobody can add or change a pick. Saved picks and the standings stay open.', confirmLabel: 'Switch off', danger: true }))) return;
    setState({ busy: true, error: '' });
    const { enabled, ...rest } = draft;
    const settings = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, typeof v === 'boolean' ? v : Number(v)]));
    try {
      await fetchApi(`/admin/seasons/${season.id}/fantasy`, { method: 'PUT', body: JSON.stringify({ enabled, settings }) });
      await load.reload();
      setEditing(false);
      toast('Fantasy settings saved.');
    } catch (failure) { setState({ busy: false, error: failure.message }); }
  };

  let body;
  if (!data && load.error) body = <div role="alert" className="flex flex-wrap items-center gap-3 text-cell"><span>{load.error}</span><button type="button" className={secondaryClass} onClick={load.reload}>Try again</button></div>;
  else if (!data) body = <Skeleton shape="table" label="Loading fantasy" />;
  else {
    const s = data.settings;
    const kinds = [s.scoreline_enabled && 'Score', s.outcome_enabled && 'Win, draw or loss'].filter(Boolean).join(' and ');
    body = (
      <Section title="Prediction game" action={<button type="button" onClick={() => setEditing(true)} className={secondaryClass}>Edit</button>}>
        <Facts items={[
          ['Predictions', <Badge key="b" tone={data.enabled ? 'good' : 'quiet'}>{data.enabled ? 'On' : 'Off'}</Badge>],
          ['People predict', kinds],
          ...POINTS.filter(([, , on]) => s[on]).map(([key, label]) => [label, String(s[key])]),
          ['Picks made', String(data.predictions)],
        ]} />
        <p className="m-0 text-note text-fg-secondary">A pick can be changed until kick-off or the match going live, whichever is first.</p>
      </Section>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Fantasy" meta={scope.division?.name} />
      {body}
      <EditPanel id="fantasy-editor" open={editing && Boolean(draft)} title="Prediction game" onClose={() => setEditing(false)} dirty={dirty} error={state.error}
        footer={<Button variant="primary" type="submit" form="fantasy-form" loading={state.busy} disabled={!dirty}>Save</Button>}>
        {draft && (
          <form id="fantasy-form" onSubmit={save} className="grid grid-cols-1 gap-4">
            <Switch checked={draft.enabled} onChange={flip('enabled')}>Predictions are on</Switch>
            <Switch checked={draft.scoreline_enabled} onChange={flip('scoreline_enabled')}>Predict the score</Switch>
            <Switch checked={draft.outcome_enabled} onChange={flip('outcome_enabled')}>Award points for the right result</Switch>
            <div className="grid grid-cols-2 gap-4">
              {POINTS.filter(([, , on]) => draft[on]).map(([key, label]) => (
                <StatField key={key} label={label} min={0} max={9999} value={draft[key]} onChange={(v) => setDraft({ ...draft, [key]: v })} />
              ))}
            </div>
            <Notice tone="good">Points already given change only when you grade those matches again.</Notice>
          </form>
        )}
      </EditPanel>
    </div>
  );
}
