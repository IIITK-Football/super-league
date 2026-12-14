import { useEffect, useRef, useState } from 'react';
import { Loader2, Save, Trash2, X } from 'lucide-react';
import { fetchApi } from '../../hooks/useApi';
import { ghostButton, labelClass, primaryButton } from './adminStyles';
import { LOGO_SIDE, shrinkImage } from '../../lib/shrinkImage';

const MAX_BYTES = 2 * 1024 * 1024;

// A division's optional logo (dictator only): the current logo, or a clear "no logo" state where the division shows its
// name instead; a PNG is chosen and previewed here and only sent when saved. The server checks the file again.
// eslint-disable-next-line react/prop-types -- this codebase does not use prop-types
export default function DivisionLogo({ division, onChanged }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const input = useRef(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const clear = () => {
    setFile(null);
    setPreview('');
    if (input.current) input.current.value = '';
  };

  const choose = (event) => {
    const picked = event.target.files?.[0];
    setMessage('');
    if (!picked) { clear(); return; }
    if (picked.type !== 'image/png') { clear(); setError('The logo must be a PNG image.'); return; }
    if (picked.size > MAX_BYTES) { clear(); setError('The logo must be no larger than 2 MB.'); return; }
    setError('');
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
  };

  const run = async (action, request, success) => {
    setBusy(action);
    setError('');
    setMessage('');
    try {
      await request();
      clear();
      setMessage(success);
      await onChanged?.();
    } catch (failure) {
      setError(failure.message || 'Something went wrong. Try again.');
    } finally {
      setBusy('');
    }
  };

  const save = () => run('save', async () => {
    const body = new FormData();
    body.set('logo', await shrinkImage(file, { maxSide: LOGO_SIDE * 2 }));
    return fetchApi(`/admin/divisions/${division.id}/logo`, { method: 'POST', body });
  }, 'Logo saved.');
  const remove = () => run('remove', () => fetchApi(`/admin/divisions/${division.id}/logo`, { method: 'DELETE' }), 'Logo removed.');

  return (
    <section aria-label={`Logo of ${division.name}`} className="space-y-4 rounded-card border border-rule bg-surface-card p-5">
      <h3 className="display m-0 text-card-title">Logo of {division.name}</h3>
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-card border border-rule bg-surface p-2">
          {preview ? <img src={preview} alt="Preview of the new logo" className="max-h-full max-w-full object-contain" />
            : division.logo_url ? <img src={division.logo_url} alt={`${division.name} logo`} className="max-h-full max-w-full object-contain" />
              : <span className="display text-center text-note text-fg-secondary">{division.short_name || division.name}</span>}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {!division.logo_url && !preview && <p className="m-0 text-sm text-fg-secondary">No logo. The division shows its name instead.</p>}
          <label className={labelClass}>Choose a PNG (64 to 2048 px, up to 2 MB)
            <input ref={input} type="file" accept="image/png" onChange={choose} disabled={!!busy} className="mt-1 block w-full max-w-full text-sm" />
          </label>
          <div className="flex flex-wrap gap-2">
            {file && <button type="button" onClick={save} disabled={!!busy} className={primaryButton}>
              {busy === 'save' ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : <><Save size={14} /> Save logo</>}
            </button>}
            {file && <button type="button" onClick={clear} disabled={!!busy} className={ghostButton}><X size={13} /> Cancel</button>}
            {division.logo_url && !file && <button type="button" onClick={remove} disabled={!!busy} className={ghostButton}>
              {busy === 'remove' ? <><Loader2 size={13} className="animate-spin" /> Removing…</> : <><Trash2 size={13} /> Remove logo</>}
            </button>}
          </div>
        </div>
      </div>
      {error && <p role="alert" className="m-0 rounded-input border border-danger bg-surface p-3 text-sm text-danger">{error}</p>}
      {message && <p role="status" className="m-0 rounded-input border border-accent bg-surface p-3 text-sm text-fg">{message}</p>}
    </section>
  );
}
