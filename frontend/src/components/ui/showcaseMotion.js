// The maths of the home showcase, kept apart from the DOM so it can be tested.

// Exact scale at which a W by H picture covers a w by h box centred on it.
export function coverScale(w, h, W, H) {
  return Math.max(w / W, h / H);
}

// One way: dock only once the scroll has covered the runway, is at rest and no finger is down.
export const canLock = ({ scrollY, travel, touching }) => !touching && scrollY >= travel - 1;

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const easeOut = (t) => 1 - (1 - t) ** 3;
