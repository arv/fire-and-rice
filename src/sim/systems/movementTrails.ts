/** Trails: the grass wearing away where people walk (defs/trails.ts). */
import {
  TRAIL_AT,
  TRAIL_FADE,
  TRAIL_GONE_BELOW,
  TRAIL_PASS_TICKS,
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
    if (map.wear[i] === 0 && map.pathLevel[i] !== PathLevel.trail) continue;
    const wear = map.wear[i]! * TRAIL_FADE;
    map.wear[i] = wear < NOT_WORN ? 0 : wear;
    const level = map.pathLevel[i]!;
    if (level === PathLevel.none) {
      const open =
        !map.blocked[i] &&
        map.buildingAt[i] === -1 &&
        map.node[i] === Node.none;
      if (open && wear >= TRAIL_AT) {
        map.pathLevel[i] = PathLevel.trail;
        tileChanged(world, i);
      }
    } else if (
      level === PathLevel.trail &&
      (wear < TRAIL_GONE_BELOW || map.buildingAt[i] !== -1)
    ) {
      map.pathLevel[i] = PathLevel.none;
      tileChanged(world, i);
    }
  }
}
