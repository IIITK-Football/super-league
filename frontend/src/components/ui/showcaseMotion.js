// The maths of the home showcase, kept apart from the DOM so it can be tested.

// Exact scale at which a W by H rectangle rotated by theta covers a w by h box centred on it.
export function coverScale(w, h, W, H, theta) {
  const c = Math.abs(Math.cos(theta));
  const s = Math.abs(Math.sin(theta));
  return Math.max((w * c + h * s) / W, (w * s + h * c) / H);
}

const STIFFNESS = 110;
const DAMPING = 2 * Math.sqrt(STIFFNESS); // critically damped: no overshoot

// One step of the turn towards its target. dt is in seconds, capped so a slow frame cannot throw it.
export function springStep({ x, v }, target, dt) {
  const step = Math.min(1 / 30, Math.max(0, dt));
  const velocity = v + (STIFFNESS * (target - x) - DAMPING * v) * step;
  return { x: x + velocity * step, v: velocity };
}

export const settled = ({ x, v }, target) => Math.abs(target - x) < 1e-3 && Math.abs(v) < 1e-2;

// One way: dock only once the scroll has covered the runway, is at rest, no finger is down and the turn is done.
export const canLock = ({ scrollY, travel, touching, turning }) => !touching && !turning && scrollY >= travel - 1;

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
export const easeOut = (t) => 1 - (1 - t) ** 3;
