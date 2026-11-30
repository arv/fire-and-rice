/**
 * Play-testing an edited map: the world a match on it would open with. It
 * goes through the map file, so what is tested is what would be saved, and
 * the editing session shares nothing with it.
 */
import {createWorld, type WorldConfig} from '../sim/create.ts';
import {serializeMapFile, type MapFile} from '../sim/mapFile.ts';
import type {World} from '../sim/world.ts';
import type {EditorMapState} from './editorMap.ts';

export function worldFromEditor(
  state: EditorMapState,
  config: Pick<WorldConfig, 'seed' | 'players'>,
): World {
  const file = JSON.parse(serializeMapFile(state)) as MapFile;
  return createWorld(config, file);
}
