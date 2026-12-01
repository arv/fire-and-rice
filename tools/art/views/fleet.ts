/**
 * The two units that are not a person from the pack, so no UnitRecipe says
 * them: the pack horse, built by its design's own function, and the boat,
 * which its design writes as a building.
 */
import * as THREE from 'three';
import {buildPackHorse} from '../designs/units/packHorse.ts';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import {buildRecipe} from '../lib/assemble.ts';
import {BUILDING_RECIPES} from '../recipes/buildings.ts';
import type {BuildingRecipe} from '../recipes/types.ts';
import {METRES_PER_TILE} from '../recipes/types.ts';

export function recipeFor(key: string): BuildingRecipe {
  const recipe = BUILDING_RECIPES.find(r => r.key === key);
  if (!recipe) throw new Error(`no building called ${key}`);
  return recipe;
}

/** The load the boat's design shows on deck. */
const BOAT_LOAD = /^SM_Prop_(StrawBag_01|Barrel_02|Chest_03)$/;

/** The boat in metres, bow west, without the preview's water block; and
 * without the design's load where `loaded` is false. */
export function buildBoat(
  library: ArtLibrary,
  team: number,
  loaded = true,
): Promise<THREE.Group> {
  const recipe = recipeFor('boat');
  // The design says its first part is the water.
  const parts = recipe.parts
    .slice(1)
    .filter(p => loaded || !('piece' in p && BOAT_LOAD.test(p.piece)));
  return buildRecipe(library, {...recipe, parts}, {team});
}

/** The harbour's empty berth, as its design gives it: metres, open east. */
const BERTH = {west: -1.6, east: 1.8, north: 0.6, south: 4};

/**
 * The boat laid in the harbour's berth with its bow at the berth's west end,
 * in tiles from the middle of the harbour. `past` is how many metres it
 * sticks out of the open east end.
 */
export async function mooredBoat(
  library: ArtLibrary,
  team: number,
): Promise<{boat: THREE.Group; past: number; length: number}> {
  const boat = await buildBoat(library, team);
  const box = new THREE.Box3().setFromObject(boat, true);
  const x = BERTH.west - box.min.x;
  const z = (BERTH.north + BERTH.south) / 2;
  boat.position.set(x / METRES_PER_TILE, 0, z / METRES_PER_TILE);
  boat.scale.setScalar(1 / METRES_PER_TILE);
  return {
    boat,
    past: box.max.x + x - BERTH.east,
    length: box.max.x - box.min.x,
  };
}

export {buildPackHorse};
