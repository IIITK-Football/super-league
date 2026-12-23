// A formation as rows on a pitch. `lines` are the outfield lines from defence to attack and the goalkeeper is slot 1,
// so 1-4-3-3 is slot 1 in goal, slots 2-5 in defence, 6-8 in midfield and 9-11 up front. Rows run attack first, so the
// goalkeeper sits at the bottom of the pitch.
const LINE_NAMES = {
  1: ['Forwards'],
  2: ['Defence', 'Attack'],
  3: ['Defence', 'Midfield', 'Attack'],
  4: ['Defence', 'Midfield', 'Midfield', 'Attack'],
};

export function pitchRows(formation) {
  const lines = formation?.lines ?? [];
  const names = LINE_NAMES[lines.length] ?? lines.map((_, i) => `Line ${i + 1}`);
  const rows = [];
  let next = 2;
  lines.forEach((count, i) => {
    rows.push({ name: names[i], slots: Array.from({ length: count }, (_, k) => next + k) });
    next += count;
  });
  rows.reverse();
  rows.push({ name: 'Goalkeeper', slots: [1] });
  return rows;
}

export const slotName = (formation, slot) => {
  if (slot === 1) return 'Goalkeeper';
  const row = pitchRows(formation).find((r) => r.slots.includes(slot));
  return `${row?.name ?? 'Player'} ${row ? row.slots.indexOf(slot) + 1 : ''}`.trim();
};

// What the captain sees about the window, from the server's clock (never the phone's).
export function windowState(view, { override = false } = {}) {
  const now = new Date(view.server_now).getTime();
  const kickoff = view.kickoff ? new Date(view.kickoff).getTime() : null;
  const opens = view.opens_at ? new Date(view.opens_at).getTime() : null;
  if (override) return { key: 'override', canSubmit: true };
  if (view.kickoff_undone_at || view.status !== 'scheduled' || (kickoff !== null && now >= kickoff)) return { key: 'locked', canSubmit: false, canDraft: false };
  if (kickoff === null) return { key: 'no-time', canSubmit: false, canDraft: true };
  if (now < opens) return { key: 'before', canSubmit: false, canDraft: true, opens: new Date(opens) };
  return { key: 'open', canSubmit: true, canDraft: true, kickoff: new Date(kickoff) };
}
