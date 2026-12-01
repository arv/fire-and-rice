/**
 * Food for heavy work (hand-off section 4): quarry workers, diggers,
 * smelters and smiths eat one rice or fish for every two cycles, and stop
 * without it. A workplace keeps a little by (peopleNeeds.ts asks for it);
 * the meal is eaten as a cycle starts. Task 2B.
 */
import {buildingDef} from '../defs/buildings.ts';
import {FOOD_GOODS, HEAVY_CYCLES_PER_FOOD} from '../defs/economy.ts';
import {addGoods, goodCount} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import type {GoodId} from '../ids/types.ts';
import {dict, int} from '../schema.ts';
import type {Building, World} from '../world.ts';
import {consume} from './logisticsLedger.ts';
import {defineSlice, getSlice} from './system.ts';

/** By building: cycles the last meal still covers. */
export const mealsSlice = defineSlice(
  'people.meals',
  dict(int(0)),
  () => new Map<number, number>(),
);

export function isHeavyWork(b: Building): boolean {
  const def = buildingDef(b.type);
  return (
    b.state === BuildingState.built &&
    def.workers > 0 &&
    professionDef(def.worker).heavy
  );
}

/** The food among a building's inputs, of whichever kind there is most of
 * (the first listed on a tie), or undefined. */
function larderGood(b: Building): GoodId | undefined {
  let best: GoodId | undefined;
  for (const good of FOOD_GOODS) {
    if (goodCount(b.inputs, good) === 0) continue;
    if (!best || goodCount(b.inputs, good) > goodCount(b.inputs, best)) {
      best = good;
    }
  }
  return best;
}

/** Cycles that can be started before more food has to arrive. */
export function mealsLeft(world: World, b: Building): number {
  return getSlice(world, mealsSlice).get(b.id) ?? 0;
}

/** Whether the worker here may start a cycle: fed, or with a meal to eat. */
export function canStartCycle(world: World, b: Building): boolean {
  return (
    !isHeavyWork(b) || mealsLeft(world, b) > 0 || larderGood(b) !== undefined
  );
}

/** A cycle starts: eat first if the last meal is used up. */
export function startCycle(world: World, b: Building): void {
  if (!isHeavyWork(b)) return;
  const meals = getSlice(world, mealsSlice);
  let left = meals.get(b.id) ?? 0;
  if (left === 0) {
    const good = larderGood(b);
    if (!good) return;
    addGoods(b.inputs, good, -1);
    consume(world, b.owner, good, 1);
    left = HEAVY_CYCLES_PER_FOOD;
  }
  if (left > 1) meals.set(b.id, left - 1);
  else meals.delete(b.id);
}
