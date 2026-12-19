/** Where the computer player puts its buildings. */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {aiProfile} from '../defs/ai.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import {playMin} from '../map.ts';
import {reachableFromStore} from '../systems/logisticsPlaces.ts';
import {bareWorld, run} from '../testUtils.ts';
import {placeBuilding, tileChanged, type World} from '../world.ts';
import {takeCensus} from './census.ts';
import {newMemory, type AiContext} from './context.ts';
import {AiSight} from './sight.ts';
import {findSite} from './sites.ts';

function contextOf(world: World): AiContext {
  const sight = new AiSight(world, 0);
  sight.look(world);
  return {
    world,
    owner: 0,
    profile: aiProfile(0),
    sight,
    census: takeCensus(world, 0),
    memory: newMemory(),
    note: () => {},
  };
}

describe('the ground the computer player builds on', () => {
  /**
   * A headquarters with the map's one patch of wet land east of it, and
   * trees `around` the tile west of the patch: the side nearest home.
   */
  function patchByTrees(around: readonly (readonly [number, number])[]): {
    world: World;
    west: {x: number; y: number};
  } {
    const world = bareWorld();
    const {map} = world;
    const m = playMin(map);
    placeBuilding(world, B.headquarters, 0, m + 20, m + 20, {built: true});
    const set = (x: number, y: number, change: (i: number) => void): void => {
      const i = tileIdx(x, y, map.size);
      change(i);
      tileChanged(world, i);
    };
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      set(m + 26 + dx, m + 20 + dy, i => (map.terrain[i] = Terrain.wetFlat));
    }
    const west = {x: m + 25, y: m + 21};
    for (const [dx, dy] of around) {
      set(west.x + dx, west.y + dy, i => {
        map.node[i] = Node.tree;
        map.nodeAmt[i] = 1;
      });
    }
    return {world, west};
  }

  /** The paddy the brain would order, put up by the sim's own rules. */
  function orderPaddy(world: World) {
    const site = findSite(contextOf(world), B.ricePaddy);
    expect(site).not.toBeNull();
    run(world, 2, [
      {playerId: 0, cmd: {kind: K.build, building: B.ricePaddy, ...site!}},
    ]);
    const paddy = [...world.buildings.values()].find(
      b => b.type === B.ricePaddy,
    );
    expect(paddy).toBeDefined();
    return paddy!;
  }

  it('turns the door to home where carriers can walk up to it', () => {
    const {world, west} = patchByTrees([]);
    const paddy = orderPaddy(world);
    expect(doorTile(footprintOf(paddy), paddy.facing)).toEqual(west);
    expect(reachableFromStore(world, paddy)).toBe(true);
  });

  it('puts no door where only the building itself led', () => {
    // Trees on every side of that tile but the patch's: it can be walked to
    // over the patch, until a paddy stands there.
    const {world} = patchByTrees([
      [-1, 0],
      [0, -1],
      [0, 1],
    ]);
    expect(reachableFromStore(world, orderPaddy(world))).toBe(true);
  });
});

describe('ground that a building needs', () => {
  it('finds a tea garden a hillside, past nearer flat land', () => {
    const world = bareWorld();
    const {map} = world;
    const m = playMin(map);
    placeBuilding(world, B.headquarters, 0, m + 20, m + 20, {built: true});
    const hill = {x: m + 30, y: m + 20};
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const i = tileIdx(hill.x + dx, hill.y + dy, map.size);
        map.terrain[i] = Terrain.hillside;
        tileChanged(world, i);
      }
    }
    const site = findSite(contextOf(world), B.teaPlantation);
    expect(site).not.toBeNull();
    const f = {x: site!.x, y: site!.y, side: 2};
    for (let y = f.y; y < f.y + f.side; y++) {
      for (let x = f.x; x < f.x + f.side; x++) {
        expect(map.terrain[tileIdx(x, y, map.size)]).toBe(Terrain.hillside);
      }
    }
  });
});
