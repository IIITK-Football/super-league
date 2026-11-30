/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Pause, Play } from 'lucide-react';
import { cn } from '../../utils/cn';
import { nextStart } from './showcaseStart';

// Data saver and reduced motion: the poster and a play button, never autoplay.
const quiet = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || window.navigator.connection?.saveData);

// The showcase footage: an HLS video, muted and looping, started at this visit's timestamp. It pauses while out of
// view or in a hidden tab. `onReady` fires once there is a picture to show (the video's first frame, or the poster
// when the video cannot play).
export const ShowcaseVideo = forwardRef(function ShowcaseVideo({ footage, onReady, controls, className }, ref) {
  const video = useRef(null);
  useImperativeHandle(ref, () => video.current);
  const [wanted, setWanted] = useState(() => !quiet());
  const [playing, setPlaying] = useState(false);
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
      if (!wanted || !inView.current || document.hidden) { el.pause(); return; }
      // Only a refusal to autoplay gives up. A play interrupted while the stream attaches is retried on `canplay`.
      el.play()?.catch((error) => { if (error?.name === 'NotAllowedError') setWanted(false); });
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

  return (
    <>
      <video ref={video} className={className} aria-label={footage.alt} poster={footage.poster} muted playsInline loop preload="auto"
        onLoadedData={() => ready.current?.()} onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      {/* Nothing sits on the footage during the opening; the control appears once it has docked, or when it is the
          only way to play. */}
      {(controls || !wanted) && (
        <button type="button" onClick={() => setWanted(!playing)} aria-label={playing ? 'Pause video' : 'Play video'}
          className={cn('absolute bottom-3 right-3 z-(--z-content) grid size-target place-items-center rounded-pill bg-surface-sheet/70 text-fg hover:bg-surface-sheet')}>
          {playing ? <Pause aria-hidden="true" className="size-5" /> : <Play aria-hidden="true" className="size-5" />}
        </button>
      )}
    </>
  );
});
