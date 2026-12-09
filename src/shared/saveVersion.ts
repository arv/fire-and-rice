/**
 * The world save-format version. Version 100 starts the Sengoku rebuild:
 * nothing from the old game can be read. While the rebuild changes the world
 * from task to task, the schema id inside the file (sim/save.ts) is what
 * refuses a mismatched shape; bump this number when saves ship, and from
 * then on whenever the format changes.
 *
 * 101: the campaign took a mission in before its last. A world names its
 * mission by its place in the list, and the shape is the same, so nothing
 * else would refuse a save whose number now means another mission.
 *
 * 102: maps are smaller and a year is 8 minutes, and every recipe and gather
 * time halved: a world's seasons, fields and stocks mean something else.
 *
 * 103: pack horses are led. What one carries is on its train, not in its
 * unit's hands, and a job may be the leading of a horse: a save from before
 * has horses at work alone, which no longer means anything.
 *
 * 104: a job and a gathering trip have phases for the load changing hands,
 * which an older build would not know what to do with (and its own saves
 * have no carrier standing at a pile).
 *
 * 105: a carrier has two hands' worth, a second good beside the first, and
 * may have a second errand on its walk (logistics.seconds).
 *
 * A module of its own so the menu can mark a file it cannot open without
 * pulling the serializer into the main thread's bundle.
 */
export const WORLD_SAVE_VERSION = 105;

/** Can this build open a file written in that format? */
export function canReadSave(version: number): boolean {
  return version === WORLD_SAVE_VERSION;
}
