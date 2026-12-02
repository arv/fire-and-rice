/**
 * What the start screen's shelves say about a file they cannot open. The
 * rule (docs/rebuild/plan.md, saves): a file from another build, or one
 * that is damaged, is kept and listed with a plain label, cannot be
 * loaded, and can still be deleted or exported. Nothing here ever removes
 * one.
 */
import {canReadSave, WORLD_SAVE_VERSION} from '../shared/saveVersion';

/** What a shelf row should say about a file, from the version its head
 * names. Undefined (the head names none — empty, truncated or foreign) is
 * damaged: offering it would only fail once clicked. */
type SaveStatus = 'ok' | 'older' | 'newer' | 'damaged';

function saveStatus(version: number | undefined): SaveStatus {
  if (version === undefined) return 'damaged';
  if (canReadSave(version)) return 'ok';
  return version < WORLD_SAVE_VERSION ? 'older' : 'newer';
}

export interface ShelfLabel {
  /** Loading it is possible. */
  readable: boolean;
  /** Said beside the name when it is not (empty when it is). */
  note: string;
  /** The tooltip on the disabled open button. */
  tip: string;
}

const REFUSED: Record<
  Exclude<SaveStatus, 'ok'>,
  {note: string; tip: string}
> = {
  older: {
    note: 'From an older version of the game',
    tip: 'This is from an older version of the game and cannot be opened. It is kept: you can delete it or export it.',
  },
  newer: {
    note: 'From a newer version of the game',
    tip: 'This is from a newer version of the game and cannot be opened here. It is kept: you can delete it or export it.',
  },
  damaged: {
    note: 'Damaged',
    tip: 'This file is damaged and cannot be opened. It is kept: you can delete it or export it.',
  },
};

/** The label for a save whose head names `world` (undefined: it names none). */
export function saveLabel(world: number | undefined): ShelfLabel {
  const status = saveStatus(world);
  if (status === 'ok') return {readable: true, note: '', tip: 'Open it.'};
  return {readable: false, ...REFUSED[status]};
}

/** The same for a replay, against the version this build plays. */
export function replayLabel(
  recorded: number | undefined,
  current: number,
): ShelfLabel {
  if (recorded === current) return {readable: true, note: '', tip: 'Open it.'};
  const status =
    recorded === undefined ? 'damaged' : recorded < current ? 'older' : 'newer';
  return {readable: false, ...REFUSED[status]};
}
