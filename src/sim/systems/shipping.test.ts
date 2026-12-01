/** Boats: what goes by sea, how, and what happens when things go wrong. */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {spawnSettlers} from '../debug/scenario.ts';
import {buildingDef} from '../defs/buildings.ts';
import {addGoods, goodCount, totalGoods} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import {footprintOf, placementProblem} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {isCoast, playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {berthOf, seaRoute, seaSide} from '../sea.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  isDead,
  placeBuilding,
  tileChanged,
  type Building,
  type World,
} from '../world.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {mayStrike} from './peace.ts';
import {boatOf, passageCost} from './shipping.ts';
import {consignments} from './shippingState.ts';

const MINUTE = 20 * 60;

interface Strait {
  world: World;
  west: Building;
  east: Building;
  hq: Building;
  /** The playable square's first row and column. */
  p0: number;
}

/**
 * Sea along the north, and a river from it southward that can be walked
 * round only far to the south. The headquarters stands east of the river; a
 * harbour stands on the coast each side of it.
 */
function strait(): Strait {
  const world = bareWorld(2, 96);
  const p0 = playMin(world.map);
  const {size} = world.map;
  const flood = (x: number, y: number, sea: boolean): void => {
    const idx = tileIdx(x, y, size);
    world.map.terrain[idx] = Terrain.water;
    world.map.sea[idx] = sea ? 1 : 0;
    tileChanged(world, idx);
  };
  for (let y = p0; y < p0 + 8; y++) {
    for (let x = p0; x < p0 + 96; x++) flood(x, y, true);
  }
  for (let y = p0 + 8; y < p0 + 88; y++) {
    for (let x = p0 + 46; x < p0 + 49; x++) flood(x, y, false);
  }
  const put = (type: BuildingTypeId, x: number, y: number): Building =>
    placeBuilding(world, type, 0, p0 + x, p0 + y, {built: true});
  const west = put(B.harbour, 34, 8);
  const east = put(B.harbour, 56, 8);
  const hq = put(B.headquarters, 66, 14);
  // Carriers on both banks.
  spawnSettlers(world, 0, p0 + 64, p0 + 18, 14);
  spawnSettlers(world, 0, p0 + 32, p0 + 16, 10);
  return {world, west, east, hq, p0};
}

/** A site west of the river that wants logs, which lie in the east. */
function westSite(s: Strait): Building {
  addGoods(s.hq.stock, Good.log, 20);
  addGoods(s.hq.stock, Good.stone, 20);
  return placeBuilding(s.world, B.market, 0, s.p0 + 26, s.p0 + 14, {});
}

function delivered(site: Building): number {
  const cost = totalGoods(buildingDef(site.type).cost);
  return cost - totalGoods(site.needs);
}

/** Run, calling `look` after every tick. */
function watch(world: World, ticks: number, look: () => void): void {
  for (let t = 0; t < ticks; t++) {
    tickWorld(world, []);
    look();
  }
}

function clean(world: World): void {
  expect(checkInvariants(world).violations).toEqual([]);
}

describe('a harbour on the coast', () => {
  it('faces the side the sea is on, and its boat lies there', () => {
    const {world, west} = strait();
    const f = footprintOf(west);
    expect(seaSide(world.map, f)).toBe(2);
    expect(isCoast(world.map, berthOf(world.map, f))).toBe(true);
    expect(
      placementProblem(
        {map: world.map, buildings: []},
        0,
        B.harbour,
        west.x,
        west.y + 20,
      ),
    ).toBe('needsCoast');
  });

  it('is joined to another by salt water, not by fresh', () => {
    const {world, west, east, p0} = strait();
    const a = berthOf(world.map, footprintOf(west));
    const z = berthOf(world.map, footprintOf(east));
    const route = seaRoute(world, a, z)!;
    expect(route.at(-1)).toBe(z);
    expect(route.every(idx => isCoast(world.map, idx))).toBe(true);
    // A lake of its own.
    const lake = tileIdx(p0 + 20, p0 + 40, world.map.size);
    world.map.terrain[lake] = Terrain.water;
    world.map.sea[lake] = 1;
    expect(seaRoute(world, a, lake)).toBeNull();
    expect(passageCost(world, west, east)).toBeGreaterThan(0);
  });

  it('gets a boat once it is manned', () => {
    const {world, west, east} = strait();
    tickWorld(world, []);
    expect(boatOf(world, west.id)).toBeUndefined();
    run(world, MINUTE);
    expect(boatOf(world, west.id)).toBeDefined();
    expect(boatOf(world, east.id)).toBeDefined();
    clean(world);
  });
});

describe('boats', () => {
  it('take goods across when sea and walking is quicker', () => {
    const s = strait();
    run(s.world, MINUTE);
    const site = westSite(s);
    const mark = markLedger(s.world);
    let shipped = 0;
    let mostAboard = 0;
    watch(s.world, 2 * MINUTE, () => {
      for (const line of consignments(s.world)) {
        if (line.dest === site.id) shipped++;
      }
      for (const harbour of [s.west, s.east]) {
        mostAboard = Math.max(mostAboard, boatOf(s.world, harbour.id)!.load);
      }
      clean(s.world);
    });
    expect(shipped).toBeGreaterThan(0);
    expect(mostAboard).toBeGreaterThan(0);
    expect(delivered(site)).toBe(totalGoods(buildingDef(site.type).cost));
    expect(checkLedger(s.world, mark)).toEqual([]);
  });

  it('are far quicker than carriers walking round', () => {
    const timeTo = (harbours: boolean): number => {
      const s = strait();
      if (!harbours) destroyBuilding(s.world, s.west);
      run(s.world, MINUTE);
      const site = westSite(s);
      for (let t = 0; t < 8 * MINUTE; t++) {
        tickWorld(s.world, []);
        if (totalGoods(site.needs) === 0) return t;
      }
      return Infinity;
    };
    expect(timeTo(true)).toBeLessThan(timeTo(false) * 0.6);
  });

  it('keep carriers waiting by a harbour with no store near', () => {
    const s = strait();
    run(s.world, 2 * MINUTE);
    const west = s.p0 + 46;
    const waiting = [...s.world.units.values()].filter(
      u => u.kind === U.settler && u.x < west,
    );
    expect(waiting.length).toBeGreaterThanOrEqual(8);
  });

  it('carry no more than ten goods a trip', () => {
    const s = strait();
    run(s.world, MINUTE);
    for (let i = 0; i < 6; i++) {
      placeBuilding(s.world, B.charcoalKiln, 0, s.p0 + 20 + 3 * i, s.p0 + 20, {
        built: true,
      });
    }
    spawnSettlers(s.world, 0, s.p0 + 64, s.p0 + 20, 20);
    addGoods(s.hq.stock, Good.log, 60);
    const loads: number[] = [];
    watch(s.world, 4 * MINUTE, () => {
      for (const harbour of [s.west, s.east]) {
        loads.push(boatOf(s.world, harbour.id)!.load);
      }
    });
    expect(Math.max(...loads)).toBeLessThanOrEqual(unitDef(U.boat).carry);
    expect(Math.max(...loads)).toBeGreaterThan(3);
    clean(s.world);
  });

  it('are not used when walking is quicker', () => {
    const s = strait();
    run(s.world, MINUTE);
    addGoods(s.hq.stock, Good.log, 20);
    addGoods(s.hq.stock, Good.stone, 20);
    placeBuilding(s.world, B.market, 0, s.p0 + 70, s.p0 + 24, {});
    watch(s.world, 2 * MINUTE, () => {
      expect([...consignments(s.world)]).toEqual([]);
    });
  });

  it('bring a harbour the coin it buys with', () => {
    const s = strait();
    run(s.world, MINUTE);
    placeBuilding(s.world, B.powderMill, 0, s.p0 + 24, s.p0 + 14, {
      built: true,
    });
    // Only the western harbour buys; the coin lies in the east.
    s.east.paused = false;
    addGoods(s.hq.stock, Good.coin, 30);
    run(s.world, 6 * MINUTE);
    const mill = [...s.world.buildings.values()].find(
      b => b.type === B.powderMill,
    )!;
    expect(goodCount(mill.inputs, Good.saltpetre)).toBeGreaterThan(0);
    clean(s.world);
  });

  it('are left alone by orders and enemies', () => {
    const s = strait();
    run(s.world, MINUTE);
    const {unit} = boatOf(s.world, s.west.id)!;
    const before = [unit.x, unit.y];
    tickWorld(s.world, [
      {
        playerId: 0,
        cmd: {
          kind: K.moveUnits,
          unitIds: [unit.id],
          x: s.p0 + 40,
          y: s.p0 + 20,
          queue: false,
        },
      },
    ]);
    run(s.world, 40);
    expect([unit.x, unit.y]).toEqual(before);
    expect(mayStrike(s.world, 1, unit)).toBe(false);
  });

  /** A strait with goods on the water. */
  function underWay(): {s: Strait; site: Building} {
    const s = strait();
    run(s.world, MINUTE);
    const site = westSite(s);
    for (let t = 0; t < 2 * MINUTE; t++) {
      tickWorld(s.world, []);
      if ((boatOf(s.world, s.east.id)?.load ?? 0) > 0) return {s, site};
      if ((boatOf(s.world, s.west.id)?.load ?? 0) > 0) return {s, site};
    }
    throw new Error('nothing was shipped');
  }

  for (const lost of ['west', 'east'] as const) {
    it(`lose nothing unrecorded when the ${lost} harbour falls`, () => {
      const {s} = underWay();
      const mark = markLedger(s.world);
      destroyBuilding(s.world, s[lost]);
      watch(s.world, 2 * MINUTE, () => clean(s.world));
      expect(checkLedger(s.world, mark)).toEqual([]);
      const boats = [...s.world.units.values()].filter(
        u => u.kind === U.boat && !isDead(u),
      );
      expect(boats).toHaveLength(1);
    });
  }

  it('finish the delivery when the site that wanted it is gone', () => {
    const {s, site} = underWay();
    const mark = markLedger(s.world);
    destroyBuilding(s.world, site);
    watch(s.world, 3 * MINUTE, () => clean(s.world));
    expect([...consignments(s.world)]).toEqual([]);
    expect(checkLedger(s.world, mark)).toEqual([]);
  });

  it('go on the same after a save, mid-crossing', () => {
    const {s} = underWay();
    const copy = deserializeWorld(serializeWorld(s.world));
    run(s.world, 2 * MINUTE);
    run(copy, 2 * MINUTE);
    expect(hashWorld(copy)).toBe(hashWorld(s.world));
  });

  it('keep every good accounted for while harbours are knocked about', () => {
    const s = strait();
    run(s.world, MINUTE);
    const rng = new Rng(7);
    addGoods(s.hq.stock, Good.log, 80);
    addGoods(s.hq.stock, Good.stone, 80);
    const mark = markLedger(s.world);
    let {west} = s;
    for (let round = 0; round < 60; round++) {
      const x = s.p0 + 4 + rng.int(36);
      const y = s.p0 + 20 + rng.int(20);
      const view = {map: s.world.map, buildings: s.world.buildings.values()};
      if (!placementProblem(view, 0, B.charcoalKiln, x, y)) {
        placeBuilding(s.world, B.charcoalKiln, 0, x, y, {});
      }
      if (round % 13 === 5) destroyBuilding(s.world, west);
      if (round % 13 === 8) {
        west = placeBuilding(s.world, B.harbour, 0, s.p0 + 34, s.p0 + 8, {
          built: true,
        });
      }
      if (round % 7 === 3) s.east.paused = !s.east.paused;
      watch(s.world, 100, () => {});
      clean(s.world);
    }
    expect(checkLedger(s.world, mark)).toEqual([]);
  });
});
