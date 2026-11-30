import type {CommandOf} from '../commands.ts';
/**
 * Placing, building, upgrading and demolishing. Task 1B.
 *
 * What is here is only enough to put sites on the map for the renderer and
 * the build menu to work against: nothing delivers materials or builds yet,
 * so a site stays a site unless admin instant-build is on.
 */
import {BUILDING_TYPE_IDS, buildingDef} from '../defs/buildings.ts';
import {placementProblem} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import type {Owner} from '../ids/types.ts';
import {
  destroyBuilding,
  ownBuilding,
  placeBuilding,
  type World,
} from '../world.ts';
import type {System} from './system.ts';

function applyBuild(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.build>,
): void {
  if (!BUILDING_TYPE_IDS.includes(cmd.building)) return;
  if (!buildingDef(cmd.building).buildable) return;
  // Without what was demolished earlier this tick: its door is nobody's.
  const standing = [...world.buildings.values()].filter(b => !b.dead);
  const view = {map: world.map, buildings: standing};
  const {x, y, facing} = cmd;
  if (placementProblem(view, playerId, cmd.building, x, y, facing) !== null) {
    return;
  }
  placeBuilding(world, cmd.building, playerId, x, y, {
    facing,
    built: world.admin.instantBuild,
  });
}

function applyDemolish(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.demolish>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (b && b.type !== BuildingTypeId.headquarters) destroyBuilding(world, b);
}

export function constructionSystem(): System {
  return {
    name: 'construction',
    commands: {[K.build]: applyBuild, [K.demolish]: applyDemolish},
  };
}
