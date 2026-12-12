// The meaning of each goal, each side's scorers and cards, derived from the events only.
import { describe, expect, it } from 'vitest';
import { cardsFor, goalTags, minuteText, scorersFor } from '../matchStory';

const sides = { home: 'h', away: 'a' };
const goal = (id, team, player, minute, extra = {}) => ({ id, team_id: team, kind: 'goal', player_id: player, playerName: player, minute, ...extra });

describe('goal tags', () => {
  it('names the opener and the equaliser and, once over, the winner', () => {
    const events = [goal('1', 'h', 'Ada', 10), goal('2', 'a', 'Bo', 20), goal('3', 'h', 'Cy', 70)];
    expect([...goalTags(events, sides).values()]).toEqual([['Opener'], ['Equaliser'], []]);
    expect([...goalTags(events, { ...sides, over: true }).values()]).toEqual([['Opener'], ['Equaliser'], ['Winner']]);
  });

  it('gives the winner to the goal after which the winner led for good, not to a later one', () => {
    const events = [goal('1', 'h', 'Ada', 10), goal('2', 'h', 'Ada', 30), goal('3', 'h', 'Ada', 60), goal('4', 'a', 'Bo', 80)];
    const tags = goalTags(events, { ...sides, over: true });
    expect(tags.get('1')).toEqual(['Winner']);
    expect(tags.get('2')).toEqual(['Brace']);
    expect(tags.get('3')).toEqual(['Hat-trick']);
    expect(tags.get('4')).toEqual([]);
  });

  it('counts an own goal for the other side, never towards a brace, and tags no winner in a draw or before full time', () => {
    const events = [goal('1', 'h', 'Ada', 5), { ...goal('2', 'h', 'Ada', 9), kind: 'own_goal' }, goal('3', 'h', 'Ada', 40)];
    const tags = goalTags(events, { ...sides, over: true });
    expect(tags.get('2')).toEqual(['Equaliser']);
    expect(tags.get('3')).toEqual(['Winner', 'Brace']);
    expect([...goalTags(events.slice(0, 2), { ...sides, over: true }).values()].flat()).not.toContain('Winner');
  });

  it('leaves cards untagged', () => {
    expect(goalTags([{ id: 'c', team_id: 'h', kind: 'yellow', isCard: true, minute: 3 }], sides).size).toBe(0);
  });
});

describe('scorers and cards', () => {
  it('lists each side’s scorers with their minutes, own goals under the side they counted for', () => {
    const events = [goal('1', 'h', 'Ada', 12), goal('2', 'h', 'Ada', 58, { added_minute: 2 }), { ...goal('3', 'h', 'Cy', 40), kind: 'own_goal' }];
    expect(scorersFor(events, 'h', sides)).toEqual([{ name: 'Ada', minutes: ['12′', '58+2′'], ownGoal: false }]);
    expect(scorersFor(events, 'a', sides)).toEqual([{ name: 'Cy', minutes: ['40′'], ownGoal: true }]);
  });

  it('counts each side’s yellow and red cards', () => {
    const events = [{ team_id: 'h', kind: 'yellow', isCard: true }, { team_id: 'h', kind: 'red', isCard: true }, { team_id: 'a', kind: 'yellow', isCard: true }];
    expect(cardsFor(events, 'h')).toEqual({ yellow: 1, red: 1 });
    expect(cardsFor(events, 'a')).toEqual({ yellow: 1, red: 0 });
  });

  it('writes added time and an unknown minute as a football page does', () => {
    expect([minuteText({ minute: 45, added_minute: 2 }), minuteText({ minute: 7 }), minuteText({})]).toEqual(['45+2′', '7′', '?′']);
  });
});
