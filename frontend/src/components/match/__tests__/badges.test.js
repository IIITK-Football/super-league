// Group: frontend-components. What each player did in a match, as the badges on their chip, and a side's XI rating.
import { describe, expect, it } from 'vitest';
import { badgesByPlayer, xiRating } from '../badges';

describe('badges on the pitch', () => {
  it('pins goals, cards, misses and both ends of a substitution on the right players', () => {
    const map = badgesByPlayer([
      { kind: 'goal', player_id: 'a', minute: 12 },
      { kind: 'goal', player_id: 'a', minute: 45, added_minute: 2 },
      { kind: 'own_goal', player_id: 'b', minute: 30 },
      { kind: 'yellow', player_id: 'b', minute: 33 },
      { kind: 'penalty_miss', player_id: 'c', minute: 50 },
      { kind: 'sub', player_id: 'c', assist_player_id: 'd', minute: 60 },
      { kind: 'half_time', minute: 45 },
      { kind: 'shootout_kick', player_id: 'a', kick_scored: true },
    ]);
    expect(map.get('a')).toEqual([{ kind: 'goal', minute: '12′' }, { kind: 'goal', minute: '45+2′' }]);
    expect(map.get('b')).toEqual([{ kind: 'own_goal', minute: '30′' }, { kind: 'yellow', minute: '33′' }]);
    expect(map.get('c')).toEqual([{ kind: 'miss', minute: '50′' }, { kind: 'off', minute: '60′' }]);
    expect(map.get('d')).toEqual([{ kind: 'on', minute: '60′' }]);
  });

  it('rates a side by its rated players only', () => {
    expect(xiRating([{ overall_rating: 80 }, { overall_rating: 71 }, { overall_rating: null }])).toBe(76);
    expect(xiRating([{ overall_rating: null }])).toBeNull();
  });
});
