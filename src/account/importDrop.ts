/**
 * Files dropped onto the start screen: each is a replay, a save, or
 * neither. They are filed one at a time (parallel imports of same-named
 * files would race the free-name check where Web Locks is absent), and the
 * stores' own import never overwrites — a name in use gets a suffix.
 */
import {importReplayFile} from './replayStore';
import {importSaveFile} from './saveStore';

export interface DropResult {
  /** What each accepted file was filed as, with the shelf it went to. */
  filed: {name: string; kind: 'save' | 'replay'}[];
  /** Files that were neither a save nor a replay. */
  unreadable: number;
  /** Files that were fine but could not be stored. */
  storage: number;
}

export async function importDropped(files: File[]): Promise<DropResult> {
  const out: DropResult = {filed: [], unreadable: 0, storage: 0};
  for (const file of files) {
    // A replay is the stricter document, so it is tried first.
    let kind: 'save' | 'replay' = 'replay';
    let r = await importReplayFile(file);
    if (!r.ok && r.reason === 'unrecognized') {
      kind = 'save';
      r = await importSaveFile(file);
    }
    if (r.ok) out.filed.push({name: r.name, kind});
    else if (r.reason === 'storage') out.storage++;
    else out.unreadable++;
  }
  return out;
}

/** The sentence a drop earns, in plain words. */
export function dropNote(r: DropResult, dropped: number): string {
  const n = r.filed.length;
  if (n === 0) {
    return r.storage > 0
      ? 'Could not import: storage is unavailable.'
      : dropped === 1
        ? 'Not a saved game or replay.'
        : 'No saved games or replays in those files.';
  }
  const first =
    n === 1
      ? `Imported “${r.filed[0]!.name}” to ${r.filed[0]!.kind === 'save' ? 'saved games' : 'replays'}.`
      : `Imported ${n} files.`;
  const bad = r.unreadable + r.storage;
  return bad > 0 ? `${first} ${bad} could not be imported.` : first;
}
