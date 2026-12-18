import {describe, expect, it} from 'vitest';
import type {OutcomeSnap, PlayerSnap} from '../protocol/messages';
import * as Match from '../sim/ids/matchStateEnum.ts';
import {NO_ID} from '../sim/ids/types';
import {
  clock,
  countdownLine,
  countdownNews,
  deadlineLine,
  endView,
  lapseNews,
  lostByRule,
  stillPlaying,
  timeLimitOf,
} from './endView';

const seat = (id: number, more: Partial<PlayerSnap> = {}): PlayerSnap =>
  ({
    id,
    alive: true,
    lord: NO_ID,
    surrendered: false,
    fallenTick: NO_ID,
    prestige: 10 * id,
    ...more,
  }) as PlayerSnap;

const playing: OutcomeSnap = {
  state: Match.playing,
  winner: NO_ID,
  conquestOnly: false,
  countdownBy: NO_ID,
  countdownEnd: NO_ID,
  deadline: NO_ID,
  byDeadline: false,
};
const won = (winner: number, countdownBy = NO_ID): OutcomeSnap => ({
  ...playing,
  state: Match.over,
  winner,
  countdownBy,
});
const fallen = {alive: false, fallenTick: 20 * 725};

describe('the end screen', () => {
  it('is not there while the watching seat plays on', () => {
    expect(endView(null, [seat(0)], 0, 0)).toBeNull();
    expect(endView(playing, [seat(0), seat(1, fallen)], 0, 0)).toBeNull();
  });

  it('says a mission was won by its objectives, and how one was lost', () => {
    expect(endView(won(0), [seat(0)], 0, 0, true)!.reason).toBe(
      'Every objective is met.',
    );
    const lost = endView(won(NO_ID), [seat(0, fallen)], 0, 0, true)!;
    expect(lost.title).toBe('Defeat');
    expect(lost.reason).toBe('You lost your last headquarters and castle.');
  });

  it('tells the winner by conquest, with everybody’s fate', () => {
    const view = endView(
      won(0),
      [seat(0), seat(1, fallen), seat(2, {lord: 0})],
      0,
      20 * 1900,
    )!;
    expect(view).toMatchObject({
      stage: 'over',
      title: 'Victory',
      reason: 'Every rival is beaten.',
      length: '31:40',
    });
    expect(view.rows.map(r => r.fate)).toEqual([
      'Winner',
      'Eliminated at 12:05',
      'Your vassal',
    ]);
    expect(view.rows.map(r => r.prestige)).toEqual([0, 10, 20]);
  });

  it('tells the loser how the other side won', () => {
    const players = [seat(0), seat(1)];
    expect(endView(won(1, 1), players, 0, 0)).toMatchObject({
      title: 'Defeat',
      reason: 'Player 2 kept the prestige lead to the end of the countdown.',
    });
    expect(endView(won(0, 0), players, 0, 0)!.reason).toBe(
      'You kept the prestige lead to the end of the countdown.',
    );
  });

  it('comes up for a seat that is out while the others fight', () => {
    const players = [seat(0, {...fallen, surrendered: true}), seat(1), seat(2)];
    const view = endView(playing, players, 0, 0)!;
    expect(view).toMatchObject({
      stage: 'fallen',
      title: 'Defeat',
      length: null,
    });
    expect(view.reason).toContain('You surrendered.');
    expect(view.rows[0]!.fate).toBe('Surrendered at 12:05');
    expect(stillPlaying(playing, players, 0)).toBe(false);
    expect(stillPlaying(playing, players, 1)).toBe(true);
    expect(stillPlaying(won(1), players, 1)).toBe(false);
  });

  it('says when nobody won', () => {
    expect(endView(won(NO_ID), [seat(0, fallen)], 0, 0)!.title).toBe(
      'No winner',
    );
  });

  it('names the losing rule it can see holding, else every other', () => {
    const fails = [
      {label: 'Hinoki falls', rule: {kind: 'seatFell', seat: 1}},
      {
        label: 'The band gets 20 rice home',
        rule: {kind: 'seatStores', seat: 3, good: 5, count: 20},
      },
    ] as const;
    expect(lostByRule(fails, [seat(0), seat(1, fallen)])).toBe('Hinoki falls');
    expect(lostByRule(fails, [seat(0), seat(1)])).toBe(
      'The band gets 20 rice home',
    );
    // With nothing else to say, the rule it has.
    expect(lostByRule(fails.slice(0, 1), [seat(0), seat(1)])).toBe(
      'Hinoki falls',
    );
    expect(lostByRule(undefined, [seat(0)])).toBeUndefined();
  });
});

describe('the time limit', () => {
  const limited = {...playing, deadline: 45 * 60 * 20};

  it('counts down to it unless a prestige countdown ends first', () => {
    expect(deadlineLine(playing, 0)).toBeNull();
    expect(deadlineLine(limited, 44 * 60 * 20)).toBe(
      'Most prestige wins in 1:00',
    );
    // A countdown that ends first is the line that matters...
    const counting = {...limited, countdownBy: 1, countdownEnd: 20 * 600};
    expect(deadlineLine(counting, 0)).toBeNull();
    // ...and one that would end after the time limit never will.
    const late = {...limited, countdownBy: 1, countdownEnd: 47 * 60 * 20};
    expect(deadlineLine(late, 44 * 60 * 20)).toBe('Most prestige wins in 1:00');
    expect(deadlineLine({...limited, state: Match.over}, 0)).toBeNull();
  });

  it('reads no time limit from an outcome that has no such field', () => {
    const {deadline: _, byDeadline: __, ...older} = playing;
    expect(deadlineLine(older as OutcomeSnap, 0)).toBeNull();
    expect(timeLimitOf(older as OutcomeSnap)).toBe(NO_ID);
    expect(timeLimitOf(limited)).toBe(45 * 60 * 20);
  });

  it('tells a countdown that time will run out first', () => {
    const limit = 45 * 60 * 20;
    expect(countdownNews(0, 0, 47 * 60 * 20, limit)).toBe(
      'You reached 200 prestige. Time runs out first: keep the most prestige until then to win.',
    );
    expect(countdownNews(1, 0, 47 * 60 * 20, limit)).toBe(
      'Player 2 reached 200 prestige. Time runs out first: the most prestige then wins.',
    );
    expect(countdownNews(0, 0, 44 * 60 * 20, limit)).toBe(countdownNews(0, 0));
  });

  it('says on the end screen that time ran out, and who led', () => {
    const ended = (winner: number): OutcomeSnap => ({
      ...won(winner),
      deadline: 45 * 60 * 20,
      byDeadline: true,
    });
    const players = [seat(0), seat(1)];
    expect(endView(ended(0), players, 0, 0)!).toMatchObject({
      title: 'Victory',
      reason: 'Time ran out with you in the lead.',
    });
    expect(endView(ended(1), players, 0, 0)!).toMatchObject({
      title: 'Defeat',
      reason: 'Time ran out with Player 2 in the lead.',
    });
    expect(endView(ended(NO_ID), players, 0, 0)!).toMatchObject({
      title: 'No winner',
      reason: 'Time ran out with the lead shared, in prestige and in arms.',
    });
  });
});

describe('the countdown', () => {
  const counting = {...playing, countdownBy: 1, countdownEnd: 20 * 600};

  it('tells both sides the win still needs the lead and a castle', () => {
    expect(countdownNews(0, 0)).toBe(
      'You reached 200 prestige. Keep the lead and a castle until the countdown ends to win.',
    );
    expect(countdownNews(1, 0)).toBe(
      'Player 2 reached 200 prestige. They win if they still lead and hold a castle when the countdown ends.',
    );
  });

  it('says who wins and how long is left', () => {
    expect(countdownLine(playing, 0, 0)).toBeNull();
    expect(countdownLine(counting, 0, 20 * 300)).toBe(
      'Player 2 wins by prestige in 5:00',
    );
    expect(countdownLine(counting, 1, 20 * 600 - 1)).toBe(
      'You win by prestige in 0:01',
    );
    expect(countdownLine(won(1, 1), 0, 20 * 600)).toBeNull();
  });

  it('tells when one is broken', () => {
    expect(lapseNews(counting, playing, 0)).toBe(
      'Player 2’s prestige countdown stopped.',
    );
    expect(lapseNews(counting, playing, 1)).toBe(
      'Your prestige countdown stopped.',
    );
    expect(lapseNews(counting, counting, 0)).toBeNull();
    expect(lapseNews(counting, won(1, 1), 0)).toBeNull();
  });

  it('writes match time as a clock does', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(20 * 3729)).toBe('1:02:09');
  });
});
