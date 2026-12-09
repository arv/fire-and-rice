/**
 * A carrier has two hands' worth: with one free after its haul, it takes
 * another errand on the same walk, of any good, where that saves walking
 * (logisticsMatch.ts secondFor). It fetches at both doors, then brings to
 * both, the nearer first, and nothing is lost or counted twice on the way.
 */
import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {debugOverlay} from '../debug/overlay.ts';
import {spawnSettlers, village, type Village} from '../debug/scenario.ts';
import {seatCounters} from '../debug/stalls.ts';
import {goodCount} from '../defs/goods.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import {playMin} from '../map.ts';
import {bareWorld} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  isLaden,
  killUnit,
  placeBuilding,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {idleSinceSlice} from './logistics.ts';
import {jobsSlice, secondsSlice, TO_DEST} from './logisticsJobs.ts';
import {checkLedger, countGoods, markLedger} from './logisticsLedger.ts';
import {getSlice} from './system.ts';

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

/** One carrier, an empty store, a log at a woodcutter's door and a stone at
 * a quarry's beside it, and a kiln's site further on that wants both. */
function twoDoors(): Village & {site: Building; hut: Building; pit: Building} {
  const v = village(1);
  v.hq.stock = {};
  const hut = built(v, BuildingTypeId.woodcutter, -8, 1);
  hut.paused = true;
  hut.outputs = {[GoodId.log]: 1};
  const pit = built(v, BuildingTypeId.quarry, -8, 5);
  pit.paused = true;
  pit.outputs = {[GoodId.stone]: 1};
  const site = placeBuilding(
    v.world,
    BuildingTypeId.charcoalKiln,
    0,
    v.at.x - 14,
    v.at.y + 3,
  );
  return {...v, site, hut, pit};
}

function carrierOf(world: World): Unit {
  return [...world.units.values()][0]!;
}

function runUntil(world: World, limit: number, done: () => boolean): void {
  for (let t = 0; t < limit; t++) {
    if (done()) return;
    tickWorld(world, []);
  }
  throw new Error(`not done after ${limit} ticks`);
}

function sound(world: World, mark: ReturnType<typeof markLedger>): void {
  expect(checkInvariants(world).violations).toEqual([]);
  expect(checkLedger(world, mark)).toEqual([]);
}

describe('two errands on one walk', () => {
  it('fetches a log and a stone from two doors and brings both', () => {
    const {world, site} = twoDoors();
    const mark = markLedger(world);
    const unit = carrierOf(world);
    const seconds = getSlice(world, secondsSlice);
    runUntil(world, 200, () => seconds.has(unit.id));
    const legs = [
      getSlice(world, jobsSlice).get(unit.id)!,
      seconds.get(unit.id)!,
    ];
    expect(legs.map(l => l.good).sort((a, b) => a - b)).toEqual([
      GoodId.log,
      GoodId.stone,
    ]);
    // Both in hand together, one of each.
    runUntil(world, 2000, () => unit.carryCount + unit.secondCount === 2);
    expect([unit.carryGood, unit.secondGood].sort((a, b) => a - b)).toEqual([
      GoodId.log,
      GoodId.stone,
    ]);
    sound(world, mark);
    runUntil(
      world,
      3000,
      () =>
        goodCount(site.spent, GoodId.log) + goodCount(site.inputs, GoodId.log) >
          0 &&
        goodCount(site.spent, GoodId.stone) +
          goodCount(site.inputs, GoodId.stone) >
          0,
    );
    expect(unit.carryCount + unit.secondCount).toBe(0);
    sound(world, mark);
  });

  it('a carrier killed with both loses both, and nothing else', () => {
    const {world} = twoDoors();
    const mark = markLedger(world);
    const unit = carrierOf(world);
    runUntil(world, 2000, () => unit.carryCount + unit.secondCount === 2);
    killUnit(world, unit);
    for (let t = 0; t < 40; t++) tickWorld(world, []);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(0);
    expect(goodCount(countGoods(world), GoodId.stone)).toBe(0);
    sound(world, mark);
  });

  it('keeps the other good when the place it was for falls, and stores it', () => {
    const v = twoDoors();
    const {world, site} = v;
    const mark = markLedger(world);
    const unit = carrierOf(world);
    runUntil(
      world,
      2000,
      () =>
        unit.carryCount + unit.secondCount === 2 &&
        getSlice(world, jobsSlice).get(unit.id)?.phase === TO_DEST,
    );
    destroyBuilding(world, site);
    for (let t = 0; t < 3000; t++) tickWorld(world, []);
    sound(world, mark);
    // Nobody wants them now: both went to the store.
    expect(goodCount(v.hq.stock, GoodId.log)).toBe(1);
    expect(goodCount(v.hq.stock, GoodId.stone)).toBe(1);
    expect(unit.carryCount + unit.secondCount).toBe(0);
  });

  it('a carrier killed with only the second good loses it', () => {
    const {world, hut} = twoDoors();
    const unit = carrierOf(world);
    // Its haul delivered and the other good left over, with no errand yet.
    hut.outputs = {};
    [unit.secondGood, unit.secondCount] = [GoodId.log, 1];
    const mark = markLedger(world);
    killUnit(world, unit);
    for (let t = 0; t < 40; t++) tickWorld(world, []);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(0);
    sound(world, mark);
  });

  it('a carrier killed with a tool as its second good saves the tool', () => {
    const {world, hut} = twoDoors();
    const unit = carrierOf(world);
    hut.outputs = {};
    [unit.secondGood, unit.secondCount] = [GoodId.axe, 1];
    const axes = goodCount(countGoods(world), GoodId.axe);
    killUnit(world, unit);
    for (let t = 0; t < 40; t++) tickWorld(world, []);
    // Taken back to a store, as one in the hand that has its errand is.
    expect(goodCount(countGoods(world), GoodId.axe)).toBe(axes);
  });

  it('a carrier with only the second good in hand is not idle', () => {
    // The second seat: its matching (every MATCH_INTERVAL ticks, by seat)
    // does not fall on the tick the idle are counted.
    const world = bareWorld(2);
    const at = playMin(world.map) + 32;
    placeBuilding(world, BuildingTypeId.headquarters, 1, at, at, {built: true});
    spawnSettlers(world, 1, at + 1, at + 5, 1);
    const unit = carrierOf(world);
    tickWorld(world, []);
    while (world.tick % TICKS_PER_SECOND !== 0) tickWorld(world, []);
    // Its errand gone after it fetched, the good left over in the other hand.
    [unit.secondGood, unit.secondCount] = [GoodId.log, 1];
    tickWorld(world, []);
    expect(isLaden(unit)).toBe(true);
    expect(getSlice(world, idleSinceSlice).has(unit.id)).toBe(false);
    // Nor do the stall watch and the debug overlay count it idle.
    expect(seatCounters(world, unit.owner).idleCarriers).toBe(0);
    const overlay = debugOverlay(world, unit.owner).lines.join('\n');
    expect(overlay).toContain('idle carriers 0');
    // It is counted with goods in hand, errand or not.
    expect(overlay).toContain('1 with goods in hand');
  });

  it('books a place with room for one log for one of two in hand', () => {
    const {world, site, hq} = twoDoors();
    site.needs = {[GoodId.log]: 1};
    const unit = carrierOf(world);
    // Two logs in hand and no errand: both look for a home at once.
    [unit.carryGood, unit.carryCount] = [GoodId.log, 1];
    [unit.secondGood, unit.secondCount] = [GoodId.log, 1];
    tickWorld(world, []);
    expect(checkInvariants(world).violations).toEqual([]);
    const legs = [
      getSlice(world, jobsSlice).get(unit.id),
      getSlice(world, secondsSlice).get(unit.id),
    ];
    expect(legs.map(l => l?.to).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      [site.id, hq.id].sort((a, b) => a - b),
    );
  });
});
