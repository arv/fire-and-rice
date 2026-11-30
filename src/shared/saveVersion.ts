/**
 * The world save-format version. Version 100 starts the Sengoku rebuild:
 * nothing from the old game can be read. While the rebuild changes the world
 * from task to task, the schema id inside the file (sim/save.ts) is what
 * refuses a mismatched shape; bump this number when saves ship, and from
 * then on whenever the format changes.
 *
 * A module of its own so the menu can mark a file it cannot open without
 * pulling the serializer into the main thread's bundle.
 */
export const WORLD_SAVE_VERSION = 100;

/** Can this build open a file written in that format? */
export function canReadSave(version: number): boolean {
  return version === WORLD_SAVE_VERSION;
}
