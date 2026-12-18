import {describe, expect, it} from 'vitest';
import * as DifficultyId from '../sim/ids/difficultyEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import {configFromUrl} from './gameConfig';

describe('configFromUrl', () => {
  it('defaults to a solo sandbox on the default seed', () => {
    const c = configFromUrl('');
    expect(c.seed).toBe(17);
    expect(c.players).toEqual([{kind: PlayerKind.human}]);
    expect(c.myPlayerId).toBe(0);
    expect(c.adminEnabled).toBe(true);
    expect(c.mapSize).toBeUndefined();
  });

  it('seats computer opponents after you', () => {
    expect(configFromUrl('?ai=2').players.map(p => p.kind)).toEqual([
      PlayerKind.human,
      PlayerKind.ai,
      PlayerKind.ai,
    ]);
    expect(configFromUrl('?ai=9').players).toHaveLength(4);
    expect(configFromUrl('?players=3').players).toHaveLength(3);
  });

  it('screens a hand-edited URL', () => {
    expect(configFromUrl('?seed=abc').seed).toBe(17);
    expect(configFromUrl('?seed=5&size=64').mapSize).toBe(64);
    expect(configFromUrl('?size=big').mapSize).toBeUndefined();
    expect(configFromUrl('?ai=many').players).toHaveLength(1);
  });

  it('takes only a real difficulty', () => {
    expect(configFromUrl('?ai=1&difficulty=hard').difficulty).toBe(
      DifficultyId.hard,
    );
    expect(
      configFromUrl('?ai=1&difficulty=nonesuch').difficulty,
    ).toBeUndefined();
  });

  it('takes only an offered time limit', () => {
    expect(configFromUrl('?ai=1&deadline=45').deadlineMinutes).toBe(45);
    for (const raw of ['', '7', '-30', 'soon', '45.5']) {
      expect(
        configFromUrl(`?ai=1&deadline=${raw}`).deadlineMinutes,
      ).toBeUndefined();
    }
    expect(configFromUrl('?mission=valley&deadline=45').deadlineMinutes).toBe(
      undefined,
    );
  });

  it('ignores a mission nobody has heard of', () => {
    for (const name of ['nonesuch', 'constructor', '']) {
      expect(configFromUrl(`?mission=${name}`).mission).toBeUndefined();
    }
  });
});
