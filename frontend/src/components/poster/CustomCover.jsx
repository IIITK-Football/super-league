/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A dictator's own cover for one fixture (exactly 1200 × 630). It is what a shared link shows, over any poster.
import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button } from '../ui';
import { fieldLabelClass } from '../ui/controls';

export function CustomCover({ matchId, seasonId }) {
  const base = `/admin/seasons/${seasonId}/share`;
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const own = (data) => data?.content?.find((c) => c.kind === 'match' && c.match_id === matchId);
  const show = useCallback((data) => { const row = own(data); setUrl(row?.custom ? row.image_url ?? '' : ''); }, [matchId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fetchApi(base).then(({ data }) => show(data), () => {}); }, [base, show]);

  const save = async (image_url) => {
    const { data } = await fetchApi(base, { method: 'PUT', body: JSON.stringify({ kind: 'match', ref: matchId, fields: { image_url, custom: true } }) });
    show(data);
  };
  const run = async (work) => {
    setBusy(true); setError('');
    try { await work(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };
  const upload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const body = new FormData();
    body.append('image', file);
    run(async () => save((await fetchApi(`${base}/image`, { method: 'POST', body })).data.image_url));
  };
  return (
    <div className="grid justify-items-start gap-2 border-t border-rule pt-4">
      <span className={fieldLabelClass}>Custom cover, exactly 1200 &times; 630</span>
      {url ? <img src={url} alt="The fixture's custom cover" className="aspect-[1200/630] h-auto w-full rounded-card bg-surface-card object-cover" />
        : <p className="m-0 text-note text-fg-secondary">Optional. It replaces the poster in shared links.</p>}
      <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a custom cover" onChange={upload} disabled={busy} className="max-w-full text-cell" />
      {busy && <p role="status" className="m-0 text-note text-fg-secondary">Saving</p>}
      {url && <Button disabled={busy} onClick={() => run(() => save(''))}>Remove custom cover</Button>}
      {error && <p role="alert" className="m-0 text-cell text-danger">{error}</p>}
    </div>
  );
}
