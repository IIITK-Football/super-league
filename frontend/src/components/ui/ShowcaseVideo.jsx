/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { rememberVisit, visitStart } from './showcaseStart';
import { STAGE, chunkProgress, firstChunkLoader } from './hlsProgress';
import { loadHls } from './loadHls';

// What Safari accepts as permission to play: a tap, a click or a key. Scrolling and hovering do not count, and no
// page can change that.
const GESTURES = ['touchend', 'pointerup', 'click', 'keydown'];

// Data saver and reduced motion: a play button, never autoplay.
const quiet = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || window.navigator.connection?.saveData);

// The showcase footage: an HLS video, muted and looping, started at this visit's timestamp. It pauses while out of
// view or in a hidden tab. When the browser refuses to autoplay (an iPhone in Low Power Mode), it starts at the
// reader's first tap, click or key. `onReady` fires once there is a first frame, or when none can come. There is never a poster
// image (owner, 2026-11-30). `onProgress` reports how far the opening's first moments have loaded (0 to 1), for the
// loading line.
export const ShowcaseVideo = forwardRef(function ShowcaseVideo({ footage, onReady, onProgress, controls, className }, ref) {
  const video = useRef(null);
  useImperativeHandle(ref, () => video.current);
  const [wanted, setWanted] = useState(() => !quiet());
  const [playing, setPlaying] = useState(false);
  const [refused, setRefused] = useState(false);
  const inView = useRef(true);
  const [{ start, next }] = useState(() => visitStart(footage.timestamps));
  useEffect(() => rememberVisit(next), [next]);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; }, [onReady]);
  const progress = useRef(onProgress);
  useEffect(() => { progress.current = onProgress; }, [onProgress]);

  useEffect(() => {
    const el = video.current;
    let hls = null;
    let cancelled = false;
    const begin = () => { if (start && el.currentTime < start) el.currentTime = start; };
    const fail = () => ready.current?.();
    const own = () => {
      // Only a browser without Media Source support (an older iPhone) plays the HLS itself. Everywhere else,
      // current Safari included, hls.js gives one behaviour for start times and quality.
      el.src = footage.src;
      el.addEventListener('error', fail);
    };
    el.addEventListener('loadedmetadata', begin);
    loadHls().then((Hls) => {
      if (cancelled) return;
      if (!Hls.isSupported()) { own(); return; }
      // Open on the sharpest quality: assume the fast campus Wi-Fi at first, and step down only if the measured speed
      // says so.
      const report = (value) => progress.current?.(value);
      const Base = Hls.DefaultConfig?.loader;
      hls = new Hls({ startPosition: start, abrEwmaDefaultEstimate: 60_000_000,
        ...(Base ? { fLoader: firstChunkLoader(Base, (share) => report(chunkProgress(share))) } : {}) });
      hls.on(Hls.Events.LEVEL_LOADED, () => report(STAGE.playlists)); // the line only moves forward, so repeats are harmless
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) { hls.destroy(); hls = null; fail(); } });
      hls.loadSource(footage.src);
      hls.attachMedia(el);
    }).catch(() => { if (!cancelled) own(); });
    return () => {
      cancelled = true;
      el.removeEventListener('loadedmetadata', begin);
      el.removeEventListener('error', fail);
      hls?.destroy();
    };
  }, [footage.src, start]);

  useEffect(() => {
    const el = video.current;
    const sync = () => {
      el.muted = true;
      el.setAttribute('muted', ''); // Safari decides autoplay from the attribute
      if (!wanted || !inView.current || document.hidden) { el.pause(); return; }
      // A play interrupted while the stream attaches is retried on `canplay`. A refusal shows the picture and waits
      // for the reader.
      el.play()?.catch((error) => {
        if (error?.name !== 'NotAllowedError') return;
        setRefused(true);
        ready.current?.();
      });
    };
    sync();
    el.addEventListener('canplay', sync);
    const seen = window.IntersectionObserver
      ? new window.IntersectionObserver(([entry]) => { inView.current = entry.isIntersecting; sync(); })
      : null;
    seen?.observe(el.parentElement);
    document.addEventListener('visibilitychange', sync);
    return () => {
      seen?.disconnect();
      el.removeEventListener('canplay', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [wanted]);

  // Asked again inside the reader's own gesture, which is what the browser requires.
  useEffect(() => {
    if (!refused || !wanted) return undefined;
    const retry = () => { if (inView.current && !document.hidden) video.current?.play()?.catch(() => {}); };
    for (const type of GESTURES) window.addEventListener(type, retry, { capture: true, passive: true });
    return () => { for (const type of GESTURES) window.removeEventListener(type, retry, { capture: true }); };
  }, [refused, wanted]);

  return (
    <>
      <video ref={video} className={className} aria-label={footage.alt} autoPlay={wanted} muted playsInline loop preload="auto"
        onLoadedData={() => ready.current?.()} onPlaying={() => { setPlaying(true); setRefused(false); }} onPause={() => setPlaying(false)} />
      {/* Nothing sits on the footage during the opening; the control appears once it has docked, or when it is the
          only way to play. */}
      {(controls || !wanted) && (
        <button type="button" onClick={() => setWanted(!playing)} aria-label={playing ? 'Pause video' : 'Play video'}
          className="absolute bottom-3 right-3 z-(--z-content) grid size-target place-items-center rounded-pill bg-surface-sheet/70 text-fg hover:bg-surface-sheet">
          {playing ? <Pause aria-hidden="true" className="size-5" /> : <Play aria-hidden="true" className="size-5" />}
        </button>
      )}
    </>
  );
});
