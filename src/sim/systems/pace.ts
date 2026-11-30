/**
 * How fast a building works this tick: faster by a shrine or temple, at half
 * speed while an upgrade is being installed in it. Whatever runs a cycle
 * asks here.
 */
import {auraOn, type AuraSource} from '../auras.ts';
import {buildingDef} from '../defs/buildings.ts';
import {UPGRADING_SPEED} from '../defs/upgrades.ts';
import * as State from '../ids/buildingStateEnum.ts';
import type {Building, World} from '../world.ts';
import {workerOf} from './staffing.ts';

/** The shrines and temples at work. Gather once for a pass over many
 * buildings. */
export function auraSources(world: World): AuraSource[] {
  const out: AuraSource[] = [];
  for (const b of world.buildings.values()) {
    if (b.dead || b.paused || b.state !== State.built) continue;
    if (buildingDef(b.type).speedAura === 0 || !workerOf(world, b)) continue;
    out.push(b);
  }
  return out;
}

/** The length of a cycle of `ticks` at this building. */
export function pacedTicks(
  world: World,
  b: Building,
  sources: readonly AuraSource[],
  ticks: number,
): number {
  const policy = world.players[b.owner]?.economyPolicy ?? 0;
  const {bonus} = auraOn(b, sources, policy);
  return Math.max(1, Math.round(ticks / (1 + bonus)));
}

/** Whether a cycle moves on this tick: every other one while an upgrade is
 * being installed. */
export function advances(world: World, b: Building): boolean {
  // buildTicks only runs once the materials are in and a builder is at it.
  if (b.upgrade === 0 || b.buildTicks === 0) return true;
  const every = Math.round(1 / UPGRADING_SPEED);
  return world.tick % every === 0;
}
