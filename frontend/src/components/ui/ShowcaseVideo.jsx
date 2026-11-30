/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Pause, Play } from 'lucide-react';
import { cn } from '../../utils/cn';
import { nextStart } from './showcaseStart';

// What Safari accepts as permission to play: a tap, a click or a key. Scrolling and hovering do not count, and no
// page can change that.
const GESTURES = ['touchend', 'pointerup', 'click', 'keydown'];

// Data saver and reduced motion: the poster and a play button, never autoplay.
const quiet = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || window.navigator.connection?.saveData);

// How long a wanted video may stay still before the play button is offered anyway: some browsers neither start nor
// refuse.
const WAIT_MS = 1500;

// The showcase footage: an HLS video, muted and looping, started at this visit's timestamp. It pauses while out of
// view or in a hidden tab. Until it has really played, the video element is invisible (so is anything the browser
// draws on it, such as Safari's own start button) and the poster shows. `ref` is the box the showcase moves. When the browser refuses to autoplay (an iPhone in Low Power Mode), it starts at the
// reader's first tap, click or key. `onReady` fires once there is a picture to show (the first frame, or the poster).
export const ShowcaseVideo = forwardRef(function ShowcaseVideo({ footage, onReady, controls, className }, ref) {
  const video = useRef(null);
  const box = useRef(null);
  useImperativeHandle(ref, () => box.current);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const [wanted, setWanted] = useState(() => !quiet());
  const [playing, setPlaying] = useState(false);
  const [refused, setRefused] = useState(false);
  const [started, setStarted] = useState(false);
  const inView = useRef(true);
  const [start] = useState(() => nextStart(footage.timestamps));
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; }, [onReady]);

  useEffect(() => {
    const el = video.current;
    let hls = null;
    const begin = () => { if (start && el.currentTime < start) el.currentTime = start; };
    const fail = () => ready.current?.();
    el.addEventListener('loadedmetadata', begin);
    if (Hls.isSupported()) {
      // Assume a good connection at first (as the current home page does), so the opening is not soft; hls.js adapts.
      hls = new Hls({ startPosition: start, abrEwmaDefaultEstimate: 10_000_000 });
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) { hls.destroy(); hls = null; fail(); } });
      hls.loadSource(footage.src);
      hls.attachMedia(el);
    } else {
      // Only a browser without Media Source support (an older iPhone) plays the HLS itself. Everywhere else,
      // current Safari included, hls.js gives one behaviour for start times and quality.
      el.src = footage.src;
      el.addEventListener('error', fail);
    }
    return () => {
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
    seen?.observe(box.current.parentElement);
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

  // Started from the reader's own tap, which is what a refusing browser asks for.
  const play = () => {
    setWanted(true);
    video.current?.play()?.catch(() => {});
  };

  return (
    <>
      <div ref={box} data-testid="showcase-footage" className={className}>
        {footage.poster && !started && <img src={footage.poster} alt="" onLoad={() => ready.current?.()} className="absolute inset-0 size-full object-cover" />}
        <video ref={video} className={cn('showcase-video absolute inset-0 size-full object-cover', !started && 'opacity-0')}
          aria-label={footage.alt} muted playsInline loop preload="auto"
          onLoadedData={() => ready.current?.()} onPlaying={() => { setPlaying(true); setStarted(true); setRefused(false); }} onPause={() => setPlaying(false)} />
      </div>
      {/* Not started yet, and it will not by itself (Safari in Low Power Mode, reduced motion, data saver) or has not
          after a moment: one large glass button in the middle. */}
      {!started && (refused || !wanted || waited) && (
        <button type="button" onClick={play} aria-label="Play video"
          className="glass absolute left-1/2 top-1/2 z-(--z-content) grid size-24 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full transition-transform duration-100 hover:scale-105 active:scale-95">
          <Play aria-hidden="true" className="ml-1.5 size-11 fill-current" strokeWidth={1.5} />
        </button>
      )}
      {/* Once it has started, the control appears in the corner after the video docks; nothing sits on the opening. */}
      {started && controls && (
        <button type="button" onClick={() => (playing ? setWanted(false) : play())} aria-label={playing ? 'Pause video' : 'Play video'}
          className="absolute bottom-3 right-3 z-(--z-content) grid size-target place-items-center rounded-pill bg-surface-sheet/70 text-fg hover:bg-surface-sheet">
          {playing ? <Pause aria-hidden="true" className="size-5" /> : <Play aria-hidden="true" className="size-5" />}
        </button>
      )}
    </>
  );
});
