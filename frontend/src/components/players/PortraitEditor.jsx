/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import { Button } from '../ui';
import FutCard from './FutCard';
import { PORTRAIT_ACCEPT, loadSavedPortrait, rasterizePortraitSource, removePortraitBackground, renderPortrait } from '../../lib/portraitImage';

const centre = { x: 0, y: 0 };

function Editing({ source, card, onUse, onCancel }) {
  const [step, setStep] = useState('crop');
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
  }, [step]);

  useEffect(() => {
    if (!cropArea || cropArea.rotation !== rotation) return undefined;
    let active = true;
    let url;
    renderPortrait(source.image, cropArea.percentages, rotation).then((file) => {
      if (!active) return;
      url = URL.createObjectURL(file);
      setPreview({ file, url, cropArea });
    }).catch(() => { if (active) setError('This crop could not be prepared. Try another photo.'); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [source, cropArea, rotation]);

  const framed = !interacting && cropArea && preview?.cropArea === cropArea && cropArea.rotation === rotation;
  const job = step === 'preview' && removeBackground && framed ? preview : null;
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
  if (step === 'preview') return (
    <section className="grid w-full gap-4" aria-label="Portrait editor">
      <h3 ref={heading} tabIndex={-1} className="display m-0 text-card-title">Preview portrait</h3>
      {framed && <div className="justify-self-center"><FutCard {...card} size={176} portrait={result} /></div>}
      <label className="flex min-h-target items-center gap-3 text-cell">
        <input type="checkbox" checked={removeBackground} className="size-5 accent-accent"
          onChange={(event) => { setRemoval(null); setRemoveBackground(event.target.checked); }} />
        Remove background
      </label>
      {removing && <p className="m-0 text-note" role="status">Removing background…</p>}
      {outcome?.failed && (
        <div className="grid justify-items-start gap-2">
          <p className="m-0 text-cell text-danger" role="alert">The cutout could not be prepared. Your original background is shown.</p>
          <Button onClick={() => setAttempt((value) => value + 1)}>Retry removal</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
        <Button variant="primary" disabled={!framed || removing} onClick={() => onUse(result.file)}>Use photo</Button>
        <Button onClick={() => { setRemoval(null); setStep('crop'); }}>Back to crop</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </section>
  );

  return (
    <section className="grid w-full gap-3" aria-label="Portrait editor">
      <h3 ref={heading} tabIndex={-1} className="display m-0 text-card-title">Crop portrait</h3>
      <div className="relative aspect-square w-full max-w-[280px] overflow-hidden rounded-card bg-black">
        <Cropper image={source.url} crop={crop} zoom={zoom} rotation={rotation} aspect={1} objectFit="cover"
          onCropChange={setCrop} onZoomChange={setZoom} disableAutomaticStylesInjection
          cropperProps={{ 'aria-label': 'Photo framing. Use arrow keys to move the photo.' }}
          onInteractionStart={() => setInteracting(true)} onInteractionEnd={() => setInteracting(false)}
          onCropComplete={(percentages) => setCropArea((old) => {
            if (old?.rotation === rotation && Object.keys(percentages).every((key) => old.percentages[key] === percentages[key])) return old;
            return { percentages, rotation };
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
      <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
        <Button variant="primary" disabled={!framed} onClick={() => setStep('preview')}>Preview photo</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {error && <p className="m-0 text-cell text-danger" role="alert">{error}</p>}
    </section>
  );
}

export default function PortraitEditor({ card, label = 'Portrait file', text = 'Choose photo', disabled, onUse, onEditingChange, currentUrl = card?.player?.image_url, playerId = card?.player?.id }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const picker = useRef(null);
  const loading = useRef(null);
  const opener = useRef(null);
  const current = useRef(null);
  const editing = useRef(onEditingChange);
  editing.current = onEditingChange;

  useEffect(() => () => {
    loading.current?.abort();
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = null;
    editing.current?.(false);
  }, []);

  const close = () => {
    loading.current?.abort();
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = null;
    setSource(null);
    setOpening(false);
    editing.current?.(false);
    (opener.current?.isConnected ? opener.current : picker.current)?.focus();
  };

  const openPhoto = async (getPhoto, control, message) => {
    loading.current?.abort();
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = null;
    const controller = new AbortController();
    loading.current = controller;
    opener.current = control;
    setSource(null);
    setError('');
    setOpening(true);
    editing.current?.(true);
    try {
      const file = await rasterizePortraitSource(await getPhoto(controller.signal));
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file);
      current.current = url;
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!controller.signal.aborted) setSource({ image, url });
    } catch {
      if (controller.signal.aborted) return;
      close();
      setError(message);
    } finally {
      if (!controller.signal.aborted) setOpening(false);
    }
  };

  const select = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) openPhoto(() => file, picker.current, 'This photo could not be opened. Try a JPEG, PNG or WebP.');
  };

  return (
    <div className="grid w-full min-w-0 justify-items-start gap-3">
      <label className="display inline-flex min-h-target cursor-pointer items-center rounded-pill border border-rule px-5 text-pill text-fg focus-within:outline-2 focus-within:outline-accent">
        {text}
        <input ref={picker} type="file" accept={PORTRAIT_ACCEPT} className="sr-only" aria-label={label} disabled={disabled} onChange={select} />
      </label>
      {currentUrl && !source && !opening && (
        <Button disabled={disabled} onClick={(event) => openPhoto(
          (signal) => loadSavedPortrait(currentUrl, playerId, signal), event.currentTarget,
          'The current photo could not be opened. You can try again or choose another photo.',
        )}>Edit current photo</Button>
      )}
      {opening && <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-note" role="status">Opening photo…</p>
        <Button onClick={close}>Cancel</Button>
      </div>}
      {error && <p className="m-0 text-cell text-danger" role="alert">{error}</p>}
      {source && <Editing key={source.url} source={source} card={card} onCancel={close}
        onUse={(file) => { close(); onUse(file); }} />}
    </div>
  );
}
