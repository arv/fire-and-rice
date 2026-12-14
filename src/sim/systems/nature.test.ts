import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {GROWTH_STEPS, nodeDef, TREE_GROW_TICKS} from '../defs/terrain.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {playMin, recomputeBlocked} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {placeBuilding, spawnUnit, type World} from '../world.ts';
import {canPlantTree, plantTree, takeLoad} from './nature.ts';

function spot(world: World, dx = 10, dy = 10): number {
  const m = playMin(world.map);
  return tileIdx(m + dx, m + dy, world.map.size);
}

describe('trees', () => {
  it('mature six minutes after planting, and then block the way', () => {
    const world = bareWorld();
    const i = spot(world);
    expect(plantTree(world, i)).toBe(true);
    expect(world.map.blocked[i]).toBe(0);
    run(world, TREE_GROW_TICKS - 100);
    expect(world.map.node[i]).toBe(Node.sapling);
    run(world, 140);
    expect(world.map.node[i]).toBe(Node.tree);
    expect(world.map.blocked[i]).toBe(1);
  });

  it('are felled for one log', () => {
    const world = bareWorld();
    const i = spot(world);
    world.map.node[i] = Node.tree;
    world.map.nodeAmt[i] = nodeDef(Node.tree).amount;
    recomputeBlocked(world.map);
    expect(takeLoad(world, i)).toBe(true);
    expect(world.map.node[i]).toBe(Node.none);
    expect(world.map.blocked[i]).toBe(0);
    expect(takeLoad(world, i)).toBe(false);
  });

  it('are not planted near a ford, but are by the sea', () => {
    const world = bareWorld();
    const {map} = world;
    const m = playMin(map);
    const at = (dx: number, dy: number) => tileIdx(m + dx, m + dy, map.size);
    // A river two tiles wide down column 10..11, with a causeway at row 10.
    for (let dy = 0; dy < 20; dy++) {
      for (const dx of [10, 11]) {
        if (dy !== 10) map.terrain[at(dx, dy)] = Terrain.water;
      }
    }
    expect(canPlantTree(world, at(10, 10))).toBe(false);
    expect(canPlantTree(world, at(13, 10))).toBe(false);
    expect(canPlantTree(world, at(16, 10))).toBe(true);
    // The same, but sea: a neck of land, where trees grow.
    for (let dy = 0; dy < 20; dy++) {
      for (const dx of [10, 11]) map.sea[at(dx, dy)] = dy === 10 ? 0 : 1;
    }
    expect(canPlantTree(world, at(10, 10))).toBe(true);
    expect(canPlantTree(world, at(13, 10))).toBe(true);
  });

  it('give nothing as saplings', () => {
    const world = bareWorld();
    const i = spot(world);
    plantTree(world, i);
    run(world, 200);
    expect(takeLoad(world, i)).toBe(false);
  });

  it('wait while somebody stands on them', () => {
    const world = bareWorld();
    const i = spot(world);
    plantTree(world, i);
    world.map.nodeAmt[i] = GROWTH_STEPS - 1;
    const u = spawnUnit(
      world,
      U.settler,
      0,
      (i % world.map.size) + 0.5,
      Math.floor(i / world.map.size) + 0.5,
    );
    run(world, 120);
    expect(world.map.node[i]).toBe(Node.sapling);
    u.x += 3;
    run(world, 40);
    expect(world.map.node[i]).toBe(Node.tree);
  });

  it('are not planted on wet land, nodes, buildings or doorsteps', () => {
    const world = bareWorld();
    const wet = spot(world, 5, 5);
    world.map.terrain[wet] = Terrain.wetFlat;
    expect(canPlantTree(world, wet)).toBe(false);
    const m = playMin(world.map);
    placeBuilding(world, B.woodcutter, 0, m + 20, m + 20, {built: true});
    expect(canPlantTree(world, spot(world, 20, 20))).toBe(false);
    expect(canPlantTree(world, spot(world, 20, 21))).toBe(false);
    expect(canPlantTree(world, spot(world, 22, 22))).toBe(true);
  });
});

describe('nodes', () => {
  it('leave the map when worked out', () => {
    const world = bareWorld();
    const i = spot(world);
    world.map.node[i] = Node.rock;
    world.map.nodeAmt[i] = 2;
    expect(takeLoad(world, i)).toBe(true);
    expect(takeLoad(world, i)).toBe(true);
    expect(world.map.node[i]).toBe(Node.none);
  });

  it('that are fish stay and come back', () => {
    const world = bareWorld();
    const i = spot(world);
    world.map.terrain[i] = Terrain.water;
    world.map.node[i] = Node.fish;
    world.map.nodeAmt[i] = 1;
    expect(takeLoad(world, i)).toBe(true);
    expect(takeLoad(world, i)).toBe(false);
    expect(world.map.node[i]).toBe(Node.fish);
    run(world, nodeDef(Node.fish).regrowTicks + 1);
    expect(world.map.nodeAmt[i]).toBe(1);
  });
});
