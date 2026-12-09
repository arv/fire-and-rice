/**
 * A quarry's trips, shared between its rock and its sulfur vent (the two
 * recipes of its def, in that order). The owner sets two whole numbers, a
 * share for each; the quarry sets out for whichever it is furthest behind on
 * in proportion to its share, rock first on a tie, so that one to three is a
 * trip to the rock for three to the vent, in a run of four, wherever it
 * stands. A share of zero is never that resource.
 */
import type {CommandOf} from '../commands.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import type * as K from '../ids/commandKindEnum.ts';
import type {Owner} from '../ids/types.ts';
import {ownBuilding, type Building, type World} from '../world.ts';

const ROCK = 0;
const VENT = 1;

// Shared, so that a tick makes none.
const ONLY_ROCK: readonly number[] = [ROCK];
const ONLY_VENT: readonly number[] = [VENT];
const ROCK_FIRST: readonly number[] = [ROCK, VENT];
const VENT_FIRST: readonly number[] = [VENT, ROCK];
const ONLY = [ONLY_ROCK, ONLY_VENT];

/**
 * The recipes a quarry tries, in order, for its next trip: the first that can
 * be worked is taken. Without a trip under way it tries the resources with a
 * share, the one furthest behind first; with one, only the one it is on,
 * which is finished as it set out whatever the shares are now.
 */
export function quarryOrder(b: Building, underway: boolean): readonly number[] {
  if (underway) return ONLY[b.recipe]!;
  if (b.mixSulfur === 0) return ONLY_ROCK;
  if (b.mixStone === 0) return ONLY_VENT;
  // Rock is behind when its trips over its share are fewer: compared across,
  // so that no division is made.
  return b.tripsStone * b.mixSulfur > b.tripsSulfur * b.mixStone
    ? VENT_FIRST
    : ROCK_FIRST;
}

/** A quarry has set out for a resource: that is one of its trips. */
export function noteTrip(b: Building, recipe: number): void {
  if (recipe === ROCK) b.tripsStone++;
  else b.tripsSulfur++;
}

/** Set a quarry's shares, which starts the count over. Not both zero: a
 * quarry that works nothing is a quarry the owner pauses. */
export function applySetQuarryMix(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setQuarryMix>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || b.type !== BuildingTypeId.quarry) return;
  if (cmd.stone === 0 && cmd.sulfur === 0) return;
  b.mixStone = cmd.stone;
  b.mixSulfur = cmd.sulfur;
  b.tripsStone = 0;
  b.tripsSulfur = 0;
}
