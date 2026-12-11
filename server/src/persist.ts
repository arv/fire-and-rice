/**
 * Room persistence across Node relay restarts. (The record a room becomes is
 * roomRecord.ts, shared with the Cloudflare room object, which keeps its own
 * in Durable Object storage instead.)
 *
 * Every deploy replaces this process, and rooms live only in its memory —
 * so a push used to kill every match in progress, and players saw "the
 * match is gone" mid-game. Now SIGTERM serializes each running room —
 * world, seat tokens, seat kinds, per-seat fog and memory — into one
 * snapshot file, and the next boot restores them before the listener opens,
 * so the tokens clients are already retrying with are honored by the new
 * process.
 *
 * The file must live somewhere that outlives the container image: on
 * Railway that is a volume, whose mount path arrives as
 * RAILWAY_VOLUME_MOUNT_PATH. Local dev falls back to server/.data, and
 * SERF_STATE_DIR overrides both (the tests point it at a scratch dir).
 *
 * The snapshot is not deleted after a restore. A deploy that crash-loops
 * then restores the same pre-deploy state on every attempt instead of
 * consuming it on the first; the cost is that a plain crash — no SIGTERM,
 * so no fresh snapshot — resurrects rooms from the previous deploy. Those
 * come back with every seat disconnected, so the five-minute sweep clears
 * them like any other abandoned room.
 */
import {mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  roomFromRecord,
  roomToRecord,
  type PersistedRoom,
} from './roomRecord.ts';
import type {RoomTable} from './rooms.ts';

/** Bumped when a record stops meaning what it did. */
const SNAPSHOT_VERSION = 2;

interface Snapshot {
  version: typeof SNAPSHOT_VERSION;
  savedMs: number;
  rooms: PersistedRoom[];
}

const SNAPSHOT_FILE = 'rooms.json';

/** Where this process keeps the state that must outlive its image: the
 * room snapshot beside this comment, and the uploaded replays in
 * replayUploads.ts. */
export function stateDir(): string {
  return (
    process.env.SERF_STATE_DIR ??
    process.env.RAILWAY_VOLUME_MOUNT_PATH ??
    join(fileURLToPath(import.meta.url), '../../.data')
  );
}

/** Write every running room to the snapshot file. Called on SIGTERM — and
 * always written, even empty, so a stale snapshot cannot outlive the state
 * it described. */
export function persistRooms(table: RoomTable): number {
  const records: PersistedRoom[] = [];
  for (const room of table) {
    // One room that cannot be saved costs that room, not everybody's.
    try {
      const record = roomToRecord(room);
      if (record) records.push(record);
    } catch (err) {
      console.error(`[serf] room ${room.code} failed to persist:`, err);
    }
  }
  const snapshot: Snapshot = {
    version: SNAPSHOT_VERSION,
    savedMs: Date.now(),
    rooms: records,
  };
  const dir = stateDir();
  mkdirSync(dir, {recursive: true});
  // Whole file, then rename: a SIGKILL mid-write (the grace period running
  // out) leaves the previous snapshot intact rather than half of this one.
  const tmp = join(dir, `${SNAPSHOT_FILE}.tmp`);
  writeFileSync(tmp, JSON.stringify(snapshot));
  renameSync(tmp, join(dir, SNAPSHOT_FILE));
  return records.length;
}

/** Restore what the previous process left. One bad room costs that room,
 * not the boot: everything else in the snapshot still comes back. */
export function restorePersistedRooms(table: RoomTable, nowMs: number): number {
  let raw: string;
  try {
    raw = readFileSync(join(stateDir(), SNAPSHOT_FILE), 'utf8');
  } catch {
    return 0; // first boot, or nothing was ever persisted here
  }
  let restored = 0;
  try {
    const snapshot = JSON.parse(raw) as Omit<Snapshot, 'version'> & {
      version: number;
    };
    if (snapshot.version !== SNAPSHOT_VERSION) {
      console.warn(
        `[serf] rooms snapshot is version ${snapshot.version}; ignoring it`,
      );
      return 0;
    }
    for (const record of snapshot.rooms) {
      try {
        if (table.adoptRoom(roomFromRecord(record, nowMs))) restored++;
        else
          console.warn(
            `[serf] room ${record.code} is already live; snapshot copy dropped`,
          );
      } catch (err) {
        console.warn(`[serf] room ${record.code} failed to restore:`, err);
      }
    }
  } catch (err) {
    console.warn('[serf] rooms snapshot unreadable:', err);
  }
  return restored;
}
