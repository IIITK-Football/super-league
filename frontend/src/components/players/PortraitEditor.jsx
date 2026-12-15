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
  const [cutout, setCutout] = useState(null);
  const [cropArea, setCropArea] = useState(null);
  const [interacting, setInteracting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const work = useRef(null);
  const heading = useRef(null);

  useEffect(() => {
    heading.current?.focus();
    return () => work.current?.abort();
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

  useEffect(() => () => { if (cutout) URL.revokeObjectURL(cutout.url); }, [cutout]);

  const clearRemoval = () => {
    work.current?.abort();
    work.current = null;
    setRemoving(false);
    setCutout(null);
    setError('');
  };

  const change = (setter) => (value) => {
    clearRemoval();
    setter(value);
  };

  const reset = () => {
    clearRemoval();
    setCrop(centre); setZoom(1); setRotation(0);
  };

  const remove = async () => {
    clearRemoval();
    const controller = new AbortController();
    work.current = controller;
    setRemoving(true);
    try {
      const file = await removePortraitBackground(preview.file, controller.signal);
      if (!controller.signal.aborted) setCutout({ file, url: URL.createObjectURL(file), cropArea });
    } catch {
      if (!controller.signal.aborted) setError('Background removal is unavailable. Try again or use this photo with its background.');
    } finally {
      if (!controller.signal.aborted) setRemoving(false);
    }
  };

  const result = cutout || preview;
  const ready = !interacting && cropArea && result?.cropArea === cropArea && cropArea.rotation === rotation;
  return (
    <section className="grid w-full gap-3" aria-label="Portrait editor">
      <h3 ref={heading} tabIndex={-1} className="m-0 text-cell font-semibold">Frame your portrait</h3>
      <div className="relative aspect-square w-full max-w-[280px] overflow-hidden rounded-card bg-black">
        <Cropper image={source.url} crop={crop} zoom={zoom} rotation={rotation} aspect={1}
          onCropChange={change(setCrop)} onZoomChange={change(setZoom)} disableAutomaticStylesInjection
          cropperProps={{ 'aria-label': 'Photo framing. Use arrow keys to move the photo.' }}
          onInteractionStart={() => setInteracting(true)} onInteractionEnd={() => setInteracting(false)}
          onCropComplete={(_, pixels) => setCropArea((old) => {
            if (old?.rotation === rotation && Object.keys(pixels).every((key) => old.pixels[key] === pixels[key])) return old;
            return { pixels, rotation };
          })} />
      </div>
      <label className="flex min-h-target items-center gap-3 text-cell">Zoom
        <input className="min-w-0 flex-1 accent-accent" type="range" min="1" max="3" step="0.01" value={zoom}
          onChange={(event) => change(setZoom)(Number(event.target.value))} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { clearRemoval(); setRotation((angle) => (angle + 90) % 360); setCrop(centre); }}>Rotate 90°</Button>
        <Button onClick={reset}>Reset</Button>
      </div>
      {ready && <CardShowcase {...card} light={false} size={160} portrait={result} />}
      <div className="flex flex-wrap gap-2">
        {removing ? <Button onClick={clearRemoval}>Cancel removal</Button> : cutout
          ? <Button onClick={clearRemoval}>Keep background</Button>
          : <Button disabled={!ready} onClick={remove}>Remove background</Button>}
        <Button variant="primary" disabled={!ready} onClick={() => onUse(result.file)}>Use photo</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {removing && <p className="m-0 text-note" role="status">Removing background…</p>}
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
