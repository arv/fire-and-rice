import {describe, expect, it} from 'vitest';
import {EVERYONE, type GameEvent} from '../sim/events';
import * as EventKind from '../sim/ids/eventKindEnum.ts';
import {noticeOf} from './matchNews';

const event = (e: object): GameEvent =>
  ({playerId: EVERYONE, ...e}) as unknown as GameEvent;

describe('the passing notices', () => {
  it('tell of a rival going out, and leave your own end to its screen', () => {
    const out = event({kind: EventKind.playerDefeated, loser: 1});
    expect(noticeOf(out, 0, null)).toMatch(/is out of the match\.$/);
    expect(noticeOf(out, 1, null)).toBeNull();
  });

  it('name the season, the tier and the ceremony', () => {
    const season = event({kind: EventKind.seasonChanged, season: 2});
    expect(noticeOf(season, 0, null)).toBe('Autumn: the harvest begins.');
    const tier = event({kind: EventKind.tierUnlocked, tier: 2});
    expect(noticeOf(tier, 0, null)).toMatch(/^Tier II: .+ unlocked$/);
    const tea = event({kind: EventKind.teaCeremony, rank: 3});
    expect(noticeOf(tea, 0, null)).toMatch(/rose to rank 3\.$/);
  });

  it('say nothing of anything else', () => {
    expect(noticeOf(event({kind: EventKind.story, line: 1}), 0, null)).toBe(
      null,
    );
  });
});
