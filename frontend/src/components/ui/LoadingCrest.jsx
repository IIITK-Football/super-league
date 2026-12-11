/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';
import { SHOW_AFTER } from '../../lib/boot';

const LOGO = 168;

// The home opening's loading screen, drawn like a game's, and turned with the opening's video on a phone: the division's logo breathing on black over one line that
// fills with the real progress of the video's first moments, never back and never faked. No words, no spinner. It is
// the same picture, in the same place, as the boot screen in index.html, which it takes over. It appears only once
// `since` (ms into the visit) has passed, so a quick load shows nothing; the opening fades it out with its black cover.
// logo: the division's logo URL (null: none, the line alone). shownLogo: the logo the boot screen was already showing,
// which stays without a new fade. progress: 0 to 1. done: the first frame is ready, and the line completes.
export function LoadingCrest({ logo = null, shownLogo = null, progress = 0, done = false, since = SHOW_AFTER, className }) {
  const [shown, setShown] = useState(() => performance.now() >= since);
  const [entered] = useState(shown); // already on screen when taken over: no entrance
  const [loaded, setLoaded] = useState(() => (logo && logo === shownLogo ? logo : null));
  useEffect(() => {
    if (shown) return undefined;
    const timer = setTimeout(() => setShown(true), Math.max(0, since - performance.now()));
    return () => clearTimeout(timer);
  }, [shown, since]);
  const furthest = useRef(0);
  furthest.current = Math.max(furthest.current, done ? 1 : Math.min(1, Math.max(0, progress)));
  const instant = logo && logo === shownLogo;
  return (
    <div aria-hidden="true" data-loading-crest="" className={cn('pointer-events-none fixed inset-0 grid place-items-center', className)}>
      {/* On a phone the opening's video is turned a quarter to fill the screen; its loading screen is turned with it. */}
      <div className={cn('grid justify-items-center gap-8 max-laptop:rotate-90', !entered && 'transition-opacity duration-(--duration-open) ease-out-expo motion-reduce:transition-none',
        shown ? 'opacity-100' : 'opacity-0')}>
        {/* The logo's place is kept while it loads, so the line never moves; it fades in once it has loaded. */}
        <span className={cn('block size-[168px]', loaded === logo ? 'opacity-100' : 'opacity-0',
          !instant && 'transition-opacity duration-(--duration-open) ease-out-expo motion-reduce:transition-none')}>
          {logo && <img key={logo} src={logo} alt="" width={LOGO} height={LOGO} draggable="false" onLoad={() => setLoaded(logo)}
            className="block size-full select-none object-contain skeleton-breathe" />}
        </span>
        <i className="block h-[2px] w-[120px] overflow-hidden bg-surface-row-hover">
          <i data-fill="" className={cn('block size-full origin-left bg-accent transition-transform ease-out-expo motion-reduce:transition-none',
            done ? 'duration-(--duration-close)' : 'duration-(--duration-slow)')}
            style={{ transform: `scaleX(${furthest.current})` }} />
        </i>
      </div>
    </div>
  );
}
