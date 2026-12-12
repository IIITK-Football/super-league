const BADGE_TEXT = { goal: 'scored', assist: 'assist', own_goal: 'own goal', yellow: 'yellow card', red: 'red card', off: 'came off', on: 'came on', miss: 'missed a penalty' };
// What the badges say to a screen reader: "scored 12′ and 40′, yellow card 33′".
export const badgesSpoken = (badges) => {
  const groups = new Map();
  for (const b of badges ?? []) groups.set(b.kind, [...(groups.get(b.kind) ?? []), b.minute]);
  return [...groups].map(([kind, minutes]) => `${BADGE_TEXT[kind] ?? kind} ${minutes.filter(Boolean).join(' and ')}`.trim()).join(', ');
};

