/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { EmptyState } from './states';

const arrow = 'absolute top-1/2 grid size-target -translate-y-1/2 place-items-center rounded-pill bg-surface-page/80 text-fg opacity-0 focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden [@media(hover:none)]:hidden';

// stories: [{ id, title, category, image_url }]. A 2:1 frame that moves by transform (nothing scrolls inside it),
// with the story list beside it from tablet width up.
export function NewsSlider({ stories, articleHref = (story) => `/article/${story.id}`, empty = 'No news yet.', className }) {
  const [at, setAt] = useState(0);
  const drag = useRef(null);
  const dragged = useRef(false);
  if (!stories?.length) return <EmptyState body={empty} />;
  const index = Math.min(at, stories.length - 1);
  const go = (to) => setAt(Math.max(0, Math.min(stories.length - 1, to)));
  const onKeyDown = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    go(index + step);
  };
  const onPointerDown = (event) => { drag.current = event.clientX; dragged.current = false; };
  const onPointerUp = (event) => {
    if (drag.current === null) return;
    const moved = event.clientX - drag.current;
    drag.current = null;
    if (Math.abs(moved) < 40) return;
    dragged.current = true;
    go(index - Math.sign(moved));
  };
  return (
    <div className={cn('font-body grid gap-4 laptop:grid-cols-[2fr_1fr]', className)}>
      <div role="region" aria-roledescription="carousel" aria-label="Top stories. Use the left and right arrow keys." onKeyDown={onKeyDown} className="group relative min-w-0 self-start">
        <div className="relative aspect-[2/1] touch-pan-y overflow-hidden rounded-card bg-surface-card" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
          <div className="flex h-full transition-transform duration-600 ease-out-expo motion-reduce:transition-none" style={{ transform: `translateX(-${index * 100}%)` }}>
            {stories.map((story, i) => (
              <Link key={story.id} to={articleHref(story)} aria-hidden={i === index ? undefined : true} tabIndex={i === index ? 0 : -1} draggable="false"
                onClick={(event) => { if (dragged.current) event.preventDefault(); }}
                className="relative block h-full w-full shrink-0 text-fg no-underline">
                {story.image_url && <img src={story.image_url} alt="" draggable="false" decoding="async" loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : undefined} className="size-full object-cover transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.06]" />}
                <span className="absolute inset-x-0 bottom-0 grid justify-items-start gap-2 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-4 pt-12">
                  {story.category && <span className="rounded-card bg-accent px-2 py-0.5 text-note font-extrabold uppercase text-fg-on-accent">{story.category}</span>}
                  <span className="display-italic line-clamp-2 text-balance text-xl leading-tight laptop:text-3xl">{story.title}</span>
                </span>
              </Link>
            ))}
          </div>
          <button type="button" className={cn(arrow, 'left-2')} aria-label="Previous story" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className={cn(arrow, 'right-2')} aria-label="Next story" disabled={index === stories.length - 1} onClick={() => go(index + 1)}><ChevronRight aria-hidden="true" /></button>
        </div>
        <div className="mt-1 flex gap-1">
          {stories.map((story, i) => (
            <button key={story.id} type="button" aria-label={`Show story ${i + 1}`} aria-current={i === index ? 'true' : undefined} onClick={() => go(i)} className="flex h-target flex-1 items-start">
              <span aria-hidden="true" className={cn('block h-[3px] w-full', i === index ? 'bg-accent' : 'bg-rule')} />
            </button>
          ))}
        </div>
      </div>
      <ul className="m-0 hidden list-none gap-3 p-0 sm:grid sm:grid-cols-2 laptop:grid-cols-1 laptop:content-start">
        {stories.map((story, i) => (
          <li key={story.id}>
            <button type="button" aria-current={i === index ? 'true' : undefined} onClick={() => go(i)} className="group/item row-hover flex w-full items-start gap-3 rounded-card p-1 text-left">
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
