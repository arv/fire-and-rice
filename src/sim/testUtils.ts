/** Fixtures for sim tests. */
import type {AiBrain} from './aiSeats.ts';
import {emptyWorld} from './create.ts';
import {
  AI_BEAT_TICKS,
  AI_LOOK_AROUND,
  AI_SEAT_OFFSET,
  AI_SIGHT_SLOT,
} from './defs/ai.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as U from './ids/unitTypeIdEnum.ts';
import {blankMap} from './map.ts';
import {tickWorld, type PlayerCommand} from './tick.ts';
import {spawnUnit, type World} from './world.ts';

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

/** The middle, and the eight ways round. */
const AROUND = [
  [0, 0],
  [0, -1],
  [0.7, -0.7],
  [1, 0],
  [0.7, 0.7],
  [0, 1],
  [-0.7, 0.7],
  [-1, 0],
  [-0.7, -0.7],
] as const;

/**
 * Let a computer seat's brain have had the ground this far round each spot
 * in sight: a lookout of its stands at each point in turn while it looks,
 * on the seat's own beat of looking, and is gone again. The world is as it
 * was, its next id too: only the brain has changed.
 */
export function lookOver(
  world: World,
  brain: AiBrain,
  spots: readonly {x: number; y: number}[],
  radius = AI_LOOK_AROUND,
): void {
  const {tick, nextId} = world;
  const lookout = spawnUnit(world, U.ashigaru, brain.playerId, 0.5, 0.5);
  for (const at of spots) {
    for (const [dx, dy] of AROUND) {
      lookout.x = at.x + dx! * radius;
      lookout.y = at.y + dy! * radius;
      // On to the seat's next look, a beat or so on.
      world.tick += AI_BEAT_TICKS;
      while (
        (world.tick + brain.playerId * AI_SEAT_OFFSET) % AI_BEAT_TICKS !==
        AI_SIGHT_SLOT
      ) {
        world.tick++;
      }
      brain.decide(world);
    }
  }
  world.units.delete(lookout.id);
  world.tick = tick;
  world.nextId = nextId;
}
