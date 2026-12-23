import {describe, expect, it} from 'vitest';
import * as DifficultyId from '../sim/ids/difficultyEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import {configFromUrl, soloUrl} from './gameConfig';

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

describe('soloUrl', () => {
  it('is read back as the match the menu chose', () => {
    const url = soloUrl({
      seed: 42,
      ai: 2,
      difficulty: DifficultyId.hard,
      deadlineMinutes: 45,
      home: 'marsh',
      omens: ['storms'],
    });
    expect(configFromUrl(url)).toMatchObject({
      deadlineMinutes: 45,
      seed: 42,
      players: [
        {kind: PlayerKind.human},
        {kind: PlayerKind.ai},
        {kind: PlayerKind.ai},
      ],
      difficulty: DifficultyId.hard,
      home: 'marsh',
      omens: ['storms'],
    });
  });

  it('asks for a random draw of either', () => {
    const config = configFromUrl(
      soloUrl({seed: 1, ai: 1, home: 'random', omens: 'random'}),
    );
    expect(config).toMatchObject({home: 'random', omens: 'random'});
  });

  it('says nothing of the valley under no omen, or of strength and time with no rival', () => {
    expect(
      soloUrl({
        seed: 5,
        ai: 0,
        difficulty: DifficultyId.hard,
        deadlineMinutes: 45,
        home: 'valley',
        omens: [],
      }),
    ).toBe('?seed=5&ai=0');
  });
});
