// Open on the live day, else the next day with fixtures to play, else the last day.
export function openingDay(days) {
  const live = days.findIndex((day) => day.live);
  if (live >= 0) return live;
  const next = days.findIndex((day) => day.upcoming);
  return next >= 0 ? next : Math.max(0, days.length - 1);
}

export const dayLabel = (value) => new Date(value).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
// "Today", "Tomorrow" or "Yesterday" when true (the most useful anchor on a phone), else the date.
export function relativeDay(value, now = new Date()) {
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const away = Math.round((start(new Date(value)) - start(now)) / 86400000);
  return { 0: 'Today', 1: 'Tomorrow', [-1]: 'Yesterday' }[away] ?? dayLabel(value);
}
export const timeLabel = (value) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// Matches in date order, grouped into days for the stepper.
export function matchDays(matches) {
  const days = [];
  for (const match of [...matches].sort((a, b) => new Date(a.date) - new Date(b.date))) {
    const label = dayLabel(match.date);
    let day = days.at(-1);
    if (day?.label !== label) days.push(day = { label, matches: [] });
    day.matches.push(match);
  }
  return days.map((day) => {
    const live = day.matches.some((m) => m.status === 'live');
    const upcoming = day.matches.some((m) => m.status === 'scheduled' || m.status === 'upcoming');
    return { ...day, label: relativeDay(day.matches[0].date), live, upcoming, note: live ? 'Live' : upcoming ? 'Fixtures' : 'Results' };
  });
}
