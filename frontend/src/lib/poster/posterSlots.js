// The data of one fixture poster: which players are pictured and every line of text. A plain function, so the picture
// can be rebuilt from what it returns and the pick is tested on its own.
//
// The pick is uniform among the roster players with a portrait (crypto.getRandomValues with rejection sampling, so no
// player is favoured by the modulo). "New players" (mode 'new') leaves out the current pair where the roster has
// anyone else; "Refresh" (mode 'keep') keeps the current pair while they are still on the roster with a portrait.
// When either side has nobody with a portrait the poster uses the logos-only layout.

const TIME_ZONE = 'Asia/Kolkata';

/** A uniformly random whole number in [0, n). */
export function randomIndex(n, random = defaultRandom) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('randomIndex needs a positive count');
  if (n === 1) return 0;
  const limit = Math.floor(0x100000000 / n) * n; // reject the top sliver so every index is equally likely
  for (;;) {
    const value = random();
    if (value < limit) return value % n;
  }
}

function defaultRandom() {
  const word = new Uint32Array(1);
  globalThis.crypto.getRandomValues(word);
  return word[0];
}

const withPortrait = (roster) => (roster ?? []).filter((p) => p && p.id && typeof p.image === 'string' && p.image.trim());

/** One side's player: keep the current one, or pick among the others where possible. */
export function pickPlayer(roster, { current = null, mode = 'new', random } = {}) {
  const pool = withPortrait(roster);
  if (!pool.length) return null;
  if (mode === 'keep' && current) {
    const kept = pool.find((p) => p.id === current);
    if (kept) return kept;
  }
  const others = current ? pool.filter((p) => p.id !== current) : pool;
  const from = others.length ? others : pool;
  return from[randomIndex(from.length, random)];
}

/** "SAT 20 DEC", "4:30 PM" and "IST", in India Standard Time whatever the drawing device's zone. */
export function istParts(iso) {
  if (!iso) return { date: 'DATE TO COME', time: 'TBC', zone: '' };
  const at = new Date(iso);
  const part = (options) => new Intl.DateTimeFormat('en-IN', { timeZone: TIME_ZONE, ...options }).format(at);
  const weekday = part({ weekday: 'short' });
  const day = part({ day: 'numeric' });
  const month = part({ month: 'short' });
  const time = part({ hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?(am|pm)$/i, (m) => ` ${m.trim().toUpperCase()}`);
  return { date: `${weekday} ${day} ${month}`.toUpperCase(), time, zone: 'IST' };
}

const teamOf = (team) => ({ id: team?.id ?? null, name: team?.name ?? 'To be decided', shortName: team?.short_name ?? team?.shortName ?? null, logo: team?.logo_url ?? team?.logo ?? null, color: team?.team_color ?? team?.color ?? null });

/**
 * match:   { id, date, venue, home, away, stage?: { name }, division?: { name }, season?: { name },
 *            poster_home_player?, poster_away_player? }
 * rosters: { home: [{ id, image }], away: [{ id, image }] } (players of each team's roster in the match's season)
 * options: { mode: 'new' | 'keep', variant: 'fixture', random }
 */
export function posterSlots(match, rosters = {}, { mode = 'new', variant = 'fixture', random, selection } = {}) {
  const home = teamOf(match.home);
  const away = teamOf(match.away);
  const homePlayer = selection?.mode === 'manual' ? withPortrait(rosters.home).find((player) => player.id === selection.home) : pickPlayer(rosters.home, { current: match.poster_home_player ?? null, mode, random });
  const awayPlayer = selection?.mode === 'manual' ? withPortrait(rosters.away).find((player) => player.id === selection.away) : pickPlayer(rosters.away, { current: match.poster_away_player ?? null, mode, random });
  const useCrests = selection?.mode === 'crests' || (!selection && mode === 'keep' && match.poster_layout === 'logos');
  const layout = !useCrests && homePlayer && awayPlayer ? 'players' : 'logos';
  const when = istParts(match.date);
  const footer = [match.division?.name, match.season?.name].filter(Boolean).join(' · ');
  // At full time the same layout carries the score where the kick-off time stood.
  const result = variant === 'result' || match.status === 'completed';
  const time = result ? `${match.home_score ?? 0} – ${match.away_score ?? 0}` : when.time;
  const kickoff = match.date ? new Date(match.date) : null;
  const pens = match.home_penalties != null && match.away_penalties != null ? `${match.home_penalties}–${match.away_penalties} PENS` : '';
  return {
    variant: result ? 'result' : variant,
    layout,
    home: { ...home, player: layout === 'players' ? { id: homePlayer.id, image: homePlayer.image } : null },
    away: { ...away, player: layout === 'players' ? { id: awayPlayer.id, image: awayPlayer.image } : null },
    competition: match.division?.name || '',
    competitionLogo: match.division?.logo_url || '/slklogo3.png',
    stageName: match.stage?.name || '',
    posterDay: result ? 'Full time' : kickoff
      ? new Intl.DateTimeFormat('en-IN', { timeZone: TIME_ZONE, weekday: 'long' }).format(kickoff)
      : when.date,
    posterTime: result ? time : `${time} ${when.zone}`.trim(),
    posterDetail: result ? pens : kickoff
      ? new Intl.DateTimeFormat('en-IN', { timeZone: TIME_ZONE, day: 'numeric', month: 'short' }).format(kickoff)
      : '',
    posterVenue: match.venue || '',
    versus: 'VS',
    title: `${home.name} v ${away.name}`,
    kicker: match.stage?.name || (result ? 'Result' : 'Fixture'),
    date: when.date,
    time,
    zone: when.zone,
    when: [when.date, `${when.time} ${when.zone}`.trim()].join(' · '),
    dateline: result ? ['FULL TIME', pens, when.date].filter(Boolean).join(' · ') : [when.date, when.zone].filter(Boolean).join(' · '),
    venue: match.venue || '',
    footer,
  };
}

/** The pictured players' ids, as the poster record stores them. */
export const pictured = (slots) => ({ home: slots.home.player?.id ?? null, away: slots.away.player?.id ?? null });
