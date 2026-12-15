/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import { Button } from '../ui';
import CardShowcase from './CardShowcase';
import { PORTRAIT_ACCEPT, removePortraitBackground, renderPortrait } from '../../lib/portraitImage';

const centre = { x: 0, y: 0 };

function Editing({ source, card, onUse, onCancel }) {
  const [crop, setCrop] = useState(centre);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [preview, setPreview] = useState(null);
  const [removeBackground, setRemoveBackground] = useState(true);
  const [removal, setRemoval] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [cropArea, setCropArea] = useState(null);
  const [interacting, setInteracting] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (!cropArea || cropArea.rotation !== rotation) return undefined;
    let active = true;
    let url;
    renderPortrait(source.image, cropArea.pixels, rotation).then((file) => {
      if (!active) return;
      url = URL.createObjectURL(file);
      setPreview({ file, url, cropArea });
    }).catch(() => { if (active) setError('This crop could not be prepared. Try another photo.'); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [source, cropArea, rotation]);

  const framed = !interacting && cropArea && preview?.cropArea === cropArea && cropArea.rotation === rotation;
  const job = removeBackground && framed ? preview : null;
  useEffect(() => {
    if (!job) return undefined;
    const controller = new AbortController();
    let url;
    const timer = setTimeout(async () => {
      try {
        const file = await removePortraitBackground(job.file, controller.signal);
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(file);
        setRemoval({ job, attempt, file, url });
      } catch {
        if (!controller.signal.aborted) setRemoval({ job, attempt, failed: true });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [job, attempt]);

  const reset = () => {
    setError('');
    setCrop(centre); setZoom(1); setRotation(0);
  };

  const outcome = job && removal?.job === job && removal.attempt === attempt ? removal : null;
  const removing = Boolean(job && !outcome);
  const result = outcome?.file ? outcome : preview;
  return (
    <section className="grid w-full gap-3" aria-label="Portrait editor">
      <h3 ref={heading} tabIndex={-1} className="m-0 text-cell font-semibold">Frame your portrait</h3>
      <div className="relative aspect-square w-full max-w-[280px] overflow-hidden rounded-card bg-black">
        <Cropper image={source.url} crop={crop} zoom={zoom} rotation={rotation} aspect={1}
          onCropChange={setCrop} onZoomChange={setZoom} disableAutomaticStylesInjection
          cropperProps={{ 'aria-label': 'Photo framing. Use arrow keys to move the photo.' }}
          onInteractionStart={() => { setRemoval(null); setInteracting(true); }} onInteractionEnd={() => setInteracting(false)}
          onCropComplete={(_, pixels) => setCropArea((old) => {
            if (old?.rotation === rotation && Object.keys(pixels).every((key) => old.pixels[key] === pixels[key])) return old;
            return { pixels, rotation };
          })} />
      </div>
      <label className="flex min-h-target items-center gap-3 text-cell">Zoom
        <input className="min-w-0 flex-1 accent-accent" type="range" min="1" max="3" step="0.01" value={zoom}
          onChange={(event) => setZoom(Number(event.target.value))} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { setError(''); setRotation((angle) => (angle + 90) % 360); setCrop(centre); }}>Rotate 90°</Button>
        <Button onClick={reset}>Reset</Button>
      </div>
      <label className="flex min-h-target items-center gap-3 text-cell">
        <input type="checkbox" checked={removeBackground} className="size-5 accent-accent"
          onChange={(event) => { setRemoval(null); setRemoveBackground(event.target.checked); }} />
        Remove background
      </label>
      {framed && <CardShowcase {...card} light={false} size={160} portrait={result} />}
      {removing && <p className="m-0 text-note" role="status">Removing background…</p>}
      {outcome?.failed && (
        <div className="grid justify-items-start gap-2">
          <p className="m-0 text-cell text-danger" role="alert">Background removal is unavailable. Your original background is shown.</p>
          <Button onClick={() => setAttempt((value) => value + 1)}>Retry removal</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!framed || removing} onClick={() => onUse(result.file)}>Use photo</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {error && <p className="m-0 text-cell text-danger" role="alert">{error}</p>}
    </section>
  );
}

export default function PortraitEditor({ card, label = 'Portrait file', text = 'Choose photo', disabled, onUse, onEditingChange }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const picker = useRef(null);
  const current = useRef(null);
  const editing = useRef(onEditingChange);
  editing.current = onEditingChange;

  useEffect(() => () => {
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = null;
    editing.current?.(false);
  }, []);

  const close = () => {
    URL.revokeObjectURL(current.current);
    current.current = null;
    setSource(null);
    setOpening(false);
    editing.current?.(false);
    picker.current?.focus();
  };

  const select = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (current.current) URL.revokeObjectURL(current.current);
    const url = URL.createObjectURL(file);
    current.current = url;
    setSource(null);
    setError('');
    setOpening(true);
    editing.current?.(true);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (url === current.current) setSource({ image, url });
    } catch {
      if (url !== current.current) return;
      close();
      setError('This photo could not be opened. Try a JPEG, PNG or WebP.');
    } finally {
      if (url === current.current) setOpening(false);
    }
  };

  return (
    <div className="grid w-full min-w-0 justify-items-start gap-3">
      <label className="display inline-flex min-h-target cursor-pointer items-center rounded-pill border border-rule px-5 text-pill text-fg focus-within:outline-2 focus-within:outline-accent">
        {text}
        <input ref={picker} type="file" accept={PORTRAIT_ACCEPT} className="sr-only" aria-label={label} disabled={disabled} onChange={select} />
      </label>
      {opening && <p className="m-0 text-note" role="status">Opening photo…</p>}
      {error && <p className="m-0 text-cell text-danger" role="alert">{error}</p>}
      {source && <Editing key={source.url} source={source} card={card} onCancel={close}
        onUse={(file) => { close(); onUse(file); }} />}
    </div>
  );
}
