import { reducedMotion } from '../../components/ui/motion';

// An answer leaving the question for its place on the card (or in the private stack under it): a copy of the chosen
// value lifts from where it was picked and lands on its slot, shrinking as it goes. Purely visual: the slot already
// holds the value, and nothing is drawn with less motion or when either end is missing.
export function flyTo(from, slot, text) {
  if (reducedMotion() || typeof document === 'undefined') return;
  const target = document.querySelector(`[data-slot="${slot}"]`);
  if (!from || !target || !document.body.animate) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const ghost = document.createElement('span');
  ghost.textContent = text;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.className = 'display pointer-events-none fixed z-(--z-chrome) grid place-items-center rounded-pill bg-accent px-4 text-pill text-fg-on-accent shadow-[0_12px_30px_-8px_rgb(0_0_0/0.7)]';
  Object.assign(ghost.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.appendChild(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const lift = Math.min(120, Math.abs(dx) * 0.25 + 40);
  ghost.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - lift}px) scale(0.8)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.25)`, opacity: 0 },
  ], { duration: 620, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' }).finished.finally(() => ghost.remove());
}
