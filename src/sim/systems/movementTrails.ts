/** Trails: the grass wearing away where people walk (defs/trails.ts). */
import {
  TRAIL_FADE,
  TRAIL_PASS_TICKS,
  WEAR_AT,
  WEAR_KEEPS,
} from '../defs/trails.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as PathLevel from '../ids/pathLevelEnum.ts';
import {tileChanged, type World} from '../world.ts';

/** Somebody has just walked onto this tile. */
export function wearTile(world: World, idx: number): void {
  world.map.wear[idx] = world.map.wear[idx]! + 1;
}

/** Wear too slight to matter is dropped, so quiet ground reads as zero. */
const NOT_WORN = 0.05;

export function tickTrails(world: World): void {
  if (world.tick === 0 || world.tick % TRAIL_PASS_TICKS !== 0) return;
  const {map} = world;
  for (let i = 0; i < map.wear.length; i++) {
    if (map.wear[i] === 0 && map.pathLevel[i] === PathLevel.none) continue;
    const wear = map.wear[i]! * TRAIL_FADE;
    map.wear[i] = wear < NOT_WORN ? 0 : wear;
    const level = map.pathLevel[i]!;
    let next = level;
    if (map.buildingAt[i] !== -1) {
      next = PathLevel.none;
    } else {
      while (next > PathLevel.none && wear < WEAR_KEEPS[next]!) next--;
      // Ground that something stands on wears no further.
      if (!map.blocked[i] && map.node[i] === Node.none) {
        while (next < PathLevel.beaten && wear >= WEAR_AT[next + 1]!) next++;
      }
    }
    if (next !== level) {
      map.pathLevel[i] = next;
      tileChanged(world, i);
    }
  }
}
