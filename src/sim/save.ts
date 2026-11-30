/**
 * Save and load. The world is serializable by construction (worldType.ts);
 * what is added here is the envelope that refuses a file this build cannot
 * read faithfully.
 */
import {canReadSave, WORLD_SAVE_VERSION} from '../shared/saveVersion.ts';
import type {World} from './world.ts';
import {schemaId, worldType} from './worldType.ts';

const TYPE = worldType();
const SCHEMA = schemaId(TYPE);

interface SaveFile {
  /** shared/saveVersion.ts. First, so the shelf can read it off the head. */
  version: number;
  /** The shape of the world as this build declares it. It changes whenever
   * a field does, with nobody remembering to bump anything. */
  schema: string;
  world: unknown;
}

export function serializeWorld(world: World): string {
  const file: SaveFile = {
    version: WORLD_SAVE_VERSION,
    schema: SCHEMA,
    world: TYPE.encode(world),
  };
  return JSON.stringify(file);
}

export function deserializeWorld(json: string): World {
  const file = JSON.parse(json) as SaveFile;
  if (!canReadSave(file.version)) {
    throw new Error('save is from another version of the game');
  }
  if (file.schema !== SCHEMA) {
    throw new Error('save is from a build whose world was shaped differently');
  }
  return TYPE.decode(file.world);
}
