import {describe, expect, it} from 'vitest';
import {DEFAULT_MAP_SIZE} from '../../src/shared/grid.ts';
import {MAP_SIZE_BY_SEATS} from '../../src/sim/defs/mapGen.ts';
import {minutes} from '../../src/sim/defs/time.ts';
import {homeLayoutId, omenId} from '../../src/sim/defs/variety.ts';
import * as DifficultyId from '../../src/sim/ids/difficultyEnum.ts';
import {varietyOf} from '../../src/sim/systems/variety.ts';
import {matchSummary, RoomTable} from './rooms.ts';

const table = new RoomTable();
const config = (ai: number, difficulty: string) => ({
  ai,
  seed: 11,
  size: DEFAULT_MAP_SIZE,
  difficulty,
});

describe('a started room', () => {
  it('builds its world from the lobby settings, cheats off', () => {
    const room = table.createRoom('closed', config(2, 'hard'));
    table.addSeat(room, 'human', null);
    table.startMatch(room);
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
    const room = table.createRoom('closed', {
      ai: 3,
      seed: 11,
      difficulty: 'normal',
    });
    table.addSeat(room, 'human', null);
    table.startMatch(room);
    expect(room.world!.map.play).toBe(MAP_SIZE_BY_SEATS[4]);
  });

  it('gives the world the time limit the host chose', () => {
    const room = table.createRoom('closed', {
      ...config(1, 'normal'),
      deadline: 45,
    });
    table.addSeat(room, 'human', null);
    table.startMatch(room);
    expect(room.world!.outcome.deadline).toBe(minutes(45));
    const none = table.createRoom('closed', config(1, 'normal'));
    table.addSeat(none, 'human', null);
    table.startMatch(none);
    expect(none.world!.outcome.deadline).toBe(-1);
  });

  it('gives the world the home ground and omens the host chose', () => {
    const room = table.createRoom('closed', {
      ...config(1, 'normal'),
      home: 'marsh',
      omens: ['storms'],
    });
    table.addSeat(room, 'human', null);
    table.startMatch(room);
    expect(varietyOf(room.world!)).toEqual({
      home: homeLayoutId('marsh'),
      omens: [omenId('storms')],
    });
    const none = table.createRoom('closed', config(1, 'normal'));
    table.addSeat(none, 'human', null);
    table.startMatch(none);
    expect(varietyOf(none.world!)).toEqual({home: 0, omens: []});
  });

  it('reports the tier the sim plays, not the word asked for', () => {
    const room = table.createRoom('closed', config(1, 'nightmare'));
    table.addSeat(room, 'human', null);
    table.startMatch(room);
    expect(matchSummary(room).difficulty).toBe('normal');
  });

  it('has nothing to report before the match is built', () => {
    const room = table.createRoom('closed', config(1, 'hard'));
    expect(matchSummary(room)).toEqual({difficulty: 'normal', ai: 0});
  });
});
