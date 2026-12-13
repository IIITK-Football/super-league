/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// How a season's matches are shared: which match the link opens, and the title, description and picture
// people see in the preview. The link and what it opens right now are read as facts; the text is changed in a panel.
// A stage (quarter-final, final) can have its own text, which wins over the division's for its matches.
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button } from '../ui/Button';
import { Choices } from '../ui/Choices';
import { Skeleton } from '../ui/states';
import { useToast } from '../ui/Toast';
import { fieldClass, fieldLabelClass, secondaryClass } from '../ui/controls';
import { useStaleWhileLoading } from '../ui/useStaleWhileLoading';
import { Badge, EditPanel, Facts, PageHeader, Row, RowList, Section, useConfirm } from './kit';
import { useDashboardScope } from './kit/scope';
import { SharePreviews } from './SharePreviews';
import { copyLink, shortLinkFor } from '../../lib/share';

const FIELDS = ['title', 'description', 'image_url'];
const blank = { title: '', description: '', image_url: '', pinned_match_id: '', destination: 'match' };
const fromRow = (row) => ({ ...blank, ...Object.fromEntries(Object.entries(row ?? {}).filter(([, v]) => v != null)) });
const matchName = (m) => `${m.home?.name ?? 'TBD'} v ${m.away?.name ?? 'TBD'} · ${new Date(m.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${m.status === 'live' ? ' · live' : ''}`;

export default function ShareWorkspace({ season }) {
  const scope = useDashboardScope();
  const toast = useToast();
  const confirm = useConfirm();
  const load = useStaleWhileLoading(async () => (await fetchApi(`/admin/seasons/${season.id}/share`)).data, [season.id]);
  const data = load.data;
  const [editing, setEditing] = useState(null); // { kind, ref, name }
  const [draft, setDraft] = useState(blank);
  const [state, setState] = useState({ busy: false, error: '', uploading: false });
  const base = `/admin/seasons/${season.id}/share`;
  const rowFor = (kind, ref) => data?.content.find((c) => c.kind === kind && (kind === 'division' || (kind === 'stage' ? c.stage_id : c.match_id) === ref));

  useEffect(() => {
    if (editing && data) { setDraft(fromRow(rowFor(editing.kind, editing.ref))); setState({ busy: false, error: '', uploading: false }); }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = fromRow(editing && data ? rowFor(editing.kind, editing.ref) : null);
  const dirty = Boolean(editing) && JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (key) => (event) => setDraft({ ...draft, [key]: event.target.value });

  const save = async (event) => {
    event.preventDefault();
    setState((s) => ({ ...s, busy: true, error: '' }));
    const fields = Object.fromEntries(FIELDS.map((k) => [k, draft[k].trim()]));
    if (editing.kind === 'division') { fields.pinned_match_id = draft.pinned_match_id || ''; fields.destination = draft.destination; }
    try {
      await fetchApi(base, { method: 'PUT', body: JSON.stringify({ kind: editing.kind, ref: editing.ref, fields }) });
      await load.reload();
      setEditing(null);
      toast('Share settings saved.');
    } catch (failure) { setState((s) => ({ ...s, busy: false, error: failure.message })); }
  };

  const remove = async () => {
    if (!(await confirm({ title: `Remove the text for ${editing.name}?`, body: 'Its matches go back to the division text.', confirmLabel: 'Remove', danger: true }))) return;
    try {
      await fetchApi(base, { method: 'DELETE', body: JSON.stringify({ kind: editing.kind, ref: editing.ref }) });
      await load.reload();
      setEditing(null);
      toast('Removed.');
    } catch (failure) { setState((s) => ({ ...s, error: failure.message })); }
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setState((s) => ({ ...s, uploading: true, error: '' }));
    const body = new FormData();
    body.append('image', file);
    try {
      const { data: result } = await fetchApi(`${base}/image`, { method: 'POST', body });
      setDraft((d) => ({ ...d, image_url: result.image_url }));
      setState((s) => ({ ...s, uploading: false }));
    } catch (failure) { setState((s) => ({ ...s, uploading: false, error: failure.message })); }
  };

  const choosePlate = async (plate) => {
    if (plate === data.poster_plate) return;
    try {
      await fetchApi(base, { method: 'PUT', body: JSON.stringify({ kind: 'plate', fields: { plate } }) });
      await load.reload();
      toast('Poster background saved. Redraw the posters marked Poster needed.');
    } catch (failure) { toast(failure.message); }
  };

  const copy = async () => {
    try { await copyLink(shortLinkFor(data.link)); toast('Link copied.'); } catch { toast('The link could not be copied.'); }
  };

  let body;
  if (!data && load.error) body = <div role="alert" className="flex flex-wrap items-center gap-3 text-cell"><span>{load.error}</span><button type="button" className={secondaryClass} onClick={load.reload}>Try again</button></div>;
  else if (!data) body = <Skeleton shape="table" label="Loading share settings" />;
  else {
    const division = rowFor('division');
    const preview = data.preview;
    const pinned = data.matches.find((m) => m.id === division?.pinned_match_id);
    const opens = preview?.match ? `${preview.match.home} v ${preview.match.away}${preview.match.status === 'live' ? ' (live)' : ''}` : 'The fixtures';
    const label = `grid gap-2 ${fieldLabelClass}`;
    body = (
      <div className="grid grid-cols-1 gap-8">
        <SharePreviews data={data} season={season} divisionName={scope.division?.name} base={base} onSaved={load.reload} />
        <Section title="Poster background">
          <Choices required label="Fixture posters in this season" value={data.poster_plate ?? 'fog'} onChange={choosePlate}
            choices={[{ value: 'fog', label: 'Fog' }, { value: 'stadium', label: 'Stadium' }]} />
        </Section>
        <Section title="Share link" action={<button type="button" onClick={copy} className={secondaryClass}>Copy link</button>}>
          <Facts items={[
            ['Link', <span key="l" className="break-all font-mono text-cell">{data.link}</span>],
            ['Opens now', opens],
            ['Match', pinned ? <Badge key="p" tone="good">Pinned</Badge> : 'The live match, else the next'],
          ]} />
        </Section>

        <Section title="Division text" action={<button type="button" onClick={() => setEditing({ kind: 'division', ref: null, name: 'the division' })} className={secondaryClass}>Edit</button>}>
          <Facts items={[
            ['Pinned match', pinned ? matchName(pinned) : 'None'],
            ['Opens', (division?.destination ?? 'match') === 'match' ? 'The match' : 'The fixtures'],
            ['Title', division?.title ?? 'The teams'],
            ['Description', division?.description ?? 'The division and kick-off'],
            ['Picture', division?.image_url ? <img key="i" src={division.image_url} alt="" className="h-16 w-28 rounded-input object-cover" /> : 'The site picture'],
          ]} />
        </Section>

        <Section title="Stages">
          {!data.stages.length ? <p className="m-0 text-cell text-fg-secondary">This season has no stages yet. Add them under Stages and brackets to word a quarter-final or final differently.</p> : (
            <RowList label="Stage text">
              {data.stages.map((stage) => (
                <Row key={stage.id} title={stage.name} meta={rowFor('stage', stage.id)?.title ?? 'Uses the division text'}
                  aside={rowFor('stage', stage.id) ? <Badge tone="good">Own text</Badge> : null}
                  onOpen={() => setEditing({ kind: 'stage', ref: stage.id, name: stage.name })} />
              ))}
            </RowList>
          )}
        </Section>

        <EditPanel id="share-editor" open={Boolean(editing)} title={editing ? `Share text: ${editing.name}` : ''} onClose={() => setEditing(null)} dirty={dirty} error={state.error}
          footer={<>
            <Button variant="primary" type="submit" form="share-form" loading={state.busy} disabled={!dirty}>Save</Button>
            {editing && editing.kind !== 'division' && rowFor(editing.kind, editing.ref) && <Button variant="danger" onClick={remove}>Remove</Button>}
          </>}>
          {editing && (
            <form id="share-form" onSubmit={save} className="grid grid-cols-1 gap-4">
              {editing.kind === 'division' && (
                <>
                  <Choices required label="Match to share" value={draft.pinned_match_id} onChange={(v) => setDraft({ ...draft, pinned_match_id: v })}
                    choices={[{ value: '', label: 'The live match, else the next' }, ...data.matches.map((m) => ({ value: m.id, label: matchName(m) }))]} />
                  <Choices required label="The link opens" value={draft.destination} onChange={(v) => setDraft({ ...draft, destination: v })}
                    choices={[{ value: 'match', label: 'The match' }, { value: 'fixtures', label: 'Fixtures' }]} />
                </>
              )}
              <label className={label}>Title<input value={draft.title} maxLength={90} onChange={set('title')} placeholder="The teams" className={`${fieldClass} normal-case`} /></label>
              <label className={label}>Description<textarea rows={3} value={draft.description} maxLength={300} onChange={set('description')} className={`${fieldClass} py-3 normal-case`} /></label>
              <div className="grid gap-2">
                <span className={fieldLabelClass}>Picture</span>
                {draft.image_url && <img src={draft.image_url} alt="Share preview" className="aspect-[1.91/1] w-full rounded-input bg-surface-card object-cover" />}
                <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a picture" onChange={upload} disabled={state.uploading} className="text-cell" />
                {state.uploading && <p role="status" className="m-0 text-note text-fg-secondary">Uploading</p>}
                {draft.image_url && <button type="button" className={secondaryClass} onClick={() => setDraft({ ...draft, image_url: '' })}>Remove picture</button>}
              </div>
            </form>
          )}
        </EditPanel>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="Share" meta={scope.division?.name} />
      {body}
    </div>
  );
}
