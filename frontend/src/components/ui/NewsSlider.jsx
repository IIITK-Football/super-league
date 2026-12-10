/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { cn } from '../../utils/cn';
import { EASE_OUT, useLessMotion } from './motion/presets';
import { EmptyState } from './states';

const arrow = 'absolute top-1/2 grid size-target -translate-y-1/2 place-items-center rounded-pill bg-surface-page/80 text-fg opacity-0 focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden [@media(hover:none)]:hidden';
const clamp = (value, last) => Math.max(0, Math.min(last, value));
const GRAB_DISTANCE = 8;
const FLICK_WINDOW = 80;

function StoryBar({ index, position, current, onClick }) {
  const scaleX = useTransform(position, (slide) => Math.max(0, 1 - Math.abs(slide - index)));
  return (
    <button type="button" aria-label={`Show story ${index + 1}`} aria-current={current ? 'true' : undefined} onClick={onClick}
      className="flex h-target flex-1 items-start">
      <span aria-hidden="true" className="block h-[3px] w-full bg-rule">
        <motion.span className="block h-full w-full origin-left bg-accent" style={{ scaleX }} />
      </span>
    </button>
  );
}

// stories: [{ id, title, category, image_url }]. A 2:1 frame that moves by transform (nothing scrolls inside it),
// with the story list beside it from tablet width up.
export function NewsSlider({ stories, articleHref = (story) => `/article/${story.id}`, empty = 'No news yet.', className }) {
  const slides = stories?.slice(0, 5) ?? [];
  const last = Math.max(0, slides.length - 1);
  const order = JSON.stringify(slides.map((story) => story.id));
  const [selected, setSelected] = useState(null);
  const index = Math.max(0, slides.findIndex((story) => story.id === selected));
  const position = useMotionValue(0);
  const x = useTransform(position, (slide) => `${-100 * slide}%`);
  const lessMotion = useLessMotion();
  const gesture = useRef(null);
  const frame = useRef(null);
  const links = useRef([]);
  const focusSlide = useRef(false);
  const suppressClick = useRef(false);
  const previousOrder = useRef(order);

  const clearGesture = () => {
    const drag = gesture.current;
    gesture.current = null;
    if (drag && frame.current?.hasPointerCapture?.(drag.id)) frame.current.releasePointerCapture(drag.id);
  };

  useLayoutEffect(() => {
    if (previousOrder.current !== order) {
      previousOrder.current = order;
      clearGesture();
      position.jump(index);
    }
    if (lessMotion && !gesture.current?.locked) position.jump(index);
    if (focusSlide.current) {
      focusSlide.current = false;
      links.current[index]?.focus({ preventScroll: true });
    }
  }, [index, lessMotion, order, position]);

  if (!slides.length) return <EmptyState body={empty} />;

  const go = (to, instant = false) => {
    const next = clamp(to, last);
    clearGesture();
    if (next !== index) {
      focusSlide.current = document.activeElement === links.current[index];
      setSelected(slides[next].id);
    }
    if (instant || lessMotion) position.jump(next);
    else animate(position, next, { duration: 0.32, ease: EASE_OUT });
  };
  const onKeyDown = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    go(index + step, true);
  };

  const onPointerDown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (!last || event.target.closest('button') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const width = event.currentTarget.clientWidth;
    if (!width) return;
    gesture.current = {
      id: event.pointerId,
      width,
      x: event.clientX,
      y: event.clientY,
      samples: [{ x: event.clientX, time: event.timeStamp }],
      locked: false,
    };
  };
  const onPointerMove = (event) => {
    const drag = gesture.current;
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.locked) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < GRAB_DISTANCE) return;
      if (Math.abs(dy) >= Math.abs(dx)) { clearGesture(); return; }
      drag.locked = true;
      suppressClick.current = true;
      position.stop();
      drag.from = position.get();
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    drag.samples = drag.samples.filter((sample) => event.timeStamp - sample.time < FLICK_WINDOW);
    drag.samples.push({ x: event.clientX, time: event.timeStamp });
    const raw = drag.from - (dx / drag.width);
    const bounded = clamp(raw, last);
    position.set(bounded + (raw - bounded) * 0.3);
  };
  const onPointerUp = (event) => {
    const drag = gesture.current;
    if (drag?.id !== event.pointerId) return;
    if (!drag.locked) { clearGesture(); return; }
    const dx = event.clientX - drag.x;
    const recent = drag.samples.find((sample) => event.timeStamp - sample.time <= FLICK_WINDOW && event.timeStamp > sample.time);
    const velocity = recent ? (event.clientX - recent.x) / (event.timeStamp - recent.time) : 0;
    const flicked = Math.abs(velocity) > 0.11 && Math.sign(velocity) === Math.sign(dx);
    const advance = flicked || Math.abs(dx) > drag.width * 0.25;
    go(advance ? index - Math.sign(dx) : index);
  };
  const onPointerCancel = (event) => {
    if (gesture.current?.id !== event.pointerId) return;
    if (gesture.current.locked) go(index);
    else clearGesture();
  };

  return (
    <div className={cn('font-body grid gap-4 laptop:grid-cols-[2fr_1fr]', className)}>
      <div role="region" aria-roledescription="carousel" aria-label="Top stories. Use the left and right arrow keys." onKeyDown={onKeyDown} className="group relative min-w-0 self-start">
        <div ref={frame} className="relative aspect-[2/1] touch-pan-y touch-pinch-zoom overflow-hidden rounded-card bg-surface-card"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
          onPointerLeave={(event) => { if (!gesture.current?.locked) onPointerCancel(event); }}
          onLostPointerCapture={(event) => { if (event.target === event.currentTarget) onPointerCancel(event); }}
          onClickCapture={(event) => {
            if (!suppressClick.current || !event.detail) return;
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}>
          <motion.div className="flex h-full select-none" style={{ x }}>
            {slides.map((story, i) => (
              <Link key={story.id} ref={(element) => { links.current[i] = element; }} to={articleHref(story)}
                aria-hidden={i === index ? undefined : true} tabIndex={i === index ? 0 : -1} draggable="false"
                className={cn('relative block h-full w-full shrink-0 text-fg no-underline', i !== index && 'pointer-events-none')}>
                {story.image_url && <img src={story.image_url} alt="" draggable="false" decoding="async" loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : undefined} className="size-full object-cover transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.06]" />}
                <span className="absolute inset-x-0 bottom-0 grid justify-items-start gap-2 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-4 pt-12">
                  {story.category && <span className="rounded-card bg-accent px-2 py-0.5 text-note font-extrabold uppercase text-fg-on-accent">{story.category}</span>}
                  <span className="display-italic line-clamp-2 text-balance text-xl leading-tight laptop:text-3xl">{story.title}</span>
                </span>
              </Link>
            ))}
          </motion.div>
          <button type="button" className={cn(arrow, 'left-2')} aria-label="Previous story" disabled={index === 0} onClick={(event) => go(index - 1, event.detail === 0)}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className={cn(arrow, 'right-2')} aria-label="Next story" disabled={index === last} onClick={(event) => go(index + 1, event.detail === 0)}><ChevronRight aria-hidden="true" /></button>
        </div>
        <div className="mt-1 flex gap-1">
          {slides.map((story, i) => (
            <StoryBar key={story.id} index={i} position={position} current={i === index} onClick={(event) => go(i, event.detail === 0)} />
          ))}
        </div>
      </div>
      <ul className="m-0 hidden list-none gap-3 p-0 sm:grid sm:grid-cols-2 laptop:grid-cols-1 laptop:content-start">
        {slides.map((story, i) => (
          <li key={story.id}>
            <button type="button" aria-current={i === index ? 'true' : undefined} onClick={(event) => go(i, event.detail === 0)} className="group/item row-hover flex w-full items-start gap-3 rounded-card p-1 text-left">
              <span className={cn('block aspect-video w-[112px] shrink-0 overflow-hidden rounded-card bg-surface-card', i === index && 'ring-2 ring-accent')}>
                {story.image_url && <img src={story.image_url} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-[scale] duration-600 ease-out-expo motion-safe:group-hover/item:scale-[1.06]" />}
              </span>
              <span className="min-w-0">
                {story.category && <span className="block text-note uppercase text-fg-secondary group-hover/item:text-fg-muted">{story.category}</span>}
                <span className={cn('display-italic line-clamp-2 text-cell', i === index ? 'text-fg' : 'text-fg-muted')}>{story.title}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
