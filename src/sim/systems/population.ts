/** Recruiting, the population cap, soldiers and stipends. Task 2B. What is
 * here is the counting, which the top bar already shows. */
import {buildingDef} from '../defs/buildings.ts';
import {BASE_POPULATION_CAP} from '../defs/economy.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {isDead, type World} from '../world.ts';
import type {System} from './system.ts';

/**
 * A seat's people. Whether soldiers count against the cap is an open
 * question (docs/rebuild/plan.md); they count here until it is answered.
 */
export function populationOf(world: World, owner: Owner): number {
  let population = 0;
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (u.kind !== UnitTypeId.packHorse && u.kind !== UnitTypeId.boat) {
      population++;
    }
  }
  return population;
}

export function populationCapOf(world: World, owner: Owner): number {
  let cap = BASE_POPULATION_CAP;
  for (const b of world.buildings.values()) {
    if (b.dead || b.owner !== owner || b.state !== BuildingState.built) {
      continue;
    }
    cap += buildingDef(b.type).popCap;
  }
  return cap;
}

export function populationSystem(): System {
  return {name: 'population'};
}
