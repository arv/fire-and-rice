/**
 * Each seat's running totals since the match began: goods made and used,
 * soldiers lost and killed, and the most people it has had. Whatever does
 * the making or the killing notes it here; history.ts samples the totals.
 */
import {addGoods} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import {counts, dict, int, record, type Infer} from '../schema.ts';
import type {Unit, World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

const FLOW = record({made: counts<GoodId>(), used: counts<GoodId>()});

const TALLY = record({
  /** Soldiers of the seat's that fell in battle. Those who go with a seat
   * that is out of the match did not fall. */
  lost: int(0),
  /** Other seats' soldiers it has brought down. */
  killed: int(0),
  /** The most people it has had at once, soldiers among them. */
  peakPopulation: int(0),
});

export const flowSlice = defineSlice(
  'history.flow',
  dict(FLOW),
  () => new Map<number, Infer<typeof FLOW>>(),
);

export const tallySlice = defineSlice(
  'history.tally',
  dict(TALLY),
  () => new Map<number, Infer<typeof TALLY>>(),
);

export function tallyOf(world: World, owner: Owner): Infer<typeof TALLY> {
  const all = getSlice(world, tallySlice);
  let mine = all.get(owner);
  if (!mine) all.set(owner, (mine = {lost: 0, killed: 0, peakPopulation: 0}));
  return mine;
}

/** A unit is about to die of damage `by` dealt it. */
export function noteFallen(world: World, unit: Unit, by: Owner): void {
  if (!unitDef(unit.kind).soldier) return;
  tallyOf(world, unit.owner).lost++;
  if (by !== unit.owner) tallyOf(world, by).killed++;
}

export function flowOf(world: World, owner: Owner): Infer<typeof FLOW> {
  const all = getSlice(world, flowSlice);
  let mine = all.get(owner);
  if (!mine) all.set(owner, (mine = {made: {}, used: {}}));
  return mine;
}

export function noteMade(
  world: World,
  owner: Owner,
  good: GoodId,
  n: number,
): void {
  addGoods(flowOf(world, owner).made, good, n);
}

export function noteUsed(
  world: World,
  owner: Owner,
  good: GoodId,
  n: number,
): void {
  addGoods(flowOf(world, owner).used, good, n);
}
