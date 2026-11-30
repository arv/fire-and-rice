/** Fixtures for sim tests. */
import {emptyWorld} from './create.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import {blankMap} from './map.ts';
import {tickWorld, type PlayerCommand} from './tick.ts';
import type {World} from './world.ts';

/** A flat world with seats and nothing on it. */
export function bareWorld(seats = 1, play = 64, seed = 1): World {
  return emptyWorld(
    {
      seed,
      players: Array.from({length: seats}, () => ({kind: PlayerKind.human})),
    },
    blankMap(play),
    [],
  );
}

export function run(
  world: World,
  ticks: number,
  commands: PlayerCommand[] = [],
): void {
  for (let t = 0; t < ticks; t++) tickWorld(world, t === 0 ? commands : []);
}
