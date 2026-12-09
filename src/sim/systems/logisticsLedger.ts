/**
 * Where goods come from and go to. A good is always somewhere: in a store,
 * among a building's inputs, stacked at its door, in somebody's hands, or in
 * use as a worker's tool. The ledger counts what has been made and used up,
 * so that "what is there now" can be checked against "what there was, plus
 * what was made, less what was used up": the check that catches a leak.
 *
 * Whatever creates or destroys a good goes through produce() or consume().
 * Moving one needs neither.
 */
import {buildingDef} from '../defs/buildings.ts';
import {
  addGoods,
  goodCount,
  goodEntries,
  NO_GOOD,
  type GoodAmounts,
} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Pile from '../ids/pileIdEnum.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import {counts, record, type Infer} from '../schema.ts';
import {type Building, loadOf, type Unit, type World} from '../world.ts';
import {noteMade, noteUsed} from './history.ts';
import {heapsSlice} from './logisticsHeaps.ts';
import {
  deliveryPile,
  packLoad,
  trainsSlice,
  type Job,
} from './logisticsJobs.ts';
import {cargoSlice, putOnQuay} from './shippingState.ts';
import {defineSlice, getSlice} from './system.ts';

const LEDGER = record({
  produced: counts<GoodId>(),
  consumed: counts<GoodId>(),
});

export const ledgerSlice = defineSlice(
  'logistics.ledger',
  LEDGER,
  (): Infer<typeof LEDGER> => ({produced: {}, consumed: {}}),
);

export function produce(
  world: World,
  owner: Owner,
  good: GoodId,
  n: number,
): void {
  if (n <= 0) return;
  recover(world, good, n);
  noteMade(world, owner, good, n);
}

/** Goods that appear without anybody having made them (the share a
 * demolished building gives back, what a market buys): in the ledger, not
 * in the statistics, and not toward a mission's "made". */
export function recover(world: World, good: GoodId, n: number): void {
  if (n > 0) addGoods(getSlice(world, ledgerSlice).produced, good, n);
}

export function consume(
  world: World,
  owner: Owner,
  good: GoodId,
  n: number,
): void {
  if (n <= 0) return;
  addGoods(getSlice(world, ledgerSlice).consumed, good, n);
  noteUsed(world, owner, good, n);
}

/** A load of material becomes part of a site or an upgrade. */
export function buildIn(
  world: World,
  b: Building,
  good: GoodId,
  n: number,
): void {
  addGoods(b.needs, good, -n);
  addGoods(b.spent, good, n);
  consume(world, b.owner, good, n);
}

/** Everything in a building's four piles. */
function buildingPiles(b: Building): GoodAmounts[] {
  return [b.stock, b.inputs, b.outputs, b.quay];
}

/**
 * Hand goods over to a building at its door. False if it no longer wants
 * them, and whoever brought them keeps them. What reaches a site is part of
 * the site from then on: it shows as the site's cost less what it still
 * needs, and the ledger counts it as used.
 */
export function deliver(
  world: World,
  b: Building,
  job: Job,
  good: GoodId,
  n: number,
): boolean {
  switch (deliveryPile(b, job, good, n)) {
    case Pile.none:
      return false;
    case Pile.quay:
      // For a boat to take on.
      putOnQuay(world, b, {good, count: n, to: job.shipTo, dest: job.dest});
      break;
    case Pile.materials:
      // A site's, or for the upgrade going in, before the building's own use.
      buildIn(world, b, good, n);
      break;
    case Pile.stock:
      addGoods(b.stock, good, n);
      break;
    default:
      addGoods(b.inputs, good, n);
      if (b.status === Status.noInput && b.missing === good) stillShort(b);
  }
  return true;
}

/** A building waiting for the good just brought names the next its recipe
 * still lacks, or none: it no longer waits for that one, though it starts
 * work only on its next tick (production runs before logistics). A smithy
 * names what it lacks by its own lights (smithing.ts). */
function stillShort(b: Building): void {
  if (b.type === BuildingTypeId.smithy) return;
  const recipe = buildingDef(b.type).recipes.find(r => !r.gather);
  const short = goodEntries(recipe?.inputs ?? {}).find(
    ([good, need]) => goodCount(b.inputs, good) < need,
  );
  if (short) b.missing = short[0];
  else {
    b.status = Status.ok;
    b.missing = NO_GOOD;
  }
}

/** Write off what a unit has with it: its load and, in use, its tool, and
 * what a boat has aboard. (The tools of the dead are put back in store
 * first, staffing.ts.) */
export function loseUnitGoods(world: World, unit: Unit): void {
  const cargo = getSlice(world, cargoSlice).get(unit.id);
  for (const line of cargo ?? [])
    consume(world, unit.owner, line.good, line.count);
  getSlice(world, cargoSlice).delete(unit.id);
  // A pack horse's load goes with it.
  for (const [good, n] of goodEntries(packLoad(world, unit.id))) {
    consume(world, unit.owner, good, n);
  }
  getSlice(world, trainsSlice).delete(unit.id);
  for (const [good, n] of loadOf(unit)) consume(world, unit.owner, good, n);
  unit.carryGood = NO_GOOD;
  unit.carryCount = 0;
  unit.secondGood = NO_GOOD;
  unit.secondCount = 0;
  const {tool} = professionDef(unit.profession);
  if (tool !== NO_GOOD) consume(world, unit.owner, tool, 1);
}

/** Write off what a destroyed building held. */
export function loseBuildingGoods(world: World, b: Building): void {
  for (const pile of buildingPiles(b)) {
    for (const [good, n] of goodEntries(pile)) {
      consume(world, b.owner, good, n);
      delete pile[good];
    }
  }
}

/** Every good that exists. */
export function countGoods(world: World): GoodAmounts {
  const total: GoodAmounts = {};
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    for (const pile of buildingPiles(b)) {
      for (const [good, n] of goodEntries(pile)) addGoods(total, good, n);
    }
  }
  for (const lines of getSlice(world, cargoSlice).values()) {
    for (const line of lines) addGoods(total, line.good, line.count);
  }
  // Goods lying where a building was pulled down.
  for (const heap of getSlice(world, heapsSlice).values()) {
    for (const [good, n] of goodEntries(heap.goods)) addGoods(total, good, n);
  }
  for (const id of getSlice(world, trainsSlice).keys()) {
    for (const [good, n] of goodEntries(packLoad(world, id))) {
      addGoods(total, good, n);
    }
  }
  // The dead count too until what they had is written off (loseUnitGoods).
  for (const u of world.units.values()) {
    for (const [good, n] of loadOf(u)) addGoods(total, good, n);
    const {tool} = professionDef(u.profession);
    if (tool !== NO_GOOD) addGoods(total, tool, 1);
  }
  return total;
}

/** A snapshot to check against later. */
export interface LedgerMark {
  goods: GoodAmounts;
  produced: GoodAmounts;
  consumed: GoodAmounts;
}

export function markLedger(world: World): LedgerMark {
  const {produced, consumed} = getSlice(world, ledgerSlice);
  return {
    goods: countGoods(world),
    produced: {...produced},
    consumed: {...consumed},
  };
}

/** What has appeared or vanished since `mark` without being written down. */
export function checkLedger(world: World, mark: LedgerMark): string[] {
  const now = countGoods(world);
  const {produced, consumed} = getSlice(world, ledgerSlice);
  const keys = new Set<GoodId>();
  for (const pile of [now, mark.goods, produced, consumed]) {
    for (const [good] of goodEntries(pile)) keys.add(good);
  }
  const violations: string[] = [];
  for (const good of keys) {
    const expected =
      (mark.goods[good] ?? 0) +
      ((produced[good] ?? 0) - (mark.produced[good] ?? 0)) -
      ((consumed[good] ?? 0) - (mark.consumed[good] ?? 0));
    if ((now[good] ?? 0) !== expected) {
      violations.push(
        `ledger: good ${good} counts ${now[good] ?? 0}, expected ${expected}`,
      );
    }
  }
  return violations;
}
