// A player in a picker: number and name, with the card's face (portrait, position, rating) beside it.
export const playerOption = (p) => ({
  value: p.id,
  label: p.jersey_number === null || p.jersey_number === undefined ? p.name : `${p.jersey_number} · ${p.name}`,
  note: [p.position, p.overall_rating].filter((x) => x !== null && x !== undefined && x !== '').join(' · ') || undefined,
  icon: p.image_url ? <img src={p.image_url} alt="" loading="lazy" className="size-7 shrink-0 rounded-full bg-surface-card-2 object-cover object-top" /> : undefined,
});
