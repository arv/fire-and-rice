/**
 * Tiers (hand-off section 5). There is no research: holding a finished fort
 * opens tier II and a castle tier III. A seat that loses its last one keeps
 * the tier it reached, but may place that tier's buildings again only once it
 * holds such a building again. The sim and the build menu both ask here.
 */
import {buildingDef, type BuildingDef} from './defs/buildings.ts';
import * as State from './ids/buildingStateEnum.ts';
import * as Tier from './ids/tierIdEnum.ts';
import type {
  BuildingState,
  BuildingTypeId,
  Owner,
  PolicyId,
  TierId,
} from './ids/types.ts';

/** The tier open to whoever holds finished buildings of these types. A castle
 * opens a fort's tier too, as it is a higher one. */
export function tierOpenedBy(types: Iterable<BuildingTypeId>): TierId {
  let tier: TierId = Tier.village;
  for (const type of types) {
    const opens = buildingDef(type).unlocksTier;
    if (opens > tier) tier = opens as TierId;
  }
  return tier;
}

/** The finished buildings among these that are a seat's. */
function* finishedOf(
  buildings: Iterable<{
    type: BuildingTypeId;
    owner: Owner;
    state: BuildingState;
    dead?: boolean;
  }>,
  owner: Owner,
): Iterable<BuildingTypeId> {
  for (const b of buildings) {
    if (b.owner === owner && !b.dead && b.state === State.built) yield b.type;
  }
}

/** The tier a seat can build in right now. */
export function tierHeld(
  buildings: Parameters<typeof finishedOf>[0],
  owner: Owner,
): TierId {
  return tierOpenedBy(finishedOf(buildings, owner));
}

/** Whether a seat holding `held` and that policy may place this building. */
export function mayPlace(
  def: BuildingDef,
  held: TierId,
  warriorPolicy: PolicyId | 0,
): boolean {
  return (
    def.tier <= held &&
    (def.requiresPolicy === undefined || def.requiresPolicy === warriorPolicy)
  );
}
