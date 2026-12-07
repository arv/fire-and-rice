import {describe, expect, it} from 'vitest';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {footprintOf} from '../../sim/footprint.ts';
import * as BuildingTypeId from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {WATER_SURFACE} from '../heights.ts';
import {fitJetty} from '../jetty.ts';
import {makeTown} from './fakeTown.ts';
import {carveShores, standAtBank} from './shore.ts';

/** How near the middle of a hut a fisher works to use its jetty
 * (jettyWalk.ts). */
const REACH = 2.2;
/** The highest over the water, in metres, that planks stand and a net is
 * still cast from them: a fisher uses no higher jetty. */
const HIGHEST = 1.3;

describe('standAtBank', () => {
  it('stands the fisher where it uses no jetty of a hut of its own', () => {
    const town = makeTown(50);
    carveShores(town, 'east');
    const {map} = town;
    // The middles of the huts whose jetties a fisher uses.
    const huts: {x: number; y: number}[] = [];
    for (const b of town.buildings.values()) {
      if (b.owner !== 0 || b.type !== BuildingTypeId.fishery) continue;
      const f = footprintOf(b);
      const jetty = fitJetty(map, f);
      if (!jetty) continue;
      if ((jetty.level - WATER_SURFACE) * METRES_PER_TILE > HIGHEST) continue;
      huts.push({x: f.x + f.side / 2, y: f.y + f.side / 2});
    }
    expect(huts.length).toBeGreaterThan(0);
    const fromHut = (x: number, y: number): number =>
      Math.min(...huts.map(h => Math.hypot(x - h.x, y - h.y)));
    const open = (x: number, y: number): boolean =>
      map.terrain[y * map.size + x] !== Terrain.water &&
      map.blocked[y * map.size + x] === 0;
    // A school in each such hut's bay with open land beside it in the
    // jetty's reach: a place at a bank where the jetty is used.
    let beside = 0;
    for (let y = 1; y < map.size - 1; y++) {
      for (let x = 1; x < map.size - 1; x++) {
        if (map.terrain[y * map.size + x] !== Terrain.water) continue;
        const near = [-1, 0, 1].some(dy =>
          [-1, 0, 1].some(
            dx =>
              open(x + dx, y + dy) &&
              fromHut(x + dx + 0.5, y + dy + 0.5) <= REACH,
          ),
        );
        if (!near) continue;
        map.node[y * map.size + x] = Node.fish;
        beside++;
      }
    }
    expect(beside).toBeGreaterThan(0);
    const fisher = town.units.find(
      u => u.owner === 0 && u.role === 'worker' && u.profession === Job.fisher,
    )!;
    let places = 0;
    while (standAtBank(town, places)) {
      expect(
        fromHut(fisher.x, fisher.y),
        `place ${places}, at ${fisher.x},${fisher.y}`,
      ).toBeGreaterThan(REACH);
      places++;
    }
    expect(places).toBeGreaterThan(20);
  });
});
