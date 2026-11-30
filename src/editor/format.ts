/**
 * The editor's map file is the sim's (sim/mapFile.ts): an export, a saved
 * slot and a mission's map are the same bytes. These are the editor's names
 * for it.
 */
export {
  parseMapFile as parseEditorMap,
  serializeMapFile as serializeEditorMap,
} from '../sim/mapFile.ts';
export type {MapFile as EditorMapFile} from '../sim/mapFile.ts';
