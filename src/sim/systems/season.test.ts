import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {BUILD_TICKS_PER_MATERIAL, SPOIL_TICKS} from '../defs/economy.ts';
import {goodCount} from '../defs/goods.ts';
import {PACK_HORSES_PER_STABLE} from '../defs/logistics.ts';
import {
  PADDY_LOADS,
  PADDY_PLANT_TICKS,
  PADDY_REAP_TICKS,
  SEASON_TICKS,
  TYPHOON_LOSS_IRRIGATED,
  TYPHOON_RADIUS,
  TYPHOON_WARNING_TICKS,
  YEAR_TICKS,
} from '../defs/seasons.ts';
import {unitDef} from '../defs/units.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Crop from '../ids/cropStageEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as UpgradeId from '../ids/upgradeIdEnum.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {bookings, jobsSlice, reserved} from './logisticsJobs.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {isWalking, walkTo} from './movement.ts';
import {strikeFields} from './productionPaddy.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';
import {weatherOf, weatherSlice} from './weather.ts';

const SUMMER = SEASON_TICKS;
const AUTUMN = 2 * SEASON_TICKS;
const WINTER = 3 * SEASON_TICKS;

function built(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

function man(world: World, b: Building): Unit {
  const door = doorTile(footprintOf(b), b.facing);
  const unit = spawnUnit(
    world,
    UnitTypeId.settler,
    0,
    door.x + 0.5,
    door.y + 0.5,
  );
  takeUpPost(world, unit, b);
  return unit;
}

function mannedPaddy(v: Village, dx = 8, dy = 6): Building {
  const paddy = built(v, BuildingTypeId.ricePaddy, dx, dy);
  man(v.world, paddy);
  return paddy;
}

/** The headquarters would recruit settlers for its rice, who would then
 * carry off what a test has left at a door. */
function recruitNobody(v: Village): void {
  v.hq.paused = true;
}

/** A village that has got to `tick` without anything of note happening. */
function skipTo(world: World, tick: number): void {
  world.tick = tick;
}

describe('the paddy year', () => {
  it('plants a field manned in spring, and ripens it in autumn', () => {
    const v = village(0);
    const paddy = mannedPaddy(v);
    run(v.world, PADDY_PLANT_TICKS + 2);
    expect(paddy.crop).toBe(Crop.growing);
    expect(paddy.cropLoads).toBe(PADDY_LOADS);

    skipTo(v.world, AUTUMN);
    run(v.world, 1);
    expect(paddy.crop).toBe(Crop.ripe);
  });

  it('leaves a field manned after spring until next spring', () => {
    const v = village(0);
    skipTo(v.world, SUMMER);
    const paddy = mannedPaddy(v);
    run(v.world, PADDY_PLANT_TICKS + 2);
    expect(paddy.crop).toBe(Crop.fallow);
    skipTo(v.world, AUTUMN);
    run(v.world, PADDY_REAP_TICKS);
    expect(goodCount(paddy.outputs, GoodId.rice)).toBe(0);

    skipTo(v.world, YEAR_TICKS);
    run(v.world, PADDY_PLANT_TICKS + 2);
    expect(paddy.crop).toBe(Crop.growing);
  });

  it('reaps the whole year onto the door stack, past the output cap', () => {
    const v = village(0);
    recruitNobody(v);
    const paddy = mannedPaddy(v);
    const mark = markLedger(v.world);
    run(v.world, PADDY_PLANT_TICKS + 2);
    skipTo(v.world, AUTUMN);
    run(v.world, PADDY_REAP_TICKS / 2);
    const half = goodCount(paddy.outputs, GoodId.rice);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(PADDY_LOADS);
    run(v.world, PADDY_REAP_TICKS / 2 + 20);
    expect(paddy.outputs).toEqual({
      [GoodId.rice]: PADDY_LOADS,
      [GoodId.straw]: PADDY_LOADS,
    });
    expect(paddy.crop).toBe(Crop.fallow);
    expect(paddy.cropLoads).toBe(0);
    expect(checkLedger(v.world, mark)).toEqual([]);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });

  it('loses what has not been reaped when winter comes', () => {
    const v = village(0);
    const paddy = built(v, BuildingTypeId.ricePaddy, 8, 6);
    paddy.crop = Crop.ripe;
    paddy.cropLoads = 5;
    skipTo(v.world, WINTER);
    run(v.world, 1);
    expect(paddy.crop).toBe(Crop.fallow);
    expect(paddy.cropLoads).toBe(0);
  });

  it('announces the seasons', () => {
    const v = village(0);
    skipTo(v.world, AUTUMN - 1);
    run(v.world, 2);
    expect(v.world.pendingEvents).toContainEqual({
      kind: Event.seasonChanged,
      playerId: -1,
      season: 2,
    });
  });
});

describe('weather', () => {
  it('announces each typhoon half a minute ahead', () => {
    const v = village(0);
    skipTo(v.world, SUMMER);
    const warned: number[] = [];
    let struck = 0;
    for (let t = 0; t < SEASON_TICKS; t++) {
      tickWorld(v.world, []);
      for (const event of v.world.pendingEvents.splice(0)) {
        if (event.kind !== Event.typhoonWarning) continue;
        warned.push(event.atTick);
        expect(event.atTick - (v.world.tick - 1)).toBe(TYPHOON_WARNING_TICKS);
        expect(weatherOf(v.world).typhoon?.atTick).toBe(event.atTick);
      }
      const storm = weatherOf(v.world).typhoon;
      if (storm && v.world.tick - 1 === storm.atTick) struck++;
    }
    expect(warned.length).toBeGreaterThanOrEqual(1);
    expect(warned.length).toBeLessThanOrEqual(2);
    expect(struck).toBe(warned.length);
    expect(getSlice(v.world, weatherSlice).typhoons).toEqual([]);
  });

  it('places two typhoons that both get their full warning', () => {
    let two = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const v = village(0, 64, seed);
      skipTo(v.world, SUMMER);
      run(v.world, 1);
      const [a, b] = getSlice(v.world, weatherSlice).typhoons;
      if (!a || !b) continue;
      two++;
      expect(b.atTick - TYPHOON_WARNING_TICKS).toBeGreaterThan(a.atTick);
      expect(b.atTick).toBeLessThan(AUTUMN);
    }
    expect(two).toBeGreaterThan(5);
  });

  it('rains on some summer days and never outside summer', () => {
    const v = village(0);
    let wet = 0;
    for (let t = 0; t < YEAR_TICKS; t++) {
      tickWorld(v.world, []);
      if (!weatherOf(v.world).rain) continue;
      wet++;
      expect(Math.floor((v.world.tick - 1) / SEASON_TICKS)).toBe(1);
    }
    expect(wet).toBeGreaterThan(0);
    expect(wet).toBeLessThan(SEASON_TICKS);
  });

  it('takes half the crop of the fields under a typhoon', () => {
    const v = village(0);
    const near = built(v, BuildingTypeId.ricePaddy, 8, 6);
    const far = built(v, BuildingTypeId.ricePaddy, -TYPHOON_RADIUS - 4, 12);
    for (const paddy of [near, far]) {
      paddy.crop = Crop.growing;
      paddy.cropLoads = PADDY_LOADS;
    }
    strikeFields(v.world, near.x + 1, near.y + 1, TYPHOON_RADIUS);
    expect(near.cropLoads).toBe(PADDY_LOADS / 2);
    expect(far.cropLoads).toBe(PADDY_LOADS);
  });
});

describe('a fertilised paddy', () => {
  /** A field sown in spring, with this much ash there when it ripens. */
  function ripened(ash: number, better: (paddy: Building) => void = () => {}) {
    const v = village(0);
    const paddy = mannedPaddy(v);
    paddy.upgrades = [UpgradeId.fertilising];
    better(paddy);
    run(v.world, PADDY_PLANT_TICKS + 2);
    const sown = paddy.cropLoads;
    paddy.inputs = ash > 0 ? {[GoodId.ash]: ash} : {};
    const mark = markLedger(v.world);
    skipTo(v.world, AUTUMN);
    run(v.world, 1);
    expect(checkLedger(v.world, mark)).toEqual([]);
    return {paddy, sown};
  }

  it('uses a year’s ash as the crop ripens, for a quarter more', () => {
    const {paddy, sown} = ripened(2);
    expect(sown).toBe(PADDY_LOADS);
    expect(paddy.crop).toBe(Crop.ripe);
    expect(paddy.cropLoads).toBe(PADDY_LOADS * 1.25);
    expect(goodCount(paddy.inputs, GoodId.ash)).toBe(0);
  });

  it('goes without for the year with less, and keeps what it has', () => {
    for (const ash of [0, 1]) {
      const {paddy} = ripened(ash);
      expect(paddy.cropLoads).toBe(PADDY_LOADS);
      expect(goodCount(paddy.inputs, GoodId.ash)).toBe(ash);
    }
  });

  it('multiplies with the survey and the weir', () => {
    const {paddy, sown} = ripened(2, p => {
      p.surveyed = true;
      p.upgrades = [UpgradeId.irrigationWeir, UpgradeId.fertilising];
    });
    expect(sown).toBe(Math.round(PADDY_LOADS * 1.25 * 1.5));
    expect(paddy.cropLoads).toBe(Math.round(sown * 1.25));
  });

  it('uses no ash in a year with nothing growing', () => {
    const v = village(0);
    const paddy = built(v, BuildingTypeId.ricePaddy, 8, 6);
    paddy.upgrades = [UpgradeId.fertilising];
    paddy.inputs = {[GoodId.ash]: 2};
    skipTo(v.world, AUTUMN);
    run(v.world, 1);
    expect(goodCount(paddy.inputs, GoodId.ash)).toBe(2);
  });

  it('has carriers bring it a year’s ash and no more', () => {
    const v = village(8);
    v.hq.stock = {...v.hq.stock, [GoodId.ash]: 5};
    const fertilised = mannedPaddy(v);
    fertilised.upgrades = [UpgradeId.fertilising];
    const plain = mannedPaddy(v, 8, -8);
    const mark = markLedger(v.world);
    run(v.world, 20 * 90);
    expect(goodCount(fertilised.inputs, GoodId.ash)).toBe(2);
    expect(goodCount(plain.inputs, GoodId.ash)).toBe(0);
    expect(goodCount(v.hq.stock, GoodId.ash)).toBe(3);
    expect(checkLedger(v.world, mark)).toEqual([]);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});

describe('a bettered paddy', () => {
  function sown(better: (paddy: Building) => void): Building {
    const v = village(0);
    const paddy = mannedPaddy(v);
    better(paddy);
    run(v.world, PADDY_PLANT_TICKS + 2);
    return paddy;
  }

  it('gives a quarter more once surveyed, and half more with a weir', () => {
    expect(sown(p => (p.surveyed = true)).cropLoads).toBe(PADDY_LOADS * 1.25);
    expect(sown(p => (p.upgrades = [UpgradeId.irrigationWeir])).cropLoads).toBe(
      PADDY_LOADS * 1.5,
    );
    const both = sown(p => {
      p.surveyed = true;
      p.upgrades = [UpgradeId.irrigationWeir];
    });
    expect(both.cropLoads).toBe(Math.round(PADDY_LOADS * 1.25 * 1.5));
  });

  it('loses less to a typhoon with a weir', () => {
    const v = village(0);
    const paddy = built(v, BuildingTypeId.ricePaddy, 8, 6);
    paddy.crop = Crop.growing;
    paddy.cropLoads = 20;
    paddy.upgrades = [UpgradeId.irrigationWeir];
    strikeFields(v.world, paddy.x + 1, paddy.y + 1, TYPHOON_RADIUS);
    expect(paddy.cropLoads).toBe(Math.round(20 * (1 - TYPHOON_LOSS_IRRIGATED)));
  });
});

describe('spoilage', () => {
  it('throws out food left at a door for two minutes, and only food', () => {
    const v = village(0);
    recruitNobody(v);
    const fishery = built(v, BuildingTypeId.fishery, 8, 6);
    fishery.outputs = {[GoodId.fish]: 3, [GoodId.log]: 2};
    v.hq.stock[GoodId.rice] = 5;
    const mark = markLedger(v.world);
    run(v.world, SPOIL_TICKS - 20);
    expect(fishery.outputs[GoodId.fish]).toBe(3);
    expect(fishery.spoilTick).toBeGreaterThan(0);
    run(v.world, 60);
    expect(fishery.outputs).toEqual({[GoodId.log]: 2});
    expect(fishery.spoilTick).toBe(-1);
    // A store keeps what it holds.
    expect(v.hq.stock[GoodId.rice]).toBe(5);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('ages each load from when it was put out', () => {
    const v = village(0);
    recruitNobody(v);
    const fishery = built(v, BuildingTypeId.fishery, 8, 6);
    fishery.outputs = {[GoodId.fish]: 1};
    run(v.world, SPOIL_TICKS / 2);
    fishery.outputs[GoodId.fish] = 3;
    run(v.world, SPOIL_TICKS / 2 + 20);
    expect(fishery.outputs[GoodId.fish]).toBe(2);
  });

  it('does not take a load a carrier is coming for', () => {
    const v = village(4);
    const fishery = built(v, BuildingTypeId.fishery, 20, 20);
    run(v.world, 1);
    fishery.outputs = {[GoodId.fish]: 2};
    run(v.world, 10);
    const booked = reserved(bookings(v.world), fishery.id, GoodId.fish);
    expect(booked).toBe(2);
    // Make them stale while the carriers are still on the way.
    skipTo(v.world, v.world.tick + SPOIL_TICKS);
    run(v.world, 25);
    expect(fishery.outputs[GoodId.fish]).toBe(2);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});

describe('winter', () => {
  function walked(tick: number): number {
    const v = village(0);
    skipTo(v.world, tick);
    const x = v.at.x - 10;
    const y = v.at.y + 12;
    const unit = spawnUnit(v.world, UnitTypeId.settler, 0, x + 0.5, y + 0.5);
    walkTo(v.world, unit, x + 20, y);
    unit.order = 1;
    run(v.world, 60);
    expect(isWalking(unit)).toBe(true);
    return unit.x - (x + 0.5);
  }

  it('slows carriers by 30%', () => {
    expect(walked(WINTER + 1) / walked(1)).toBeCloseTo(0.7, 2);
  });

  it('slows building by 30%', () => {
    const done = (tick: number): number => {
      const v = village(0);
      skipTo(v.world, tick);
      const site = placeBuilding(
        v.world,
        BuildingTypeId.woodcutter,
        0,
        v.at.x + 8,
        v.at.y + 6,
      );
      site.needs = {};
      const builder = man(v.world, site);
      builder.homeId = site.id;
      run(v.world, BUILD_TICKS_PER_MATERIAL);
      return site.buildTicks;
    };
    expect(done(WINTER + 1) / done(1)).toBeCloseTo(0.7, 1);
  });
});

describe('pack horses', () => {
  it('carry three at a time, taking the nearest load', () => {
    const v = village(0);
    const near = built(v, BuildingTypeId.woodcutter, 6, 6);
    const far = built(v, BuildingTypeId.woodcutter, 24, 20);
    near.paused = far.paused = true;
    near.outputs = {[GoodId.log]: 6};
    far.outputs = {[GoodId.log]: 6};
    const horse = spawnUnit(
      v.world,
      UnitTypeId.packHorse,
      0,
      v.at.x + 1.5,
      v.at.y + 5.5,
    );
    run(v.world, 6);
    const job = getSlice(v.world, jobsSlice).get(horse.id);
    expect(job?.from).toBe(near.id);
    expect(job?.count).toBe(unitDef(UnitTypeId.packHorse).carry);
    const before = goodCount(v.hq.stock, GoodId.log);
    for (let t = 0; t < 2000; t++) {
      tickWorld(v.world, []);
      if (t % 50 === 0) {
        expect(checkInvariants(v.world).violations).toEqual([]);
      }
    }
    expect(goodCount(v.hq.stock, GoodId.log)).toBe(before + 12);
  });

  it('pass a lone good by for a full load a little farther on', () => {
    const v = village(0);
    const near = built(v, BuildingTypeId.woodcutter, 6, 6);
    const next = built(v, BuildingTypeId.woodcutter, 10, 6);
    near.paused = next.paused = true;
    near.outputs = {[GoodId.fish]: 1};
    next.outputs = {[GoodId.fish]: 3};
    const at = {x: v.at.x + 1.5, y: v.at.y + 5.5};
    const horse = spawnUnit(v.world, UnitTypeId.packHorse, 0, at.x, at.y);
    run(v.world, 6);
    expect(getSlice(v.world, jobsSlice).get(horse.id)?.from).toBe(next.id);
  });

  it('never take up a trade', () => {
    const v = village(0);
    built(v, BuildingTypeId.woodcutter, 6, 6);
    const horse = spawnUnit(
      v.world,
      UnitTypeId.packHorse,
      0,
      v.at.x + 1.5,
      v.at.y + 5.5,
    );
    run(v.world, 40);
    expect(getSlice(v.world, jobsSlice).has(horse.id)).toBe(false);
  });

  it('walk out of a stable until it has its share, then horses are goods', () => {
    const v = village(0);
    const stable = built(v, BuildingTypeId.stable, 8, 6);
    man(v.world, stable);
    const mark = markLedger(v.world);
    const horses = (): number =>
      [...v.world.units.values()].filter(u => u.kind === UnitTypeId.packHorse)
        .length;
    for (let made = 0; made <= PACK_HORSES_PER_STABLE; made++) {
      stable.inputs = {[GoodId.straw]: 4};
      stable.progress = 0;
      // The cycle's last tick.
      run(v.world, 1);
      stable.progress = stable.cycleTicks - 1;
      run(v.world, 1);
    }
    expect(horses()).toBe(PACK_HORSES_PER_STABLE);
    expect(goodCount(stable.outputs, GoodId.horse)).toBe(1);
    // The straw handed in above was put there by hand.
    mark.goods[GoodId.straw] = 4 * (PACK_HORSES_PER_STABLE + 1);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });
});

describe('the granary', () => {
  it('takes the food from a door nearer to it than the headquarters', () => {
    const v = village(6);
    const granary = built(v, BuildingTypeId.granary, 24, 20);
    const fishery = built(v, BuildingTypeId.fishery, 24, 14);
    fishery.paused = true;
    fishery.outputs = {[GoodId.fish]: 4};
    run(v.world, 1500);
    expect(granary.stock[GoodId.fish]).toBe(4);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});
