/**
 * Where the map stands against its saved slot, and what a file may be
 * called.
 */
import type {EditorMapState} from './editorMap.ts';
import {serializeEditorMap} from './format.ts';
import {loadMap} from './storage.ts';

/** Whether a slot holds exactly the map shown. */
export function matchesSlot(
  state: EditorMapState,
  slot: string | null,
): boolean {
  if (slot === null) return false;
  const saved = loadMap(slot);
  return (
    saved !== null &&
    serializeEditorMap(saved) === serializeEditorMap({...state, name: slot})
  );
}

/** The name an export downloads as. */
export function exportName(name: string): string {
  const safe = name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '_');
  return `${safe || 'map'}.map.json`;
}
