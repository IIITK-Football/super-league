/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One page in short parts instead of tabs. On wide screens the parts are listed in a rail beside the page; below that,
// a sticky menu under the bar names the part in view and turns to another. Either way the page scrolls there in place
// and the address keeps the part (#review), so a reload or a shared link opens on it.
// sections: [{ id, label, badge }]; children: one <RailSection> per part, in the same order.
import { createContext, useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';
import { Menu } from './Menu';
import { useLessMotion } from './motion/presets';

// The level of the headings inside a part: a part is a level-2 heading, so what it holds starts at 3.
export const HeadingDepth = createContext(2);

export function RailSection({ id, label, children, className }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn('grid scroll-mt-[calc(var(--chrome-y,56px)+72px)] grid-cols-1 gap-5 xl:scroll-mt-[80px]', className)}>
      <h2 id={`${id}-title`} className="display m-0 text-card-title">{label}</h2>
      <HeadingDepth.Provider value={3}>{children}</HeadingDepth.Provider>
    </section>
  );
}

export function JumpRail({ sections, label = 'On this page', children }) {
  const less = useLessMotion();
  const [active, setActive] = useState(sections[0]?.id);
  const jumping = useRef(0);

  // Open on the part the address names.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!sections.some((s) => s.id === id)) return;
    setActive(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: 'start' }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the part in view: the last one whose top has passed the upper third of the screen.
  useEffect(() => {
    const onScroll = () => {
      if (Date.now() < jumping.current) return;
      const line = window.innerHeight / 3;
      let seen = sections[0]?.id;
      for (const s of sections) {
        const top = document.getElementById(s.id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) seen = s.id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) seen = sections.at(-1)?.id;
      setActive((was) => {
        if (was !== seen) window.history.replaceState(window.history.state, '', `#${seen}`);
        return seen;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [sections]);

  const jump = (id) => {
    setActive(id);
    jumping.current = Date.now() + 800; // the smooth scroll passes other parts on its way: do not follow them
    window.history.replaceState(window.history.state, '', `#${id}`);
    document.getElementById(id)?.scrollIntoView?.({ behavior: less ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_150px] xl:gap-10">
      {/* It reaches to the screen edges on phones and tablets; beside the laptop rail it stays inside its own column. */}
      {/* It follows the bar: when the bar slides away it moves up to the top, and back down with it. */}
      <div className="sticky top-(--chrome-y,56px) z-(--z-content) transition-[top] duration-240 ease-(--ease-out) motion-reduce:transition-none -mx-gutter border-b border-rule bg-surface-page px-gutter py-2 sm:-mx-gutter-md sm:px-gutter-md laptop:mx-0 laptop:px-0 xl:hidden">
        <Menu label="Part of the page" value={active} onChange={jump} className="max-w-full"
          options={sections.map((s) => ({ value: s.id, label: s.label, note: s.badge ? String(s.badge) : null }))} />
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-12">{children}</div>
      <nav aria-label={label} className="sticky top-[80px] hidden content-start self-start border-l border-rule xl:grid">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} aria-current={active === s.id ? 'location' : undefined}
            onClick={(event) => { event.preventDefault(); jump(s.id); }}
            className={cn('-ml-px flex min-h-target items-center justify-between gap-2 border-l-2 pl-4 text-cell font-semibold no-underline transition-colors duration-(--duration-fast)',
              active === s.id ? 'border-accent text-fg' : 'border-transparent text-fg-secondary hover:text-fg')}>
            <span className="min-w-0 truncate">{s.label}</span>
            {s.badge ? <span className="grid min-w-5 place-items-center rounded-pill bg-accent px-1.5 text-note font-bold tabular-nums text-fg-on-accent">{s.badge}</span> : null}
          </a>
        ))}
      </nav>
    </div>
  );
}
