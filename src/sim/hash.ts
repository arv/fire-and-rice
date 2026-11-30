/** A 32-bit digest of the whole world, to prove two runs ticked alike. */
import {Hasher} from './schema.ts';
import type {World} from './world.ts';
import {worldType} from './worldType.ts';

const TYPE = worldType();

export function hashWorld(world: World): number {
  const h = new Hasher();
  TYPE.hash(h, world);
  return h.digest();
}
