/**
 * Random mayhem against the economy: carriers and workers die, buildings are
 * knocked down mid-haul, sites appear anywhere, work is paused, the player
 * orders people about and ground gets walled off. Through all of it no good
 * may appear or vanish unrecorded, no booking may leak and no link may break.
 */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {
  buildCommand,
  firstChain,
  plantGrove,
  spawnSettlers,
  village,
  type Village,
} from '../debug/scenario.ts';
import {goodCount} from '../defs/goods.ts';
import {PADDY_LOADS, SEASON_TICKS} from '../defs/seasons.ts';
import {hashWorld} from '../hash.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Crop from '../ids/cropStageEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {playMin, tileBlocks} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld} from '../tick.ts';
import {
  isDead,
  killUnit,
  placeBuilding,
  spawnUnit,
  tileChanged,
  type Building,
  type World,
} from '../world.ts';
import {jobsSlice} from './logisticsJobs.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {getSlice} from './system.ts';

const TYPES = [
  BuildingTypeId.woodcutter,
  BuildingTypeId.woodcutter,
  BuildingTypeId.charcoalKiln,
  BuildingTypeId.charcoalKiln,
  BuildingTypeId.market,
  BuildingTypeId.fort,
];

/** Late summer with ripening paddies, a granary and pack horses, so that
 * the mayhem runs through a harvest, food spoiling, and into winter. */
function beforeHarvest({world, at}: Village): void {
  world.tick = 2 * SEASON_TICKS - 600;
  const place = (type: BuildingType, dx: number, dy: number): Building =>
    placeBuilding(world, type, 0, at.x + dx, at.y + dy, {built: true});
  place(BuildingTypeId.granary, 12, -8);
  for (const dx of [6, 10, 14]) {
    const paddy = place(BuildingTypeId.ricePaddy, dx, 7);
    paddy.crop = Crop.growing;
    paddy.cropLoads = PADDY_LOADS;
  }
  for (let i = 0; i < 4; i++) {
    spawnUnit(world, UnitTypeId.packHorse, 0, at.x + i + 0.5, at.y + 4.5);
  }
}

function mayhem(
  seed: number,
  ticks: number,
  setUp: (v: Village) => void = () => {},
): void {
  const v = village(24, 64, seed);
  const {world, hq, at} = v;
  // Plenty to build with, and hammers to build with.
  hq.stock = {...hq.stock, [GoodId.log]: 120, [GoodId.stone]: 80};
  plantGrove(world, at.x - 22, at.y - 14, 28, 2);
  setUp(v);
  const rng = new Rng(seed * 7919);
  const mark = markLedger(world);
  let busiest = 0;
  let commands: SimCommand[] = firstChain(v);

  for (let t = 0; t < ticks; t++) {
    tickWorld(
      world,
      commands.map(cmd => ({playerId: 0, cmd})),
    );
    commands = [];
    busiest = Math.max(busiest, getSlice(world, jobsSlice).size);

    if (t % 37 === 11) commands = mischief(world, rng, at);

    if (t % 97 === 0 || t === ticks - 1) {
      expect(
        checkInvariants(world).violations,
        `seed ${seed} tick ${world.tick}`,
      ).toEqual([]);
      expect(
        checkLedger(world, mark),
        `seed ${seed} tick ${world.tick}`,
      ).toEqual([]);
    }
    if (t === Math.floor(ticks / 2)) {
      // A save loaded mid-mayhem, its caches empty, carries on exactly like
      // the world it came from, whose caches were patched all along.
      const loaded = deserializeWorld(serializeWorld(world));
      for (let i = 0; i < 400; i++) {
        tickWorld(world, []);
        tickWorld(loaded, []);
      }
      expect(hashWorld(loaded), `seed ${seed}`).toBe(hashWorld(world));
    }
  }
  // The test means nothing if nothing was ever hauled.
  expect(busiest).toBeGreaterThan(5);
}

/** One piece of bad luck, as a direct act or as an order for next tick. */
function mischief(
  world: World,
  rng: Rng,
  at: {x: number; y: number},
): SimCommand[] {
  const roll = rng.next();
  const people = [...world.units.values()].filter(
    u => !isDead(u) && u.kind !== UnitTypeId.ashigaru,
  );
  const others = [...world.buildings.values()].filter(
    b => !b.dead && b.type !== BuildingTypeId.headquarters,
  );
  const near = (): [number, number] => [
    at.x - 18 + rng.int(34),
    at.y - 14 + rng.int(28),
  ];
  if (roll < 0.12) {
    if (people.length > 12) killUnit(world, rng.pick(people));
  } else if (roll < 0.22) {
    if (others.length > 3) {
      return [{kind: K.demolish, buildingId: rng.pick(others).id}];
    }
  } else if (roll < 0.48) {
    const [x, y] = near();
    return [buildCommand(rng.pick(TYPES), x, y)];
  } else if (roll < 0.56) {
    if (others.length > 0) {
      const b = rng.pick(others);
      return [{kind: K.setPaused, buildingId: b.id, paused: !b.paused}];
    }
  } else if (roll < 0.62) {
    if (others.length > 0) {
      const b = rng.pick(others);
      return [{kind: K.setSitePriority, buildingId: b.id, priority: true}];
    }
  } else if (roll < 0.74) {
    // Order a few people about, whatever they were doing.
    const [x, y] = near();
    const unitIds = [0, 1, 2].map(() => rng.pick(people).id);
    return [{kind: K.moveUnits, unitIds, x, y, queue: false}];
  } else if (roll < 0.86) {
    // A stretch of water appears or drains away.
    const [x, y] = near();
    const {map} = world;
    for (let i = 0; i < 5; i++) {
      const idx = tileIdx(x + i, y, map.size);
      if (map.buildingAt[idx] !== -1) continue;
      const wet = map.terrain[idx] === Terrain.water;
      const next = wet ? Terrain.flat : Terrain.water;
      const stoodOn = people.some(
        u =>
          Math.floor(u.x) === x + i &&
          Math.floor(u.y) === y &&
          tileBlocks(next, map.node[idx]!),
      );
      if (stoodOn || isDoor(world, idx)) continue;
      map.terrain[idx] = next;
      tileChanged(world, idx);
    }
  } else if (people.length < 40) {
    spawnSettlers(
      world,
      0,
      playMin(world.map) + 33,
      playMin(world.map) + 38,
      2,
    );
  }
  return [];
}

function isDoor(world: World, idx: number): boolean {
  const {size} = world.map;
  return [...world.buildings.values()].some(b => {
    const dx = (idx % size) - b.x;
    const dy = ((idx / size) | 0) - b.y;
    return dx >= -1 && dy >= -1 && dx <= 3 && dy <= 3;
  });
}

describe('fuzz: random mayhem never corrupts the economy', () => {
  it.each([1, 2, 3, 4])(
    'seed %i',
    seed => {
      mayhem(seed, 10_000);
    },
    120_000,
  );

  it.each([5, 6])(
    'through a harvest, seed %i',
    seed => {
      mayhem(seed, 10_000, beforeHarvest);
    },
    120_000,
  );

  it('keeps working afterwards', () => {
    const v = village(20, 64, 9);
    for (let t = 0; t < 20 * 60 * 6; t++) {
      tickWorld(
        v.world,
        t === 0 ? firstChain(v).map(cmd => ({playerId: 0, cmd})) : [],
      );
    }
    expect(goodCount(v.hq.stock, GoodId.charcoal)).toBeGreaterThan(0);
  });
});
