/** Tier III's economy: tea and its ceremony, saltpetre, powder and muskets. */
import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {MUSKET_AMMO} from '../defs/combat.ts';
import {addGoods, goodCount} from '../defs/goods.ts';
import {
  IMPORT_TICKS,
  SALTPETRE_PER_POWDER_MILL,
  SALTPETRE_PRICE,
} from '../defs/market.ts';
import {STIPEND_SHARES} from '../defs/policies.ts';
import {
  PRESTIGE_PER_CEREMONY,
  PRESTIGE_PER_RANK4_SAMURAI,
} from '../defs/prestige.ts';
import {
  SEASON_TICKS,
  TEA_PER_PICK,
  TEA_PER_YEAR,
  TEA_PICK_TICKS,
  YEAR_TICKS,
} from '../defs/seasons.ts';
import {unitDef} from '../defs/units.ts';
import {hashWorld} from '../hash.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as C from '../ids/consumerIdEnum.ts';
import * as Crop from '../ids/cropStageEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building, type Unit} from '../world.ts';
import {enterGarrison} from './garrisons.ts';
import {saltpetreShort, saltpetreTenths} from './harbour.ts';
import {checkLedger, countGoods, markLedger} from './logisticsLedger.ts';
import {promote} from './ranks.ts';
import {stipendSlice} from './stipendArrears.ts';
import {getSlice} from './system.ts';

const MINUTE = 20 * 60;

function put(v: Village, type: BuildingTypeId, dx: number, dy = 0): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

function stocked(v: Village, goods: [number, number][]): void {
  for (const [good, n] of goods) {
    addGoods(v.hq.stock, good as Parameters<typeof addGoods>[1], n);
  }
}

/** Of a good, all there is anywhere. */
function total(v: Village, good: Parameters<typeof goodCount>[1]): number {
  return goodCount(countGoods(v.world), good);
}

describe('a tea plantation', () => {
  function plantation(v: Village): Building {
    return put(v, B.teaPlantation, 7);
  }

  it('gives one pick in spring and one in summer, and no more', () => {
    const v = village();
    plantation(v);
    const mark = markLedger(v.world);
    run(v.world, SEASON_TICKS - 1);
    expect(total(v, Good.tea)).toBe(TEA_PER_PICK);
    run(v.world, SEASON_TICKS);
    expect(total(v, Good.tea)).toBe(TEA_PER_YEAR);
    run(v.world, 2 * SEASON_TICKS);
    expect(total(v, Good.tea)).toBe(TEA_PER_YEAR);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('picks again the next year', () => {
    const v = village();
    plantation(v);
    run(v.world, YEAR_TICKS + SEASON_TICKS - 1);
    expect(total(v, Good.tea)).toBe(TEA_PER_YEAR + TEA_PER_PICK);
  });

  it('loses what is left on the bushes when the season ends', () => {
    const v = village();
    const p = plantation(v);
    p.paused = true;
    // Resumed with less than a whole pick's work left in spring.
    run(v.world, SEASON_TICKS - TEA_PICK_TICKS / 2);
    p.paused = false;
    run(v.world, TEA_PICK_TICKS / 2 - 1);
    const picked = total(v, Good.tea);
    expect(picked).toBeLessThan(TEA_PER_PICK);
    expect(p.cropLoads).toBe(TEA_PER_PICK - picked);
    // Summer's leaves are a fresh pick: spring's are not added to them.
    run(v.world, 2);
    expect(p.crop).toBe(Crop.ripe);
    expect(p.cropLoads).toBe(TEA_PER_PICK);
  });

  it('gives a plantation manned late in a season that pick', () => {
    const v = village();
    const p = plantation(v);
    p.paused = true;
    run(v.world, SEASON_TICKS + MINUTE);
    p.paused = false;
    run(v.world, 2 * MINUTE);
    expect(total(v, Good.tea)).toBe(TEA_PER_PICK);
  });
});

describe('a tea ceremony', () => {
  function samurai(v: Village, at: Building, rank: number): Unit {
    const u = spawnUnit(v.world, U.samurai, 0, at.x, at.y);
    for (let i = 0; i < rank; i++) promote(u);
    enterGarrison(v.world, u, at);
    return u;
  }

  function teaHouse(v: Village, tea: number): Building {
    const house = put(v, B.teaHouse, 7);
    house.inputs = {[Good.tea]: tea};
    return house;
  }

  /** Run until a ceremony has been held, and return its rank. */
  function ceremony(v: Village): number {
    for (let t = 0; t < 5 * MINUTE; t++) {
      tickWorld(v.world, []);
      const news = v.world.pendingEvents.find(
        e => e.kind === Event.teaCeremony,
      );
      v.world.pendingEvents.length = 0;
      if (news?.kind === Event.teaCeremony) return news.rank;
    }
    throw new Error('no ceremony');
  }

  it('earns prestige with nobody to raise', () => {
    const v = village();
    const house = teaHouse(v, 1);
    expect(ceremony(v)).toBe(0);
    expect(v.world.players[0]!.prestige).toBe(PRESTIGE_PER_CEREMONY);
    expect(goodCount(house.inputs, Good.tea)).toBe(0);
  });

  it('raises a samurai from 2 to 3 and from 3 to 4, and no further', () => {
    const v = village();
    const fort = put(v, B.fort, -6, -8);
    const rider = samurai(v, fort, 2);
    teaHouse(v, 3);
    expect(ceremony(v)).toBe(3);
    expect(rider.rank).toBe(3);
    expect(ceremony(v)).toBe(4);
    expect(ceremony(v)).toBe(0);
    expect(rider.rank).toBe(4);
    expect(rider.maxHp).toBeCloseTo(unitDef(U.samurai).hp * 1.6);
    // Three ceremonies, and the samurai who reached rank 4 (victory.ts).
    expect(v.world.players[0]!.prestige).toBe(
      3 * PRESTIGE_PER_CEREMONY + PRESTIGE_PER_RANK4_SAMURAI,
    );
  });

  it('raises nobody while rice is owed, but earns its prestige', () => {
    const v = village();
    const rider = samurai(v, put(v, B.fort, -6, -8), 2);
    teaHouse(v, 1);
    // Owed more than any store holds, so it stays owed throughout.
    getSlice(v.world, stipendSlice).set(0, 1000 * STIPEND_SHARES);
    expect(ceremony(v)).toBe(0);
    expect(rider.rank).toBe(2);
    expect(v.world.players[0]!.prestige).toBe(PRESTIGE_PER_CEREMONY);
  });

  it('goes to the nearest garrison with a samurai who can rise', () => {
    const v = village();
    // The near fort's samurai is too green to rise by tea.
    const near = samurai(v, put(v, B.fort, 10), 1);
    const far = samurai(v, put(v, B.fort, 22), 2);
    const farther = samurai(v, put(v, B.fort, -22), 2);
    teaHouse(v, 1);
    ceremony(v);
    expect([near.rank, far.rank, farther.rank]).toEqual([1, 3, 2]);
  });

  it('is supplied with tea by carriers', () => {
    const v = village();
    put(v, B.teaHouse, 7);
    stocked(v, [[Good.tea, 2]]);
    run(v.world, 5 * MINUTE);
    expect(v.world.players[0]!.prestige).toBe(2 * PRESTIGE_PER_CEREMONY);
  });
});

describe('a harbour', () => {
  it('buys nothing while no powder mill wants saltpetre', () => {
    const v = village();
    put(v, B.harbour, 7);
    stocked(v, [[Good.coin, 30]]);
    run(v.world, 3 * MINUTE);
    expect(goodCount(v.hq.stock, Good.coin)).toBe(30);
    expect(total(v, Good.saltpetre)).toBe(0);
  });

  /** A harbour and an idle powder mill, with 60 coin in store. */
  function importing(v: Village): Building {
    const harbour = put(v, B.harbour, 7);
    put(v, B.powderMill, -8, 6);
    stocked(v, [[Good.coin, 60]]);
    return harbour;
  }

  it('buys a few for each powder mill, at 3 coin each', () => {
    const v = village();
    importing(v);
    const mark = markLedger(v.world);
    run(v.world, 8 * MINUTE);
    expect(total(v, Good.saltpetre)).toBe(SALTPETRE_PER_POWDER_MILL);
    expect(saltpetreShort(v.world, 0)).toBe(0);
    expect(60 - total(v, Good.coin)).toBe(
      SALTPETRE_PER_POWDER_MILL * SALTPETRE_PRICE,
    );
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('pays 30% less under free markets, keeping the change', () => {
    expect(saltpetreTenths(0)).toBe(30);
    expect(saltpetreTenths(Policy.guilds)).toBe(30);
    expect(saltpetreTenths(Policy.freeMarkets)).toBe(21);
    const v = village();
    v.world.players[0]!.economyPolicy = Policy.freeMarkets;
    importing(v);
    run(v.world, 8 * MINUTE);
    // Four at 2.1 are 8.4 coin: 9 handed over, the rest held for the next.
    expect(total(v, Good.saltpetre)).toBe(SALTPETRE_PER_POWDER_MILL);
    expect(60 - total(v, Good.coin)).toBe(9);
  });

  it('says it waits for coin', () => {
    const v = village();
    const harbour = put(v, B.harbour, 7);
    put(v, B.powderMill, -8, 6);
    run(v.world, MINUTE + IMPORT_TICKS);
    expect(harbour.missing).toBe(Good.coin);
  });

  it('keeps what it has paid through a save', () => {
    const v = village();
    v.world.players[0]!.economyPolicy = Policy.freeMarkets;
    importing(v);
    run(v.world, MINUTE);
    const copy = deserializeWorld(serializeWorld(v.world));
    run(v.world, 4 * MINUTE);
    run(copy, 4 * MINUTE);
    expect(hashWorld(copy)).toBe(hashWorld(v.world));
  });
});

describe('gunpowder and muskets', () => {
  it('go from coin and sulfur to a musketeer with a full flask', () => {
    const v = village();
    v.world.players[0]!.tier = Tier.province;
    put(v, B.harbour, 7);
    put(v, B.powderMill, -8, 6);
    put(v, B.smithy, 0, -6);
    stocked(v, [
      [Good.coin, 30],
      [Good.sulfur, 8],
      [Good.charcoal, 20],
      [Good.pigIron, 10],
      [Good.hammer, 2],
    ]);
    const mark = markLedger(v.world);
    tickWorld(v.world, [
      {
        playerId: 0,
        cmd: {kind: K.assembleSoldier, buildingId: v.hq.id, unit: U.musketeer},
      },
    ]);
    run(v.world, 12 * MINUTE);
    const gunner = [...v.world.units.values()].find(
      u => u.kind === U.musketeer,
    );
    expect(gunner).toBeDefined();
    expect(total(v, Good.gunpowder)).toBeGreaterThan(0);
    // He fills up where powder is held, which the headquarters does.
    gunner!.x = v.at.x + 1.5;
    gunner!.y = v.at.y + 3.5;
    run(v.world, 40);
    expect(gunner!.ammo).toBe(MUSKET_AMMO);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('forges no matchlock before tier III', () => {
    const v = village();
    v.world.players[0]!.tier = Tier.domain;
    put(v, B.smithy, 0, -6);
    stocked(v, [
      [Good.charcoal, 6],
      [Good.pigIron, 6],
      [Good.hammer, 1],
    ]);
    v.world.players[0]!.smithy = [{good: Good.matchlock, keep: 2}];
    run(v.world, 5 * MINUTE);
    expect(total(v, Good.matchlock)).toBe(0);
  });

  it('gives pig iron to the matchlocks when their line is put first', () => {
    const v = village();
    v.world.players[0]!.tier = Tier.province;
    const forge = put(v, B.smithy, 0, -6);
    put(v, B.castle, 10, -10).upgrades = [];
    stocked(v, [
      [Good.hammer, 1],
      [Good.pigIron, 2],
      [Good.charcoal, 2],
    ]);
    v.world.players[0]!.smithy = [{good: Good.matchlock, keep: 1}];
    tickWorld(v.world, [
      {
        playerId: 0,
        cmd: {
          kind: K.setDistribution,
          good: Good.pigIron,
          order: [C.smithyMatchlocks, C.smithy],
        },
      },
    ]);
    run(v.world, 5 * MINUTE);
    expect(total(v, Good.matchlock)).toBe(1);
    expect(goodCount(forge.inputs, Good.pigIron)).toBe(0);
  });
});
