/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Link previews for every page: each one Automated (the text and cover the site writes) or Custom (the dictator's title,
// description and a 1200×630 cover). The panel shows the preview as WhatsApp draws it, and Check link fetches the page
// the way a crawler does and lists the tags it got, so a link can be tested before it is posted.
import { drawPageCover } from '../../lib/poster/posterFlow';
import { useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { copyLink, shareMeta, shortLink } from '../../lib/share';
import { Button } from '../ui/Button';
import { Choices } from '../ui/Choices';
import { useToast } from '../ui/Toast';
import { fieldClass, fieldLabelClass, secondaryClass } from '../ui/controls';
import { Badge, EditPanel, Row, RowList, Section } from './kit';

// WhatsApp cuts a title at about 60 characters and a description at about 150.
const LIMITS = { title: 60, description: 150 };

// The preview as a chat app draws it: the cover, the title, the description and the site's address.
export function LinkPreview({ title, description, image, alt }) {
  const host = typeof window === 'undefined' ? '' : window.location.host;
  return (
    <figure aria-label="Link preview" className="m-0 w-full max-w-[22rem] overflow-hidden rounded-input border border-rule bg-surface-card">
      {image
        ? <img src={image} alt={alt ?? ''} className="block aspect-[1200/630] w-full bg-surface-input object-cover" />
        : <div aria-hidden="true" className="aspect-[1200/630] w-full bg-surface-input" />}
      <figcaption className="grid gap-1 p-3">
        <span className="line-clamp-2 text-cell font-bold text-fg">{title || 'No title yet'}</span>
        {description && <span className="line-clamp-2 text-note text-fg-secondary">{description}</span>}
        <span className="text-note text-fg-muted">{host}</span>
      </figcaption>
    </figure>
  );
}

// "12/60", marked when over the length WhatsApp shows.
function Count({ value, limit }) {
  const over = value.length > limit;
  return <span className={over ? 'text-danger' : 'text-fg-muted'}>{value.length}/{limit}{over ? ' · WhatsApp cuts the rest' : ''}</span>;
}

// The tags a crawler receives for `path`: the page is fetched as HTML and its head read, as WhatsApp would.
async function crawl(path) {
  const response = await fetch(path, { headers: { Accept: 'text/html' }, cache: 'no-store', credentials: 'omit', redirect: 'manual' });
  if (response.type === 'opaqueredirect' || response.status === 302) throw new Error('This shared link redirects before its preview can load.');
  if (!response.ok) throw new Error(`The page answered ${response.status}.`);
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  const tags = [...doc.head.querySelectorAll('meta[property], meta[name]')]
    .map((m) => [m.getAttribute('property') || m.getAttribute('name'), m.getAttribute('content') ?? ''])
    .filter(([key]) => /^(og:|twitter:|description$)/.test(key));
  return [['title', doc.title], ...tags];
}

function CheckLink({ path, meta }) {
  const toast = useToast();
  const [state, setState] = useState({ busy: false, tags: null, error: '' });
  const [copying, setCopying] = useState(false);
  const check = async () => {
    setState({ busy: true, tags: null, error: '' });
    try { setState({ busy: false, tags: await crawl(await shortLink(...meta)), error: '' }); } catch (failure) { setState({ busy: false, tags: null, error: failure.message }); }
  };
  const copy = async () => {
    setCopying(true);
    try {
      await copyLink(shortLink(...meta));
      toast('Link copied.');
    } catch {
      toast('The link could not be copied.');
    } finally {
      setCopying(false);
    }
  };
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={secondaryClass} onClick={check} disabled={state.busy}>{state.busy ? 'Checking' : 'Check link'}</button>
        <button type="button" className={secondaryClass} onClick={copy} disabled={copying}>{copying ? 'Copying' : 'Copy link'}</button>
        <span className="break-all text-note text-fg-secondary">{path}</span>
      </div>
      {state.error && <p role="alert" className="m-0 text-cell text-danger">{state.error}</p>}
      {state.tags && (
        <dl aria-label="Tags a crawler receives" className="m-0 grid grid-cols-1 border-t border-rule">
          {state.tags.map(([key, value]) => (
            <div key={key} className="grid gap-1 border-b border-rule py-2">
              <dt className="font-mono text-note text-fg-secondary">{key}</dt>
              <dd className="m-0 break-words text-cell text-fg">{value || '—'}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// The scopes of a season, in the order a visitor meets them. `meta` is how to ask share_meta for the page's preview.
function scopesFor(data, season, divisionName) {
  const division = data.division;
  const slug = data.season;
  const base = `/${division}/${slug}`;
  return [
    { scope: 'home', name: 'Home page', note: 'Every division', path: '/', meta: ['home', {}] },
    { scope: 'division', name: divisionName ?? 'Division', note: 'Every season of the division', path: `/${division}`, meta: ['division', { division }] },
    { scope: 'season', name: 'Season page', note: season.name, path: base, meta: ['season', { division, season: slug }] },
    ...(data.sections ?? []).map(({ key, label }) => ({
      scope: key, name: label, note: season.name, path: `${base}/${key}`,
      meta: key === 'registration' ? ['registration', { division, season: slug }] : ['section', { division, season: slug, section: key }],
    })),
    { scope: 'article', name: 'News articles', note: 'Every article', path: null, meta: null },
  ];
}

const rowOf = (data, scope) => data.content.find((c) => c.kind === 'page' && c.scope === scope);

export function SharePreviews({ data, season, divisionName, base, onSaved }) {
  const toast = useToast();
  const [open, setOpen] = useState(null);
  const [draft, setDraft] = useState(null);
  const [auto, setAuto] = useState({ meta: null, error: '' });
  const [state, setState] = useState({ busy: false, uploading: false, error: '' });
  const scopes = scopesFor(data, season, divisionName);
  const saved = open ? rowOf(data, open.scope) : null;

  useEffect(() => {
    if (!open) return undefined;
    setDraft({ custom: Boolean(saved?.custom), title: saved?.title ?? '', description: saved?.description ?? '', image_url: saved?.image_url ?? '' });
    setState({ busy: false, uploading: false, error: '' });
    setAuto({ meta: null, error: '' });
    if (!open.meta) return undefined;
    let current = true;
    shareMeta(...open.meta)
      .then((meta) => current && setAuto({ meta, error: '' }))
      .catch((failure) => current && setAuto({ meta: null, error: /404|no preview/i.test(failure.message) ? 'This page is not public now, so its address shows the site preview.' : failure.message }));
    return () => { current = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const before = { custom: Boolean(saved?.custom), title: saved?.title ?? '', description: saved?.description ?? '', image_url: saved?.image_url ?? '' };
  const dirty = Boolean(draft) && JSON.stringify(draft) !== JSON.stringify(before);
  const set = (key) => (event) => setDraft({ ...draft, [key]: event.target.value });

  const save = async (event) => {
    event.preventDefault();
    setState((s) => ({ ...s, busy: true, error: '' }));
    const fields = draft.custom
      ? { custom: true, title: draft.title.trim(), description: draft.description.trim(), image_url: draft.image_url }
      : { custom: false };
    try {
      await fetchApi(base, { method: 'PUT', body: JSON.stringify({ kind: 'page', scope: open.scope, fields }) });
      await onSaved();
      setOpen(null);
      toast(draft.custom ? 'Custom preview saved.' : 'Back to the automated preview.');
    } catch (failure) { setState((s) => ({ ...s, busy: false, error: failure.message })); }
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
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

  // The league template as a page's cover: the title over the season's poster background, saved as any other cover.
  const fromTemplate = async () => {
    setState((s) => ({ ...s, uploading: true, error: '' }));
    try {
      const jpeg = await drawPageCover({ kicker: divisionName, title: draft.title.trim() || open.name, footer: season.name, plate: data.poster_plate });
      const body = new FormData();
      body.append('image', new File([jpeg], 'cover.jpg', { type: 'image/jpeg' }));
      const { data: result } = await fetchApi(`${base}/image`, { method: 'POST', body });
      setDraft((d) => ({ ...d, image_url: result.image_url }));
      setState((s) => ({ ...s, uploading: false }));
    } catch (failure) { setState((s) => ({ ...s, uploading: false, error: failure.message })); }
  };

  const shown = draft?.custom
    ? { title: draft.title, description: draft.description, image: draft.image_url || auto.meta?.image?.url, alt: draft.title }
    : { title: auto.meta?.title, description: auto.meta?.description, image: auto.meta?.image?.url, alt: auto.meta?.image?.alt };
  const label = `grid gap-2 ${fieldLabelClass}`;

  return (
    <Section title="Link previews">
      <p className="m-0 max-w-[65ch] text-cell text-fg-secondary">What a shared link shows in WhatsApp and elsewhere. Automated previews follow the page; set one to Custom for a special cover.</p>
      <RowList label="Link previews">
        {scopes.map((item) => {
          const row = rowOf(data, item.scope);
          return (
            <Row key={item.scope} title={item.name} meta={row?.custom ? row.title : item.note}
              aside={row?.custom ? <Badge tone="good">Custom</Badge> : <Badge tone="quiet">Automated</Badge>}
              onOpen={() => setOpen(item)} />
          );
        })}
      </RowList>

      <EditPanel id="preview-editor" open={Boolean(open)} title={open ? `Preview: ${open.name}` : ''} onClose={() => setOpen(null)} dirty={dirty} error={state.error}
        footer={<Button variant="primary" type="submit" form="preview-form" loading={state.busy} disabled={!dirty || state.uploading}>Save</Button>}>
        {open && draft && (
          <form id="preview-form" onSubmit={save} className="grid grid-cols-1 gap-5">
            <Choices required label="Preview" value={draft.custom ? 'custom' : 'auto'} onChange={(v) => setDraft({ ...draft, custom: v === 'custom' })}
              choices={[{ value: 'auto', label: 'Automated' }, { value: 'custom', label: 'Custom' }]} />
            {draft.custom ? (
              <>
                <label className={label}>
                  <span className="flex flex-wrap justify-between gap-2">Title <Count value={draft.title} limit={LIMITS.title} /></span>
                  <input required value={draft.title} maxLength={90} onChange={set('title')} className={fieldClass} />
                </label>
                <label className={label}>
                  <span className="flex flex-wrap justify-between gap-2">Description <Count value={draft.description} limit={LIMITS.description} /></span>
                  <textarea required rows={3} value={draft.description} maxLength={300} onChange={set('description')} className={`${fieldClass} py-3`} />
                </label>
                <div className="grid gap-2">
                  <span className={fieldLabelClass}>Cover, exactly 1200 × 630</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a cover" onChange={upload} disabled={state.uploading} className="text-cell" />
                  <button type="button" className={`${secondaryClass} justify-self-start`} disabled={state.uploading} onClick={fromTemplate}>Draw it from the league template</button>
                  {state.uploading && <p role="status" className="m-0 text-note text-fg-secondary">Uploading</p>}
                  {draft.image_url
                    ? <button type="button" className={`${secondaryClass} justify-self-start`} onClick={() => setDraft({ ...draft, image_url: '' })}>Remove cover</button>
                    : <p className="m-0 text-note text-fg-secondary">Without one, the automated cover is used.</p>}
                </div>
              </>
            ) : (
              <p className="m-0 text-cell text-fg-secondary">
                {open.scope === 'article' ? 'Each article shares its own title, summary and picture.' : 'The site writes this preview from the page and keeps it current.'}
              </p>
            )}
            {(open.meta || draft.custom) && <div className="grid gap-2">
              <span className={fieldLabelClass}>As WhatsApp shows it</span>
              {auto.error && !draft.custom
                ? <p className="m-0 text-cell text-fg-secondary">{auto.error}</p>
                : (open.meta && !auto.meta && !draft.custom ? <div aria-label="Loading the preview" className="aspect-[1200/630] w-full max-w-[22rem] animate-pulse rounded-input bg-surface-input" /> : <LinkPreview {...shown} />)}
            </div>}
            {open.path && <CheckLink path={open.path} meta={open.meta} />}
          </form>
        )}
      </EditPanel>
    </Section>
  );
}
