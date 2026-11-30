import {describe, expect, it} from 'vitest';
import {DEFAULT_MAP_SIZE} from '../../src/shared/grid.ts';
import {MAP_SIZE_BY_SEATS} from '../../src/sim/defs/mapGen.ts';
import * as DifficultyId from '../../src/sim/ids/difficultyEnum.ts';
import {addSeat, createRoom, matchSummary, startMatch} from './rooms.ts';

const config = (ai: number, difficulty: string) => ({
  ai,
  seed: 11,
  size: DEFAULT_MAP_SIZE,
  difficulty,
});

describe('a started room', () => {
  it('builds its world from the lobby settings, cheats off', () => {
    const room = createRoom('closed', config(2, 'hard'));
    addSeat(room, 'human', null);
    startMatch(room);
    const world = room.world!;
    expect(world.map.play).toBe(DEFAULT_MAP_SIZE);
    expect(world.admin.enabled).toBe(false);
    expect(world.players.map(p => p.difficulty)).toEqual([
      0,
      DifficultyId.hard,
      DifficultyId.hard,
    ]);
    expect(matchSummary(room)).toEqual({difficulty: 'hard', ai: 2});
  });

  it('sizes the map by the seats unless the host names a size', () => {
    const room = createRoom('closed', {ai: 3, seed: 11, difficulty: 'normal'});
    addSeat(room, 'human', null);
    startMatch(room);
    expect(room.world!.map.play).toBe(MAP_SIZE_BY_SEATS[4]);
  });

  it('reports the tier the sim plays, not the word asked for', () => {
    const room = createRoom('closed', config(1, 'nightmare'));
    addSeat(room, 'human', null);
    startMatch(room);
    expect(matchSummary(room).difficulty).toBe('normal');
  });

  it('has nothing to report before the match is built', () => {
    const room = createRoom('closed', config(1, 'hard'));
    expect(matchSummary(room)).toEqual({difficulty: 'normal', ai: 0});
  });
});
