// Plain helpers for the FUT card chip (CardChip.jsx): the tier of a rating, a surname, what the badges say.
export const TIERS = { gold: "url('/gold.png')", silver: "url('/silver.png')", bronze: "url('/bronze.png')" };
export const INK = { gold: 'text-amber-950', silver: 'text-zinc-900', bronze: 'text-orange-950' };
export const tierOf = (rating) => {
  const n = Number(rating);
  if (!Number.isFinite(n) || rating === null || rating === undefined) return null;
  return n >= 85 ? 'gold' : n >= 70 ? 'silver' : 'bronze';
};
export const surname = (name) => {
  const parts = String(name || '').trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(' ') : parts[0] || '';
};
const BADGE_TEXT = { goal: 'scored', own_goal: 'own goal', yellow: 'yellow card', red: 'red card', off: 'came off', on: 'came on', miss: 'missed a penalty' };
// What the badges say to a screen reader: "scored 12′ and 40′, yellow card 33′".
export const badgesSpoken = (badges) => {
  const groups = new Map();
  for (const b of badges ?? []) groups.set(b.kind, [...(groups.get(b.kind) ?? []), b.minute]);
  return [...groups].map(([kind, minutes]) => `${BADGE_TEXT[kind] ?? kind} ${minutes.filter(Boolean).join(' and ')}`.trim()).join(', ');
};

