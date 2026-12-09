/** Work areas moved away from their buildings (sim/workArea.ts). */
import {appendFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
  previewBuilding,
  snapBuilding,
  snapMap,
} from '../../protocol/snapshot.ts';
import {tileIdx} from '../../shared/grid.ts';
import {workPreview} from '../../ui/workAreaView.ts';
import {sanitizeCommand} from '../commands.ts';
import {village, type Village} from '../debug/scenario.ts';
import {buildingDef, WORK_AREA_REACH} from '../defs/buildings.ts';
import {doorTile, footprintOf, placementProblem} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType, NodeId} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {run} from '../testUtils.ts';
import {
  clampWorkCentre,
  forEachReachTile,
  inArea,
  walkExtraTicks,
  workAreaProblem,
  workCentre,
} from '../workArea.ts';
import {
  placeBuilding,
  spawnUnit,
  tileChanged,
  type Building,
  type World,
} from '../world.ts';
import {nodesInReach, tripsSlice} from './productionGather.ts';
import {takeUpPost, workerOf} from './staffing.ts';
import {getSlice} from './system.ts';

const MINUTE = 20 * 60;

/** The figures measured, for whoever runs with --silent=false and RATES set. */
function note(what: string, figures: unknown): void {
  if (process.env.RATES) {
    appendFileSync(process.env.RATES, `${what} ${JSON.stringify(figures)}\n`);
  }
}

/** A building with its worker already at the door, and nobody to carry. */
function staffed(
  v: Village,
  type: BuildingType,
  dx = 8,
  dy = 0,
  built = true,
): Building {
  const b = placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built,
  });
  if (built) {
    const door = doorTile(footprintOf(b), b.facing);
    const unit = spawnUnit(
      v.world,
      UnitTypeId.settler,
      0,
      door.x + 0.5,
      door.y + 0.5,
    );
    takeUpPost(v.world, unit, b);
  }
  return b;
}

function put(
  world: World,
  x: number,
  y: number,
  node: NodeId,
  amount = 255,
): number {
  const idx = tileIdx(x, y, world.map.size);
  world.map.node[idx] = node;
  world.map.nodeAmt[idx] = amount;
  if (node === Node.fish) {
    world.map.terrain[idx] = Terrain.water;
    world.map.blocked[idx] = 1;
  } else if (node === Node.tree || node === Node.rock) {
    world.map.blocked[idx] = 1;
  }
  tileChanged(world, idx);
  return idx;
}

function move(world: World, b: Building, x: number, y: number, seat = 0): void {
  run(world, 1, [
    {playerId: seat, cmd: {kind: K.setWorkArea, buildingId: b.id, x, y}},
  ]);
}

function taken(world: World, nodes: number[]): number {
  return nodes.reduce((sum, i) => sum + 255 - world.map.nodeAmt[i]!, 0);
}

/** Loads a minute from a node `d` tiles east of a building, its area moved
 * there if it must be. Nobody hauls: the stack is cleared, and a quarry's
 * larder kept full. */
function measured(type: BuildingType, node: NodeId, d: number): number {
  const v = village(0, 96);
  const b = staffed(v, type);
  const at = put(v.world, b.x + d, b.y, node);
  if (d > buildingDef(type).radius) {
    move(v.world, b, b.x + Math.min(d, WORK_AREA_REACH), b.y);
  }
  const minutes = 20;
  for (let t = 0; t < minutes * MINUTE; t++) {
    if (type === BuildingTypeId.quarry) b.inputs = {[Good.rice]: 2};
    run(v.world, 1);
    b.outputs = {};
  }
  return taken(v.world, [at]) / minutes;
}

describe('a work area moved away', () => {
  it('is worked where it was put, and nowhere else', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    const near = put(v.world, b.x - 3, b.y, Node.tree);
    const far = put(v.world, b.x + 14, b.y, Node.tree);
    move(v.world, b, b.x + 10, b.y);
    expect([b.workX, b.workY]).toEqual([b.x + 10, b.y]);
    run(v.world, 3 * MINUTE);
    expect(taken(v.world, [far])).toBeGreaterThan(0);
    // The one tree taken at home was a trip already under way.
    expect(taken(v.world, [near])).toBeLessThanOrEqual(1);
  });

  it('lets a trip under way finish as it set out', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    const near = put(v.world, b.x - 3, b.y, Node.tree);
    put(v.world, b.x + 14, b.y, Node.tree);
    run(v.world, 40);
    const trip = getSlice(v.world, tripsSlice).get(b.id)!;
    expect(trip.node).toBe(near);
    const cycle = b.cycleTicks;
    move(v.world, b, b.x + 10, b.y);
    expect(getSlice(v.world, tripsSlice).get(b.id)!.node).toBe(near);
    expect(b.cycleTicks).toBe(cycle);
    for (
      let t = 0;
      t < 600 && getSlice(v.world, tripsSlice).get(b.id)?.node === near;
      t++
    ) {
      run(v.world, 1);
    }
    expect(taken(v.world, [near])).toBe(1);
    expect(b.outputs).not.toEqual({});
  });

  it('says there is nothing when empty or cut off, and looks at once when moved', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    put(v.world, b.x + 14, b.y, Node.tree);
    run(v.world, MINUTE);
    expect(b.status).toBe(Status.noResource);
    move(v.world, b, b.x + 10, b.y);
    expect(getSlice(v.world, tripsSlice).has(b.id)).toBe(true);
    // A wall of water between: the trees are there and cannot be got at.
    const w = village(0, 96);
    const c = staffed(w, BuildingTypeId.woodcutter);
    put(w.world, c.x + 14, c.y, Node.tree);
    const {map} = w.world;
    for (let y = 0; y < map.size; y++) {
      const i = tileIdx(c.x + 9, y, map.size);
      map.terrain[i] = Terrain.water;
      map.blocked[i] = 1;
      tileChanged(w.world, i);
    }
    move(w.world, c, c.x + 12, c.y);
    run(w.world, MINUTE);
    expect(c.status).toBe(Status.noResource);
    const view = {map: snapMap(w.world), buildings: [snapBuilding(c)]};
    expect(
      workPreview(view, snapBuilding(c), {winter: false, bonus: 0})!.count,
    ).toBe(0);
  });

  it('comes home when centred on the building', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    move(v.world, b, b.x + 4, b.y + 4);
    move(v.world, b, b.x, b.y);
    expect([b.workX, b.workY]).toEqual([-1, -1]);
  });

  it('stays with the building while it is paused and after', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    const far = put(v.world, b.x + 14, b.y, Node.tree);
    move(v.world, b, b.x + 10, b.y);
    for (const paused of [true, false]) {
      const cmd = {kind: K.setPaused, buildingId: b.id, paused};
      run(v.world, 1, [{playerId: 0, cmd}]);
      run(v.world, MINUTE);
      expect([b.workX, b.workY]).toEqual([b.x + 10, b.y]);
    }
    expect(taken(v.world, [far])).toBeGreaterThan(0);
  });

  it('can be set on a building site', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.fishery, 8, 0, false);
    move(v.world, b, b.x + 5, b.y - 2);
    expect([b.workX, b.workY]).toEqual([b.x + 5, b.y - 2]);
  });
});

describe('the order to move a work area', () => {
  it('is refused from another seat, too far, off the map, or for what stays put', () => {
    const v = village(0, 96);
    const {world} = v;
    const b = staffed(v, BuildingTypeId.woodcutter);
    const pit = staffed(v, BuildingTypeId.ironSandPit, 8, 6);
    const shrine = staffed(v, BuildingTypeId.shrine, 8, 12);
    const before = () => [b, pit, shrine].map(x => [x.workX, x.workY]);
    const untouched = before();
    move(world, b, b.x + 3, b.y, 1);
    move(world, b, b.x + WORK_AREA_REACH + 1, b.y);
    move(world, b, b.x, b.y - WORK_AREA_REACH - 1);
    move(world, b, 0, 0);
    move(world, pit, pit.x + 1, pit.y);
    move(world, shrine, shrine.x + 1, shrine.y);
    expect(before()).toEqual(untouched);
    // The limit is a circle: its corner is outside.
    move(world, b, b.x + WORK_AREA_REACH, b.y - WORK_AREA_REACH);
    expect(before()).toEqual(untouched);
    move(world, b, b.x + 9, b.y - 8);
    expect([b.workX, b.workY]).toEqual([b.x + 9, b.y - 8]);
  });

  it('is screened for shape', () => {
    const cmd = {kind: K.setWorkArea, buildingId: 3, x: 4, y: 5};
    expect(sanitizeCommand({...cmd, extra: 1})).toEqual(cmd);
    expect(sanitizeCommand({...cmd, x: -1})).toBeNull();
    expect(sanitizeCommand({...cmd, y: 1.5})).toBeNull();
  });
});

describe('what else works an area', () => {
  it('a quarry takes stone or sulfur by which the area covers', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.quarry);
    const rock = put(v.world, b.x - 3, b.y, Node.rock);
    const vent = put(v.world, b.x + 12, b.y, Node.sulfurVent);
    move(v.world, b, b.x + 10, b.y);
    run(v.world, 3 * MINUTE);
    expect(taken(v.world, [vent])).toBeGreaterThan(1);
    const stone = taken(v.world, [rock]);
    const sulfur = taken(v.world, [vent]);
    move(v.world, b, b.x, b.y);
    run(v.world, 3 * MINUTE);
    expect(taken(v.world, [rock])).toBeGreaterThan(stone);
    expect(taken(v.world, [vent])).toBeLessThanOrEqual(sulfur + 1);
  });

  it('a forester plants in its area', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.forester);
    const before = v.world.map.node.slice();
    move(v.world, b, b.x + 12, b.y - 4);
    run(v.world, 3 * MINUTE);
    const planted: number[] = [];
    v.world.map.node.forEach((n, i) => {
      if (n === Node.sapling && before[i] !== n) planted.push(i);
    });
    expect(planted.length).toBeGreaterThan(3);
    const {size} = v.world.map;
    const c = workCentre(b);
    for (const i of planted) {
      expect(inArea((i % size) - c.x, ((i / size) | 0) - c.y, 6)).toBe(true);
    }
    expect(workerOf(v.world, b)).toBeDefined();
  });

  it('a fishery fishes in its area', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.fishery);
    const fish = put(v.world, b.x + 13, b.y, Node.fish);
    move(v.world, b, b.x + 11, b.y);
    run(v.world, 2 * MINUTE);
    expect(taken(v.world, [fish])).toBeGreaterThan(0);
  });
});

describe('an area is a circle', () => {
  it('works the tiles inside it and leaves the corners of the square', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    const inside = [
      put(v.world, b.x + 6, b.y, Node.tree),
      put(v.world, b.x - 5, b.y - 5, Node.tree),
      put(v.world, b.x + 7, b.y + 1, Node.tree),
    ];
    put(v.world, b.x + 6, b.y + 6, Node.tree);
    put(v.world, b.x - 6, b.y - 5, Node.tree);
    const found = nodesInReach(v.world, b, Node.tree, 6);
    expect(found.sort((a, z) => a - z)).toEqual(inside.sort((a, z) => a - z));
  });

  it('holds as many tiles as the square it replaces', () => {
    for (const [radius, tiles] of [
      [4, 81],
      [6, 169],
    ] as const) {
      let count = 0;
      forEachReachTile(96, {x: 40, y: 40}, radius, () => count++);
      expect(count).toBe(tiles);
    }
  });

  it('draws the farthest centre in onto the circle', () => {
    const map = {size: 96, play: 96};
    const b = {x: 40, y: 40};
    expect(clampWorkCentre(map, b, 44, 37)).toEqual({x: 44, y: 37});
    expect(clampWorkCentre(map, b, 80, 40)).toEqual({x: 52, y: 40});
    expect(clampWorkCentre(map, b, 70, 70)).toEqual({x: 48, y: 48});
    for (let angle = 0; angle < 64; angle++) {
      const at = clampWorkCentre(
        map,
        b,
        40 + Math.round(30 * Math.cos(angle / 10)),
        40 + Math.round(30 * Math.sin(angle / 10)),
      );
      expect(workAreaProblem(map, b, at.x, at.y)).toBeNull();
      expect(Math.hypot(at.x - 40, at.y - 40)).toBeGreaterThan(11);
    }
  });

  it('is where a quarry needs its rock', () => {
    const v = village(0, 96);
    const x = v.at.x + 14;
    const y = v.at.y + 14;
    const view = () => ({map: snapMap(v.world), buildings: []});
    const why = () => placementProblem(view(), 0, BuildingTypeId.quarry, x, y);
    put(v.world, x + 4, y + 4, Node.rock);
    expect(why()).toBe('needsRock');
    put(v.world, x + 4, y, Node.rock);
    expect(why()).toBeNull();
  });
});

describe('the walk', () => {
  it('adds nothing within the building’s reach, and every tile beyond it', () => {
    const b = previewBuilding(1, BuildingTypeId.woodcutter, 0, 40, 40);
    expect(walkExtraTicks(b, 46, 40)).toBe(0);
    expect(walkExtraTicks(b, 44, 44)).toBe(0);
    expect(walkExtraTicks(b, 47, 40)).toBe(0);
    expect(walkExtraTicks(b, 48, 40)).toBe(25);
    expect(walkExtraTicks(b, 58, 40)).toBe(358);
    expect(walkExtraTicks(b, 52, 49)).toBe(258);
  });

  it('keeps the default rate and gives less the farther the trees', () => {
    const rates = [3, 7, 8, 10, 12, 15, 18].map(d => ({
      d,
      rate: measured(BuildingTypeId.woodcutter, Node.tree, d),
    }));
    note('woodcutter', rates);
    // A load every 16 s.
    expect(rates[0]!.rate).toBeCloseTo(3.75, 1);
    expect(rates[1]!.rate).toBeCloseTo(3.75, 1);
    for (let i = 2; i < rates.length; i++) {
      expect(rates[i]!.rate).toBeLessThan(rates[i - 1]!.rate);
    }
  });

  it('is what the preview says', () => {
    for (const d of [3, 9, 15]) {
      const v = village(0, 96);
      const b = staffed(v, BuildingTypeId.woodcutter);
      put(v.world, b.x + d, b.y, Node.tree);
      const aimed = {
        ...snapBuilding(b),
        workX: b.x + Math.min(d, 12),
        workY: b.y,
      };
      const view = {map: snapMap(v.world), buildings: [snapBuilding(b)]};
      const said = workPreview(view, aimed, {winter: false, bonus: 0})!;
      expect(said.count).toBe(1);
      expect(said.perMinute).toBeCloseTo(
        measured(BuildingTypeId.woodcutter, Node.tree, d),
        1,
      );
    }
  });

  it('is paid by quarry, fishery and forester too', () => {
    for (const [type, node] of [
      [BuildingTypeId.quarry, Node.rock],
      [BuildingTypeId.fishery, Node.fish],
    ] as const) {
      const rates = [3, 8, 12, 16].map(d => ({
        d,
        rate: measured(type, node, d),
      }));
      note(buildingDef(type).key, rates);
      expect(rates.at(-1)!.rate).toBeLessThan(rates[0]!.rate);
    }
    const planted = [0, 6, 12].map(off => {
      const v = village(0, 96);
      const b = staffed(v, BuildingTypeId.forester);
      if (off > 0) move(v.world, b, b.x + off, b.y);
      let count = 0;
      const seen = new Set<number>();
      v.world.map.node.forEach((n, i) => n === Node.sapling && seen.add(i));
      for (let t = 0; t < 5 * MINUTE; t++) {
        run(v.world, 1);
        // A sapling stands far longer than a second.
        if (t % 20 !== 19) continue;
        v.world.map.node.forEach((n, i) => {
          if (n === Node.sapling && !seen.has(i)) {
            seen.add(i);
            count++;
          }
        });
      }
      return count / 5;
    });
    note('forester', planted);
    expect(planted[2]!).toBeLessThan(planted[0]!);
  }, 200_000);

  it('lights the heart of a wood too, which the axe will open up', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    for (let y = -2; y <= 2; y++) {
      for (let x = 8; x <= 12; x++) put(v.world, b.x + x, b.y + y, Node.tree);
    }
    const aimed = {...snapBuilding(b), workX: b.x + 10, workY: b.y};
    const view = {map: snapMap(v.world), buildings: [snapBuilding(b)]};
    expect(
      workPreview(view, aimed, {winter: false, bonus: 0})!.tiles,
    ).toHaveLength(25);
  });

  it('lights exactly what the sim would work', () => {
    const v = village(0, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    for (let y = -9; y <= 9; y += 2) {
      for (let x = 3; x <= 19; x += 2)
        put(v.world, b.x + x, b.y + y, Node.tree);
    }
    b.workX = b.x + 11;
    b.workY = b.y - 1;
    const view = {map: snapMap(v.world), buildings: [snapBuilding(b)]};
    const said = workPreview(view, snapBuilding(b), {winter: false, bonus: 0})!;
    expect([...said.tiles].sort((a, z) => a - z)).toEqual(
      nodesInReach(v.world, b, Node.tree, 6).sort((a, z) => a - z),
    );
  });
});

describe('a saved world', () => {
  it('keeps its work areas and ticks on the same', () => {
    const v = village(5, 96);
    const b = staffed(v, BuildingTypeId.woodcutter);
    put(v.world, b.x + 14, b.y, Node.tree);
    move(v.world, b, b.x + 10, b.y);
    run(v.world, 100);
    const loaded = deserializeWorld(serializeWorld(v.world));
    expect(loaded.buildings.get(b.id)!.workX).toBe(b.x + 10);
    run(v.world, MINUTE);
    run(loaded, MINUTE);
    expect(hashWorld(loaded)).toBe(hashWorld(v.world));
  });
});
