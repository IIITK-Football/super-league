import { dayLabel, timeLabel } from './matchDays';

export const minuteLabel = (minute) => (minute === null || minute === undefined || minute === '' ? '' : `${String(minute).replace(/['′]/g, '')}′`);

// What a match shows and what a screen reader hears.
export function matchSummary(match) {
  const live = match.status === 'live';
  const scheduled = match.status === 'scheduled' || match.status === 'upcoming';
  const minute = live ? minuteLabel(match.minute) : '';
  const time = live ? `Live${minute && ` ${minute}`}` : scheduled ? timeLabel(match.date) : dayLabel(match.date);
  const score = scheduled ? 'v' : `${match.homeScore}–${match.awayScore}`;
  const when = live ? `live${minute && `, ${minute}`}` : scheduled ? `${dayLabel(match.date)} ${timeLabel(match.date)}` : `full time, ${dayLabel(match.date)}`;
  return { live, scheduled, time, label: `${match.home.name} ${score} ${match.away.name}, ${when}` };
}
