/**
 * Water for the dev town's fisheries and harbours, which it builds on dry
 * land: a bay dug along one side of each of the viewer's, with a school of
 * fish off a fishery, so that a jetty or a pier is laid and its worker can be
 * seen at the water. `side` is where the water goes. A bay to the south
 * takes the door's tile, so the door and its worker go round to the north.
 */
import {doorTile, footprintOf, type Facing} from '../../sim/footprint.ts';
import * as BuildingState from '../../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {recomputeBlocked} from '../../sim/map.ts';
import {shapeHeights} from '../../sim/mapGen.ts';
import {deckFor, type Deck} from '../jettyWalk.ts';
import {JettyFits} from '../stances.ts';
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

/**
 * Stand the viewer's first fisher at the map's own shore, beside a school of
 * its own, where it uses no hut's jetty (jettyWalk.ts): the `nth` such
 * place, each a tile of open land and a fishing ground next to it. Returns
 * the bank between the two, or null with too few places.
 */
export function standAtBank(
  town: Town,
  nth: number,
): {x: number; y: number} | null {
  const {map} = town;
  const fisher = town.units.find(
    u => u.owner === 0 && u.role === 'worker' && u.profession === Job.fisher,
  );
  if (!fisher) return null;
  // The jetties of the built fisheries, as the view lays and walks them
  // (buildings.ts).
  const decks: Deck[] = [];
  for (const [id, {jetty}] of new JettyFits().stances(map, town.buildings)) {
    const b = town.buildings.get(id)!;
    if (!jetty || b.state !== BuildingState.built) continue;
    decks.push({owner: b.owner, footprint: footprintOf(b), jetty});
  }
  let left = nth;
  for (let i = 0; i < map.node.length; i++) {
    if (map.node[i] !== Node.fish) continue;
    const fx = i % map.size;
    const fy = (i / map.size) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = fx + dx;
        const y = fy + dy;
        if (x < 0 || y < 0 || x >= map.size || y >= map.size) continue;
        const at = y * map.size + x;
        if (map.terrain[at] === Terrain.water || map.blocked[at] !== 0)
          continue;
        if (deckFor(decks, fisher.owner, {x: x + 0.5, y: y + 0.5})) continue;
        if (left-- > 0) continue;
        fisher.x = x + 0.5;
        fisher.y = y + 0.5;
        fisher.look = {x: fx + 0.5, y: fy + 0.5};
        return {x: (x + fx) / 2 + 0.5, y: (y + fy) / 2 + 0.5};
      }
    }
  }
  return null;
}
