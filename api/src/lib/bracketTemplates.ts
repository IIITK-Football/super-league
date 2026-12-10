// Knockout brackets built from a list of entrants, in three styles. Every style produces ordinary bracket slots (the same shape
// save_bracket_slots stores), so the dictator can edit any slot afterwards; nothing here is kept apart from them.
//
// * fixed:  the dictator writes the first round's pairings; later rounds follow (winner of slot 1 v winner of slot 2, ...).
// * seeded: entrants are listed best first; 1 meets the last, 2 the second to last, and the best seeds can only meet late.
// * draw:   the entrants are shuffled and paired in order. Two entrants from one pool are not drawn against each other.
// The field must be a power of two (2, 4, 8, 16, 32 or 64); there are no byes.
import type { Source } from './competition';

export type BracketStyle = 'fixed' | 'seeded' | 'draw';
export type SlotInput = {
  code: string; round_label: string; round_order: number; position: number;
  home_source: Source; away_source: Source; manual?: boolean;
};
export type BracketOptions = {
  style: BracketStyle;
  entrants?: Source[];
  pairs?: [Source, Source][];
  thirdPlace?: boolean;
  random?: () => number;
};

const PREFIX: Record<number, string> = { 2: 'F', 4: 'SF', 8: 'QF', 16: 'R16N', 32: 'R32N', 64: 'R64N' };
const isPowerOfTwo = (n: number) => n >= 2 && n <= 64 && (n & (n - 1)) === 0;
const roundLabel = (size: number) => (size === 2 ? 'Final' : size === 4 ? 'Semi-finals' : size === 8 ? 'Quarter-finals' : `Round of ${size}`);

// The first-round order of a seeded bracket: [1, 8, 4, 5, 2, 7, 3, 6] for eight.
export function seedOrder(n: number): number[] {
  let order = [1, 2];
  while (order.length < n) order = order.flatMap((seed) => [seed, order.length * 2 + 1 - seed]);
  return order.slice(0, n);
}

const poolOf = (source: Source) => (source && source.kind === 'group' ? `${source.stage}:${source.group}` : null);

function drawPairs(entrants: Source[], random: () => number): [Source, Source][] {
  const shuffle = () => {
    const list = [...entrants];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  let list = shuffle();
  for (let attempt = 0; attempt < 500; attempt++) {
    const clash = list.some((source, i) => i % 2 === 0 && poolOf(source) !== null && poolOf(source) === poolOf(list[i + 1]));
    if (!clash) break;
    list = shuffle();
  }
  const pairs: [Source, Source][] = [];
  for (let i = 0; i < list.length; i += 2) pairs.push([list[i], list[i + 1]]);
  return pairs;
}

export function buildBracket(options: BracketOptions): SlotInput[] {
  let pairs: [Source, Source][];
  if (options.style === 'fixed') {
    pairs = options.pairs ?? [];
  } else {
    const entrants = options.entrants ?? [];
    if (!isPowerOfTwo(entrants.length)) throw new Error('A bracket needs 2, 4, 8, 16, 32 or 64 entrants.');
    if (options.style === 'seeded') {
      const order = seedOrder(entrants.length);
      pairs = [];
      for (let i = 0; i < order.length; i += 2) pairs.push([entrants[order[i] - 1], entrants[order[i + 1] - 1]]);
    } else {
      pairs = drawPairs(entrants, options.random ?? Math.random);
    }
  }
  const field = pairs.length * 2;
  if (!isPowerOfTwo(field)) throw new Error('A bracket needs 2, 4, 8, 16, 32 or 64 entrants.');

  const slots: SlotInput[] = [];
  const codeOf = (size: number, index: number) => (size === 2 ? 'F' : `${PREFIX[size]}${index}`);
  let size = field;
  let round = 1;
  let previous: string[] = [];
  while (size >= 2) {
    const count = size / 2;
    const current: string[] = [];
    for (let i = 1; i <= count; i++) {
      const code = codeOf(size, i);
      current.push(code);
      const [home, away]: [Source, Source] = round === 1
        ? pairs[i - 1]
        : [{ kind: 'winner', slot: previous[2 * i - 2] }, { kind: 'winner', slot: previous[2 * i - 1] }];
      slots.push({ code, round_label: roundLabel(size), round_order: round, position: i, home_source: home, away_source: away });
    }
    previous = current;
    size /= 2;
    round += 1;
  }
  if (options.thirdPlace) {
    const semis = slots.filter((s) => s.round_label === 'Semi-finals');
    if (semis.length !== 2) throw new Error('A third-place match needs at least four entrants.');
    slots.push({
      code: 'TP', round_label: 'Third place', round_order: round - 1, position: 2,
      home_source: { kind: 'loser', slot: semis[0].code }, away_source: { kind: 'loser', slot: semis[1].code },
    });
  }
  return slots;
}

// The sides a pools stage sends on, best seeds first: each pool's winners (in pool order), then its next places, then the best
// Nth-placed teams. This is the default entrant list for a seeded or drawn bracket.
export function poolQualifiers(stage: {
  id: string; groups?: { code: string; sort_order: number }[]; rules?: { advance_per_group?: number } | null; best_placed?: { rank: number; count: number } | null;
}): Source[] {
  const groups = [...(stage.groups ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  const per = Math.max(1, Number(stage.rules?.advance_per_group ?? 1));
  const out: Source[] = [];
  for (let rank = 1; rank <= per; rank++) for (const group of groups) out.push({ kind: 'group', stage: stage.id, group: group.code, rank });
  if (stage.best_placed) for (let place = 1; place <= stage.best_placed.count; place++) out.push({ kind: 'best', stage: stage.id, rank: stage.best_placed.rank, place });
  return out;
}
