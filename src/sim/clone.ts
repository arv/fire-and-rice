/** A deep copy of the world, sharing nothing with the original. */
import type {World} from './world.ts';
import {worldType} from './worldType.ts';

const TYPE = worldType();

export function cloneWorld(world: World): World {
  return TYPE.clone(world);
}
