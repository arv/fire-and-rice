/**
 * Stipends in the distribution order for rice (hand-off section 3): a
 * seat's stores keep back the rice its soldiers' stipends need until the
 * next harvest from every consumer the order puts below stipends, and only
 * from those (logisticsMatch.ts holdForStipends, stipendArrears.ts).
 */
import {describe, expect, it} from 'vitest';
import {village, type Village} from '../debug/scenario.ts';
import {CONSUMER_IDS} from '../defs/economy.ts';
import {YEAR_TICKS} from '../defs/seasons.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building} from '../world.ts';
import {populationOf} from './population.ts';
import {stipendHold} from './stipendArrears.ts';

/** A headquarters with no rice, that recruits and so asks for some; a
 * granary beside it with `rice`; and four ashigaru of a seat under
 * `policy`. */
function hungry(
  policy: typeof PolicyId.warriorClass | typeof PolicyId.warriorFarmers,
  rice: number,
): Village & {granary: Building} {
  const v = village(6);
  v.hq.stock = {};
  const granary = placeBuilding(
    v.world,
    BuildingTypeId.granary,
    0,
    v.at.x + 6,
    v.at.y,
    {built: true},
  );
  granary.stock = {[GoodId.rice]: rice};
  v.world.players[0]!.warriorPolicy = policy;
  for (let i = 0; i < 4; i++) {
    spawnUnit(v.world, UnitTypeId.ashigaru, 0, v.at.x - 4 + i, v.at.y + 8);
  }
  return {...v, granary};
}

/** The rice the headquarters has had brought, after a while. */
function broughtToHeadquarters(v: Village, ticks = 400): number {
  let n = 0;
  for (let t = 0; t < ticks; t++) {
    tickWorld(v.world, []);
    n = Math.max(
      n,
      (v.hq.stock[GoodId.rice] ?? 0) + (v.hq.inputs[GoodId.rice] ?? 0),
    );
  }
  return n;
}

/** Settlers the seat has recruited, after a while. */
function recruited(v: Village, ticks = 900): number {
  const before = populationOf(v.world, 0);
  for (let t = 0; t < ticks; t++) tickWorld(v.world, []);
  return populationOf(v.world, 0) - before;
}

describe('stipends in the order for rice', () => {
  it('holds what a warrior class will pay until the harvest', () => {
    const v = hungry(PolicyId.warriorClass, 0);
    const hold = stipendHold(v.world, 0);
    expect(hold).toBeGreaterThan(0);
    // At the start of spring the harvest is two seasons off; as one comes
    // in, the next is a year off.
    v.world.tick = YEAR_TICKS / 2;
    expect(stipendHold(v.world, 0)).toBeGreaterThan(hold);
  });

  it('holds nothing where no soldier draws a stipend', () => {
    const v = hungry(PolicyId.warriorFarmers, 0);
    expect(stipendHold(v.world, 0)).toBe(0);
  });

  it('keeps the held rice from recruiting, which ranks below stipends', () => {
    const v = hungry(PolicyId.warriorClass, 0);
    v.granary.stock = {[GoodId.rice]: stipendHold(v.world, 0)};
    expect(broughtToHeadquarters(v)).toBe(0);
  });

  it('lets recruiting have rice over what is held', () => {
    const v = hungry(PolicyId.warriorClass, 0);
    v.granary.stock = {[GoodId.rice]: stipendHold(v.world, 0) + 10};
    expect(broughtToHeadquarters(v)).toBeGreaterThan(0);
  });

  it('holds nothing back from recruiting a warrior-farmer', () => {
    const v = hungry(PolicyId.warriorFarmers, 8);
    expect(broughtToHeadquarters(v)).toBeGreaterThan(0);
  });

  it('keeps the headquarters from recruiting with held rice on its own shelves', () => {
    const v = hungry(PolicyId.warriorClass, 0);
    v.hq.stock = {[GoodId.rice]: stipendHold(v.world, 0)};
    expect(recruited(v)).toBe(0);
    const w = hungry(PolicyId.warriorFarmers, 0);
    w.hq.stock = {[GoodId.rice]: 8};
    expect(recruited(w)).toBeGreaterThan(0);
  });

  it('holds a harvest at the paddy door from a castle, and still carries it in', () => {
    const v = hungry(PolicyId.warriorClass, 0);
    const paddy = placeBuilding(
      v.world,
      BuildingTypeId.ricePaddy,
      0,
      v.at.x - 10,
      v.at.y - 6,
      {built: true},
    );
    paddy.outputs = {[GoodId.rice]: stipendHold(v.world, 0)};
    // A castle recruits from rice carried to it: it asks as recruiting.
    const castle = placeBuilding(
      v.world,
      BuildingTypeId.castle,
      0,
      v.at.x - 16,
      v.at.y - 2,
      {built: true},
    );
    let brought = 0;
    for (let t = 0; t < 1200; t++) {
      tickWorld(v.world, []);
      brought = Math.max(brought, castle.inputs[GoodId.rice] ?? 0);
    }
    expect(brought).toBe(0);
    const stored = [v.hq, v.granary].reduce(
      (n, b) => n + (b.stock[GoodId.rice] ?? 0),
      0,
    );
    expect(stored).toBeGreaterThan(0);
  });

  it('gives it to recruiting once the order puts recruiting first', () => {
    const v = hungry(PolicyId.warriorClass, 0);
    v.granary.stock = {[GoodId.rice]: stipendHold(v.world, 0)};
    const order = [
      Consumer.recruitment,
      ...CONSUMER_IDS.filter(c => c !== Consumer.recruitment),
    ];
    tickWorld(v.world, [
      {
        playerId: 0,
        cmd: {kind: K.setDistribution, good: GoodId.rice, order},
      },
    ]);
    expect(broughtToHeadquarters(v)).toBeGreaterThan(0);
  });
});
