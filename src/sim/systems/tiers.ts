/** Raises a seat's tier when it first finishes a building that opens one
 * (sim/tiers.ts has the rules), and tells it. */
import {missionAllowsPolicies} from '../defs/missions.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {TierId} from '../ids/types.ts';
import {tierHeld} from '../tiers.ts';
import {emit, type World} from '../world.ts';
import type {System} from './system.ts';

function tickTiers(world: World): void {
  for (const player of world.players) {
    if (!player.alive) continue;
    const held = tierHeld(world.buildings.values(), player.id);
    while (player.tier < held) {
      player.tier = (player.tier + 1) as TierId;
      const playerId = player.id;
      emit(world, {kind: Event.tierUnlocked, playerId, tier: player.tier});
      // Both permanent choices open at tier II (section 8).
      if (
        player.tier === Tier.domain &&
        missionAllowsPolicies(world.missionId)
      ) {
        emit(world, {kind: Event.policyAvailable, playerId});
      }
    }
  }
}

export function tiersSystem(): System {
  return {name: 'tiers', tick: tickTiers};
}
