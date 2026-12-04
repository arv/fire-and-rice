/**
 * Water for the dev town's fisheries and harbours, which it builds on dry
 * land: a bay dug along one side of each of the viewer's, with a school of
 * fish off a fishery, so that a jetty or a pier is laid and its worker can be
 * seen at the water. `side` is where the water goes. A bay to the south
 * takes the door's tile, so the door and its worker go round to the north.
 */
import {doorTile, footprintOf, type Facing} from '../../sim/footprint.ts';
import * as BuildingTypeId from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {recomputeBlocked} from '../../sim/map.ts';
import {shapeHeights} from '../../sim/mapGen.ts';
import type {Town} from '../town.ts';

export type Shore = 'south' | 'west' | 'north' | 'east';

const FACINGS: readonly Shore[] = ['south', 'west', 'north', 'east'];
/** How far the bay goes out, and past each end of the side, in tiles. */
const OUT = 7;
const PAST = 4;

export function carveShores(town: Town, side: Shore): void {
  const {map} = town;
  const [ox, oy] = (
    {south: [0, 1], west: [-1, 0], north: [0, -1], east: [1, 0]} as const
  )[side];
  for (const b of town.buildings.values()) {
    const fishery = b.type === BuildingTypeId.fishery;
    if (b.owner !== 0 || (!fishery && b.type !== BuildingTypeId.harbour)) {
      continue;
    }
    const f = footprintOf(b);
    const before = doorTile(f, b.facing);
    if (FACINGS[b.facing] === side) {
      b.facing = ((b.facing + 2) % 4) as Facing;
      const door = doorTile(f, b.facing);
      for (const u of town.units) {
        if (u.role !== 'worker') continue;
        if (Math.hypot(u.x - before.x, u.y - before.y) > 1.5) continue;
        u.x += door.x - before.x;
        u.y += door.y - before.y;
      }
    }
    const mid = f.side / 2;
    for (let out = 0; out < OUT; out++) {
      for (let along = -PAST - mid; along < PAST + mid; along++) {
        // From the middle of the side, out and along it.
        const x = Math.floor(
          f.x + mid + ox * (mid + out + 0.5) + oy * (along + 0.5),
        );
        const y = Math.floor(
          f.y + mid + oy * (mid + out + 0.5) + ox * (along + 0.5),
        );
        const i = y * map.size + x;
        if (map.buildingAt[i] !== -1) continue;
        map.terrain[i] = Terrain.water;
        map.sea[i] = 1;
        map.pathLevel[i] = 0;
        map.node[i] = out === 2 && along === 0 && fishery ? Node.fish : 0;
        if (map.node[i]) map.nodeAmt[i] = 20;
      }
    }
  }
  shapeHeights(map);
  recomputeBlocked(map);
}
