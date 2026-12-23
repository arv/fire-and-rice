/**
 * Saved replays: one JSON file per match under the OPFS directory
 * /replays (an account's under u/<id>/replays: docs/login.md, "Each
 * account has its own local copy"), named by the datetime the replay was
 * saved. A signed-in player's replays follow them between devices, and
 * one only in the account is listed beside these and fetched when it is
 * opened (cloudReplays, fetchReplay). The storage
 * mechanics — naming, collision suffixes, listing, deletion — are
 * fileStore's; what lives here is what makes a file a *replay*: the
 * version stamp a row has to show, and the screening an imported file has
 * to pass.
 *
 * Every decided match files itself here (keepFinishedMatch); the end
 * card's "Watch replay" opens that file. At the bottom sits the one replay
 * that is not a saved replay: the scratch slot that watching falls back on
 * when the shelf will not take the file.
 */

import {
  createFileStore,
  stampName,
  HEAD_BYTES,
  type ImportResult,
  type StoredFileInfo,
} from '../platform/fileStore';
import {parseReplay, readReplayVersion} from '../protocol/replay';
import {accountFiles} from './accountFiles';
import {REPLAY_SCRATCH} from './activeAccount';
import {cloudFiles, deleteCloudFile} from './fileIndex';
import type {Fetched} from './fileSync';
import {uploadReplay, type ReplaySource} from './replayUpload';

/** What an account's row of a replay shows: its version, the one thing
 * the shelf reads from a replay's head. */
interface ReplayMeta {
  replayVersion?: number;
}

const replays = accountFiles('replay', 'replays', {
  lazy: true,
  meta: head => {
    const replayVersion = readReplayVersion(head);
    return replayVersion === undefined
      ? null
      : JSON.stringify({replayVersion} satisfies ReplayMeta);
  },
});
const store = replays.store;

/** The replays as the sync sees them (account/fileSync.ts). */
export const replayShelf = replays.shelf;

export interface ReplayFileInfo extends StoredFileInfo {
  /** The REPLAY_VERSION the file was recorded under; undefined when its
   * head doesn't say (a truncated or foreign file). Only a build carrying
   * the same number can play it back. */
  replayVersion?: number;
}

/**
 * Write one replay under `name`, or under "name (2)" and so on when that
 * name is taken. Returns the name actually used, or null when OPFS is
 * unavailable.
 */
export function saveReplayFile(
  name: string,
  data: string,
): Promise<string | null> {
  return replays.write(name, data);
}

/**
 * File a replay brought in from outside — the receiving half of sharing,
 * dragging a row out of the shelf being the sending half. The document is
 * screened before a byte lands in OPFS: parseReplay is the same gate
 * playback runs every file through, so anything filed here is at least a
 * replay-shaped document. Its version may still be foreign — the shelf
 * already knows how to show those as unplayable, and a place on the shelf
 * is worth more than a refusal. What gets saved is the raw text, not the
 * parse: playback re-screens on read anyway, and keeping the bytes means
 * a re-export hands back the file that came in.
 */
export async function importReplayFile(file: File): Promise<ImportResult> {
  let raw: string;
  try {
    raw = await file.text();
  } catch {
    return {ok: false, reason: 'storage'};
  }
  if (parseReplay(raw) === null) return {ok: false, reason: 'unrecognized'};
  // Filed under the dropped file's own name where that fits the shelf's
  // charset, today's datetime where it does not — an import is a save, so
  // the fallback is honest. A collision gets the store's " (2)" suffix
  // like any same-second pair of saves. Two wrappers come off, one each
  // for the two ways a row leaves a shelf: .json from a drag, .txt from
  // the share sheet (see the shelf's share button for why not .json).
  const base = file.name.replace(/\.(json|txt)$/i, '').trim();
  const name = store.validName(base) ? base : stampName(new Date());
  const saved = await saveReplayFile(name, raw);
  return saved !== null
    ? {ok: true, name: saved}
    : {ok: false, reason: 'storage'};
}

/** Every saved replay, newest first. */
export async function listReplayFiles(): Promise<ReplayFileInfo[]> {
  const files = await store.list();
  return Promise.all(
    files.map(async info => {
      // The version stamp sits in the file's head by construction.
      const replayVersion = readReplayVersion(
        await info.file.slice(0, HEAD_BYTES).text(),
      );
      return replayVersion !== undefined ? {...info, replayVersion} : info;
    }),
  );
}

/** One replay's JSON, or null when it isn't there. */
export function readReplayFile(name: string): Promise<string | null> {
  return store.read(name);
}

export function deleteReplayFile(name: string): Promise<void> {
  return replays.remove(name);
}

/** A replay of the account's that is not on this device. */
export interface CloudReplayInfo {
  /** Its id in the account, which fetches it. */
  id: string;
  name: string;
  /** As ReplayFileInfo's. */
  replayVersion?: number;
}

/** The account's replays this device does not have, newest first; none
 * for a guest. */
export function cloudReplays(): CloudReplayInfo[] {
  return cloudFiles('replay')
    .map(({id, name, meta}) => {
      let replayVersion: unknown;
      try {
        replayVersion = (JSON.parse(meta ?? '{}') as ReplayMeta).replayVersion;
      } catch {
        // No head to read: a row that says so.
      }
      return typeof replayVersion === 'number'
        ? {id, name, replayVersion}
        : {id, name};
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** Bring the account's replay `id` here, to watch it: the name it is
 * kept under, or why not. */
export async function fetchReplay(id: string): Promise<Fetched> {
  // Loaded only once one is opened: the sync, and all it brings, is no
  // part of a guest's menu.
  const {fetchFromAccount} = await import('./sync');
  return fetchFromAccount(replayShelf, id);
}

/** Delete an account's replay that is not on this device, everywhere. */
export async function deleteCloudReplay(id: string): Promise<void> {
  await deleteCloudFile('replay', id);
}

/** Whether the guest has replays on this device (account/guestData.ts); null
 * where they cannot be read. */
export const guestHasReplays = replays.guestHas;

/** Copy every guest replay into this page's account (accountFiles.ts).
 * Answers how many could not be copied. */
export const copyGuestReplays = replays.copyGuest;

/** Where a finished match was kept, and the address that plays it. */
export interface KeptMatch {
  /** Its name on the shelf; null when only the scratch slot holds it. */
  name: string | null;
  url: string;
}

/**
 * File a decided match's recording on the shelf, unasked, under the time
 * it ended. Every finished match is a replay the player can come back to
 * from the start menu, not only the one whose end card they answered with
 * "Watch replay" before leaving. Where OPFS is missing or full the match
 * is still watched once, through the scratch slot.
 *
 * It goes up to the server's shelf too (account/replayUpload.ts), unless the
 * player turned sharing off, quietly and without being waited on: a player
 * with no network keeps the same replay.
 * `origin` is the relay the match was played against, taken while the
 * match's own URL was current.
 */
export async function keepFinishedMatch(
  data: string,
  opts: {endedAt: Date; source: ReplaySource; origin: string},
): Promise<KeptMatch> {
  void uploadReplay(data, {
    source: opts.source,
    ending: 'decided',
    origin: opts.origin,
  });
  const name = await saveReplayFile(stampName(opts.endedAt), data);
  if (name !== null) {
    return {name, url: `?replay=${encodeURIComponent(name)}`};
  }
  await stageReplay(data);
  return {name: null, url: '?rewatch'};
}

/**
 * The scratch slot behind "Watch replay" when the shelf refuses: one recording,
 * off the shelf, kept only until the next match asks for the slot. Its own
 * directory rather than a reserved name under /replays, because the shelf
 * lists whatever it finds there and this file is not a saved replay —
 * nothing the player filed, nothing they have to tidy away.
 */
const scratch = createFileStore(REPLAY_SCRATCH);

/** The one name the slot ever uses. */
const SCRATCH_NAME = 'last match';

/**
 * The staged recording, also held here. Navigation costs no document
 * (platform/router.ts), so this is what the handoff actually reads back a
 * moment later — and it is the answer where OPFS is unavailable or
 * refuses, which would otherwise make "Watch replay" a button that does
 * nothing. The file is what makes a *reload* of ?rewatch come back into
 * the same recording.
 */
let staged: string | null = null;

/**
 * The staging in flight, for the next one to queue behind — this tab's
 * own clicks, ordered. "Watch replay" stays live for the whole of the
 * worker round trip and the write, so a double-click is two overlapping
 * stagings, and the one that wins the slot must be the one `staged` above
 * also holds. The file store's `replace` is what keeps a SECOND TAB out
 * of the middle of a staging; this keeps one tab's two clicks in order.
 */
let staging: Promise<unknown> = Promise.resolve();

/**
 * Put a replay in the scratch slot, overwriting whatever was there.
 * Resolves once the recording can be read back.
 */
export function stageReplay(data: string): Promise<void> {
  // The memory copy is the handoff itself (see `staged`), so it lands now
  // rather than behind whatever write is still finishing.
  staged = data;
  // replace, not remove-then-write: clearing the slot and writing it as
  // two steps leaves a window another tab clears inside, and then one of
  // the two writes finds the name taken and lands as "last match (2)" —
  // a file readStagedReplay never looks at and no staging ever removes.
  const done = staging.then(() => scratch.replace(SCRATCH_NAME, data));
  // The queue outlives a failed link: what the caller hears about is its
  // own staging, not the one before it.
  staging = done.catch(() => undefined);
  return done.then(() => undefined);
}

/** The staged replay's JSON, or null when nothing is staged (nor left in
 * the slot by an earlier visit to this tab's origin). */
export async function readStagedReplay(): Promise<string | null> {
  return staged ?? (await scratch.read(SCRATCH_NAME));
}
