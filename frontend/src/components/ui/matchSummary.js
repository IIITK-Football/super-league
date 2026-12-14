import { clockAt } from '../../lib/matchClock';
import { dayLabel, timeLabel } from './matchDays';

export const minuteLabel = (minute) => (minute === null || minute === undefined || minute === '' ? '' : `${String(minute).replace(/['′]/g, '')}′`);

// What a match shows and what a screen reader hears.
export function matchSummary(match) {
  const awaiting = match.status === 'awaiting_result' || (match.status === 'live' && match.clock && clockAt(match.clock).expired);
  const live = match.status === 'live' && !awaiting;
  const scheduled = match.status === 'scheduled' || match.status === 'upcoming';
  // A match with the clock (SL-122) names its minute from it; a break names the break.
  const clock = live && match.clock ? clockAt(match.clock) : null;
  const minute = !live ? '' : clock ? (clock.playing ? `${clock.minute}${clock.added ? `+${clock.added}` : ''}′` : clock.short) : minuteLabel(match.minute);
  const time = live ? `Live${minute && ` ${minute}`}` : scheduled ? timeLabel(match.date) : awaiting ? 'Awaiting result' : dayLabel(match.date);
  const score = scheduled ? 'v' : `${match.homeScore}–${match.awayScore}`;
  const when = live ? `live${minute && `, ${minute}`}` : scheduled ? `${dayLabel(match.date)} ${timeLabel(match.date)}` : awaiting ? 'awaiting result' : `full time, ${dayLabel(match.date)}`;
  const penalties = match.homePenalties != null && match.awayPenalties != null;
  const margin = match.homeScore - match.awayScore || (penalties ? match.homePenalties - match.awayPenalties : 0);
  const winner = !live && !scheduled && !awaiting && margin ? (margin > 0 ? 'home' : 'away') : null;
  return { live, awaiting, scheduled, minute, clock, time, winner, label: `${match.home.name} ${score} ${match.away.name}, ${when}${winner ? `, ${match[winner].name} won` : ''}` };
}
