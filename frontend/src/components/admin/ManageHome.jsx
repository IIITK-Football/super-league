/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, X } from 'lucide-react';
import { fetchApi } from '../../hooks/useApi';
import { useDivisions } from '../../hooks/useDivisions';
import { Button, EmptyState, ErrorState, Field, Skeleton } from '../ui';
import { encodeCommand, formatStart, parseStarts } from './homeSettings';

const Panel = ({ title, children }) => (
  <section aria-label={title} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-card bg-surface-card p-4">
    <h3 className="display m-0 text-card-title">{title}</h3>
    {children}
  </section>
);
const icon = 'grid size-target place-items-center rounded-pill text-fg hover:bg-surface-row-hover disabled:opacity-40';

// How the owner puts a new video into the bucket. Every name is fixed by the app.
function UploadSteps({ upload }) {
  const [copied, setCopied] = useState(false);
  const command = encodeCommand(upload.nextFolder);
  const copy = () => navigator.clipboard?.writeText(command).then(() => setCopied(true), () => setCopied(false));
  return (
    <ol aria-label="Upload a new video" className="m-0 grid list-decimal grid-cols-[minmax(0,1fr)] gap-3 pl-5 text-cell">
      <li>Name the stitched video <code>showcase.mp4</code>, a normal horizontal video (landscape, never turned). In its folder, run this to make the <code>{upload.nextFolder}</code> folder:
        <pre className="m-0 mt-2 overflow-x-auto rounded-input bg-surface-input p-3 text-note">{command}</pre>
        <Button className="mt-2" onClick={copy}>{copied ? 'Copied' : 'Copy command'}</Button>
      </li>
      <li className="break-words">Open the <b>{upload.bucket}</b> bucket, go into its <code>{upload.folderIn ?? 'video'}</code> folder and upload the whole <code>{upload.nextFolder}</code> folder, keeping its name.
        <a href={upload.bucketUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex min-h-target items-center gap-1 text-accent">Open the bucket in Cloudflare<ExternalLink aria-hidden="true" className="size-4" /></a>
        <p className="m-0 text-fg-secondary">It must contain: {upload.files.map((file) => `${upload.nextFolder}/${file}`).join(', ')} and the rest of the chunks.</p>
      </li>
      <li>Below, choose <code>{upload.nextFolder}</code>, give the start times and save. The files are checked before anything changes.</li>
    </ol>
  );
}

export default function ManageHome() {
  const { divisions } = useDivisions({ publicOnly: true });
  const [state, setState] = useState({ loading: true });
  const [form, setForm] = useState(null);
  const [status, setStatus] = useState({ busy: false, error: '', message: '' });

  const latest = useRef(0);

  const load = useCallback(async () => {
    // Only the newest read is applied: an older answer arriving late must not undo what is being edited.
    latest.current += 1;
    const mine = latest.current;
    setState({ loading: true });
    try {
      const [{ data }, news] = await Promise.all([fetchApi('/admin/home'), fetchApi('/news?limit=100')]);
      if (mine !== latest.current) return;
      setState({ data, articles: news.data ?? [] });
      setForm({
        division: data.current_division_id ?? '', version: data.video_version ?? '',
        starts: data.video_starts.map(formatStart).join(', '), news: data.news_ids,
      });
    } catch (failure) {
      if (mine === latest.current) setState({ failure });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (state.loading) return <div className="sl-root p-4"><Skeleton shape="table" label="Loading the home settings" /></div>;
  if (state.failure?.status === 403) return <p role="alert" className="sl-root p-4">Only a dictator can change the home page.</p>;
  if (state.failure || !form) return <div className="sl-root p-4"><ErrorState thing="the home settings" onRetry={load} /></div>;

  const { data, articles } = state;
  const { upload } = data;
  const times = parseStarts(form.starts);
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setStatus((s) => ({ ...s, message: '', error: '' })); };
  const move = (at, by) => { const next = [...form.news]; [next[at], next[at + by]] = [next[at + by], next[at]]; set({ news: next }); };
  const titleOf = (id) => articles.find((a) => a.id === id)?.title ?? 'An older article';
  const versions = [...new Set([data.video_version, upload.nextVersion].filter(Boolean))];
  const save = async (event) => {
    event.preventDefault();
    if (times.error || status.busy) return;
    setStatus({ busy: true, error: '', message: '' });
    try {
      await fetchApi('/admin/home', { method: 'PUT', body: JSON.stringify({
        current_division_id: form.division || null, video_version: form.version ? Number(form.version) : null,
        video_starts: form.version ? times.values : [], news_ids: form.news,
      }) });
      await load();
      setStatus({ busy: false, error: '', message: 'Saved. The home page shows these settings now.' });
    } catch (failure) {
      setStatus({ busy: false, error: failure.message, message: '' });
    }
  };

  return (
    <form onSubmit={save} className="sl-root mx-auto grid w-full min-w-0 max-w-3xl grid-cols-[minmax(0,1fr)] gap-4 p-4">
      <h2 className="sr-only">Home page</h2>
      <Panel title="Current division">
        <Field label="The home page opens on" value={form.division} onChange={(e) => set({ division: e.target.value })}
          options={[{ value: '', label: 'No current division' }, ...divisions.map((d) => ({ value: d.id, label: d.name }))]} />
      </Panel>
      <Panel title="Showcase video">
        <p className="m-0 text-cell">Published now: <b>{data.video_version ? `home-v${data.video_version}` : 'the built-in placeholder clip'}</b></p>
        <UploadSteps upload={upload} />
        <Field label="Video to show" value={String(form.version)} onChange={(e) => set({ version: e.target.value })}
          options={[{ value: '', label: 'Built-in placeholder clip' }, ...versions.map((v) => ({ value: String(v), label: `home-v${v}` }))]} />
        <Field label="Start times, separated by commas" placeholder="0:00, 0:20, 0:40" value={form.starts} error={times.error}
          disabled={!form.version} reason="The placeholder clip has its own start times." onChange={(e) => set({ starts: e.target.value })} />
        <p className="m-0 text-note text-fg-secondary">Visits take the start times in turn. Each plays to the end, then repeats from the beginning.</p>
      </Panel>
      <Panel title="News carousel">
        {form.news.length ? (
          <ol aria-label="Chosen news" className="m-0 grid list-none gap-1 p-0">
            {form.news.map((id, at) => (
              <li key={id} className="flex items-center gap-1 border-b border-rule">
                <span className="min-w-0 flex-1 truncate text-cell">{at + 1}. {titleOf(id)}</span>
                <button type="button" className={icon} aria-label={`Move ${titleOf(id)} up`} disabled={at === 0} onClick={() => move(at, -1)}><ArrowUp aria-hidden="true" className="size-4" /></button>
                <button type="button" className={icon} aria-label={`Move ${titleOf(id)} down`} disabled={at === form.news.length - 1} onClick={() => move(at, 1)}><ArrowDown aria-hidden="true" className="size-4" /></button>
                <button type="button" className={icon} aria-label={`Remove ${titleOf(id)}`} onClick={() => set({ news: form.news.filter((n) => n !== id) })}><X aria-hidden="true" className="size-4" /></button>
              </li>
            ))}
          </ol>
        ) : <EmptyState body="Nothing chosen: the carousel shows the latest five articles." />}
        {articles.length > 0 && form.news.length < 10 && (
          <Field label="Add an article" value="" onChange={(e) => e.target.value && set({ news: [...form.news, e.target.value] })}
            options={[{ value: '', label: 'Choose an article' }, ...articles.filter((a) => !form.news.includes(a.id)).map((a) => ({ value: a.id, label: a.title }))]} />
        )}
      </Panel>
      {status.error && <p role="alert" className="m-0 rounded-input border border-danger p-3 text-cell">{status.error}</p>}
      {status.message && <p role="status" className="m-0 text-cell text-accent">{status.message}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary" loading={status.busy} disabled={Boolean(times.error)}>Save home page</Button>
        <Button href="/" arrow>View the home page</Button>
      </div>
    </form>
  );
}
