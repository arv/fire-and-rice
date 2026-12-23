import {PRODUCTIVITY_WINDOW_TICKS} from '../defs/economy.ts';
import {NO_GOOD} from '../defs/goods.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import type {BuildingStatus, GoodId} from '../ids/types.ts';
import type {Building} from '../world.ts';

/** How a building's trade went this tick. */
export interface Work {
  status: BuildingStatus;
  missing: GoodId | typeof NO_GOOD;
  /** Spent this tick on its work. */
  worked: boolean;
}

export const WORKING: Work = {
  status: Status.ok,
  missing: NO_GOOD,
  worked: true,
};

/** Nothing done, and why. */
export function standing(
  status: BuildingStatus,
  missing: GoodId | typeof NO_GOOD = NO_GOOD,
): Work {
  return {status, missing, worked: false};
}

/** Tell of a trade that production leaves to its own system. Production has
 * already let the average fall for this tick. */
export function reportWork(b: Building, work: Work): void {
  b.status = work.status;
  b.missing = work.missing;
  if (work.worked) b.productivity += 1 / PRODUCTIVITY_WINDOW_TICKS;
}
