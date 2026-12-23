/**
 * Uploaded replays: the recordings clients hand the server when a match
 * ends, and the shelf the /all-replays page reads back.
 *
 * Why they exist: solo play never opens a socket, so the only trace of it
 * in the logs is the page view that loaded the bundle. A finished match's
 * replay is the whole game written down — who played, on what, for how
 * long, and every order they gave — which is what turns "someone opened
 * the page" into "someone played, and here is how".
 *
 * Nothing about this is load-bearing for play. The client uploads without
 * telling the player and without caring whether it worked (see
 * src/account/replayUpload.ts), so every limit below is free to refuse: a
 * refused upload costs an observation, never a game.
 *
 * On disk, under `<state dir>/replays`, two files per recording:
 *
 *   <id>.json       the screened replay, exactly what playback will read
 *   <id>.meta.json  its summary, which is all the listing ever opens
 *
 * The summary is a separate small file rather than an entry in one index,
 * because an index is a second copy of the truth that a half-finished
 * write can leave disagreeing with the files beside it. Here the pair IS
 * the record: a replay whose meta never landed is swept on the next prune,
 * and there is no third thing to keep in step.
 *
 * Ids sort chronologically as strings (shelf.ts), so the prune and the
 * newest-first listing are both a plain sort of the directory — no file
 * has to be opened to know its age. The ids, the summary, the labels and
 * the limits are shelf.ts's, shared with the Worker's shelf.
 */

import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import {join} from 'node:path';
import {parseReplay, serializeReplay} from '../../src/protocol/replay.ts';
import type {GeoLocation} from './geo.ts';
import {stateDir} from './persist.ts';
import {
  MAX_STORED_BYTES,
  MAX_STORED_REPLAYS,
  MAX_UPLOADS_PER_HOUR,
  isReplayId,
  mintReplayId,
  summarize,
  type ReplayEnding,
  type ReplaySource,
  type ReplaySummary,
} from './shelf.ts';

/**
 * How old a half-finished record has to look before the sweep takes it
 * for debris rather than for an upload still in flight.
 *
 * A store passes through both of the states the sweep hunts for — a
 * scratch file before the rename, a replay with no summary between the
 * rename and the meta write — and holds each for microseconds. Five
 * minutes is far past any of that and far short of mattering to a disk.
 */
export const DEBRIS_GRACE_MS = 5 * 60 * 1000;

/** Where the recordings live. Read per call, like persist.ts's own dir, so
 * a test pointing SERF_STATE_DIR somewhere else is obeyed. */
export function replayDir(): string {
  return join(stateDir(), 'replays');
}

const REPLAY_SUFFIX = '.json';
const META_SUFFIX = '.meta.json';

export type StoreResult =
  | {ok: true; summary: ReplaySummary}
  | {ok: false; reason: 'unreadable' | 'storage'};

/**
 * File one uploaded recording.
 *
 * The bytes are screened before any of them land: parseReplay is the same
 * gate playback runs every file through, and what is written is its
 * output re-serialized rather than the body as it arrived. That is the
 * point — the shelf then holds nothing but replay-shaped documents, junk
 * fields a client smuggled in are gone, and the size on disk is the size
 * of the game rather than of whatever surrounded it.
 *
 * The meta file is written second and the replay renamed into place
 * first, so a process killed mid-store leaves a replay with no summary —
 * invisible to the listing, and swept by the next prune — rather than a
 * summary pointing at a file that is not there.
 */
export async function storeReplay(
  raw: string,
  opts: {
    source: ReplaySource;
    ending: ReplayEnding;
    nowMs: number;
    location?: GeoLocation | null;
  },
): Promise<StoreResult> {
  const replay = parseReplay(raw);
  if (replay === null) return {ok: false, reason: 'unreadable'};
  const screened = serializeReplay(replay);
  const id = mintReplayId(new Date(opts.nowMs));
  const summary = summarize(id, replay, {
    bytes: Buffer.byteLength(screened),
    uploadedMs: opts.nowMs,
    source: opts.source,
    ending: opts.ending,
    location: opts.location,
  });
  const dir = replayDir();
  // Whole file, then rename, the way the room snapshot is written: a
  // half-written replay under its real name would be listed and then
  // fail to parse on the one click that opened it.
  const tmp = join(dir, `${id}${REPLAY_SUFFIX}.tmp`);
  const file = join(dir, `${id}${REPLAY_SUFFIX}`);
  const meta = join(dir, `${id}${META_SUFFIX}`);
  const metaTmp = `${meta}.tmp`;
  // Which of the two final names this call has actually put something
  // under, so the failure path below takes away what it left and nothing
  // else. A rename that threw has not touched the destination, and
  // whatever may be standing there is not ours to remove.
  let renamed = false;
  try {
    await mkdir(dir, {recursive: true});
    await writeFile(tmp, screened);
    await rename(tmp, file);
    renamed = true;
    // The summary lands the same way the replay does, and for a sharper
    // reason: a process killed part-way through writing it leaves a
    // meta that PARSES AS NOTHING while still being present, and a
    // present-but-broken summary is the one state the sweep below cannot
    // read off the directory listing. Written aside and renamed, the file
    // is either the old one or the whole new one, never half of either.
    await writeFile(metaTmp, JSON.stringify(summary));
    await rename(metaTmp, meta);
  } catch {
    // Everything this call created, gone again.
    //
    // The scratch file is the easy half: it is named for an id nothing
    // will mint twice and ends in neither suffix the shelf knows, so a
    // leftover would sit on the volume unlisted for good.
    //
    // The replay under its real name is the half that matters, because
    // the write most likely to fail here is the summary's, and by then
    // the megabytes are already on disk. The prune does see such an
    // orphan — storedIds matches any `<id>.json`, and a test covers it —
    // but the prune only runs behind a SUCCESSFUL upload, and the
    // failure that strands these is a full disk, where no upload
    // succeeds. Left alone, every attempt would add another recording
    // nobody can list to a volume that is already out of room.
    await Promise.allSettled([
      rm(tmp, {force: true}),
      rm(metaTmp, {force: true}),
      ...(renamed ? [rm(file, {force: true}), rm(meta, {force: true})] : []),
    ]);
    return {ok: false, reason: 'storage'};
  }
  return {ok: true, summary};
}

/** Every id on the shelf, oldest first — which is id order, since the id
 * starts with the second it was minted. */
async function storedIds(dir: string): Promise<string[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return []; // nothing uploaded here yet
  }
  const ids: string[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(REPLAY_SUFFIX) || entry.endsWith(META_SUFFIX)) continue;
    const id = entry.slice(0, -REPLAY_SUFFIX.length);
    if (isReplayId(id)) ids.push(id);
  }
  return ids.sort();
}

/**
 * The shelf, newest first.
 *
 * Only the summaries are opened — the recordings themselves are megabytes
 * and the listing names them, nothing more. A recording whose summary is
 * missing or unreadable is left out rather than guessed at: it is either
 * mid-store or the wreckage of one, and the prune will deal with it.
 */
export async function listStoredReplays(): Promise<ReplaySummary[]> {
  const dir = replayDir();
  const ids = await storedIds(dir);
  const summaries: ReplaySummary[] = [];
  for (const id of ids.reverse()) {
    try {
      const raw = await readFile(join(dir, `${id}${META_SUFFIX}`), 'utf8');
      const parsed = JSON.parse(raw) as ReplaySummary;
      // Trusted because we wrote it, checked because a stale or
      // hand-edited meta must not put a row on the page with no id to
      // click through to.
      if (isReplayId(parsed.id)) summaries.push(parsed);
    } catch {
      continue;
    }
  }
  return summaries;
}

/** One recording's JSON, or null when that id names nothing here. */
export async function readStoredReplay(id: string): Promise<string | null> {
  if (!isReplayId(id)) return null;
  try {
    return await readFile(join(replayDir(), `${id}${REPLAY_SUFFIX}`), 'utf8');
  } catch {
    return null;
  }
}

/**
 * Take away what a killed process left half-written.
 *
 * Three shapes, and the retention loop below is blind to all of them. A
 * scratch file (`<id>.json.tmp`, and the summary's own) ends in neither
 * suffix storedIds knows, so it is never listed and never counted. A
 * replay whose summary never landed IS listed, but its size is read from
 * that missing summary, so it counts as zero bytes however many megabytes
 * it really is. And a summary that is PRESENT but unreadable is the worst
 * of the three, because it looks like a whole record from the directory
 * alone: the listing skips it on the parse, the prune sizes it at zero,
 * and nothing anywhere would ever have taken it away. Either way the loop
 * stops as soon as the shelf looks to be inside its limits, and anything
 * it miscounts stays for good.
 *
 * So all three are swept here instead, by age rather than by budget: this
 * is not retention, it is a failed write being finished. The grace period
 * is what keeps it off an upload that is merely in progress.
 *
 * Returns how many records it removed.
 */
async function sweepDebris(dir: string, nowMs: number): Promise<number> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return 0; // nothing uploaded here yet
  }
  const present = new Set(entries);
  const stale = async (name: string): Promise<boolean> => {
    try {
      const {mtimeMs} = await stat(join(dir, name));
      return nowMs - mtimeMs > DEBRIS_GRACE_MS;
    } catch {
      return false; // gone already, or not ours to judge
    }
  };
  /** Is this id's summary there AND readable as one? */
  const described = async (id: string): Promise<boolean> => {
    if (!present.has(`${id}${META_SUFFIX}`)) return false;
    try {
      const parsed = JSON.parse(
        await readFile(join(dir, `${id}${META_SUFFIX}`), 'utf8'),
      ) as ReplaySummary;
      return typeof parsed.bytes === 'number' && Number.isFinite(parsed.bytes);
    } catch {
      return false;
    }
  };
  let dropped = 0;
  for (const entry of entries) {
    // Either scratch name: `<id>.json.tmp` and `<id>.meta.json.tmp` both
    // end this way, and neither is ever listed.
    if (entry.endsWith(`${REPLAY_SUFFIX}.tmp`)) {
      if (!(await stale(entry))) continue;
      await rm(join(dir, entry), {force: true});
      dropped++;
      continue;
    }
    if (!entry.endsWith(REPLAY_SUFFIX) || entry.endsWith(META_SUFFIX)) continue;
    const id = entry.slice(0, -REPLAY_SUFFIX.length);
    if (!isReplayId(id)) continue;
    if (await described(id)) continue;
    if (!(await stale(entry))) continue;
    // The pair is the record, so an undescribed replay takes its unusable
    // summary with it rather than leaving half of one behind.
    await rm(join(dir, entry), {force: true});
    await rm(join(dir, `${id}${META_SUFFIX}`), {force: true});
    dropped++;
  }
  return dropped;
}

/**
 * Bring the shelf back inside its limits, oldest first. Returns how many
 * recordings were dropped, debris included.
 *
 * Both halves of a record go, and a record missing its meta counts as
 * zero bytes and is dropped like any other — which is how the debris of
 * an interrupted store leaves the disk.
 *
 * The limits are arguments rather than constants read from inside,
 * because what "too many" means is the deployment's business — and
 * because a test that had to file five hundred matches to watch one fall
 * off the end would not be a test anyone runs.
 */
export async function pruneStoredReplays(
  limits: {count?: number; bytes?: number; nowMs?: number} = {},
): Promise<number> {
  const maxCount = limits.count ?? MAX_STORED_REPLAYS;
  const maxBytes = limits.bytes ?? MAX_STORED_BYTES;
  const dir = replayDir();
  // Debris first, and unconditionally: the retention loop below stops the
  // moment the shelf is inside its limits, so anything it does not count
  // honestly would sit there forever behind that break.
  let dropped = await sweepDebris(dir, limits.nowMs ?? Date.now());
  const ids = await storedIds(dir);
  const sizes = new Map<string, number>();
  let total = 0;
  for (const id of ids) {
    let bytes = 0;
    try {
      const raw = await readFile(join(dir, `${id}${META_SUFFIX}`), 'utf8');
      bytes = (JSON.parse(raw) as ReplaySummary).bytes;
      if (typeof bytes !== 'number' || !Number.isFinite(bytes)) bytes = 0;
    } catch {
      bytes = 0;
    }
    sizes.set(id, bytes);
    total += bytes;
  }
  let count = ids.length;
  for (const id of ids) {
    if (count <= maxCount && total <= maxBytes) break;
    await rm(join(dir, `${id}${REPLAY_SUFFIX}`), {force: true});
    await rm(join(dir, `${id}${META_SUFFIX}`), {force: true});
    total -= sizes.get(id) ?? 0;
    count--;
    dropped++;
  }
  return dropped;
}

/**
 * Per-address upload budget, in this process's memory.
 *
 * Memory rather than disk on purpose: the budget exists to stop one client
 * filling the volume in an afternoon, and a deploy resetting it costs at
 * most one window's worth of uploads. Addresses are kept only as long as
 * their window — the map is swept on every call, so an address that
 * stopped uploading stops being remembered.
 */
const HOUR_MS = 60 * 60 * 1000;
const uploadsByIp = new Map<string, number[]>();

/** Count this address's upload against its hour. False when the budget is
 * already spent — the caller refuses, and nothing is recorded. */
export function claimUploadSlot(ip: string, nowMs: number): boolean {
  for (const [key, stamps] of uploadsByIp) {
    const live = stamps.filter(t => nowMs - t < HOUR_MS);
    if (live.length === 0) uploadsByIp.delete(key);
    else uploadsByIp.set(key, live);
  }
  const mine = uploadsByIp.get(ip) ?? [];
  if (mine.length >= MAX_UPLOADS_PER_HOUR) return false;
  mine.push(nowMs);
  uploadsByIp.set(ip, mine);
  return true;
}

/** Test seam: forget every address's window. */
export function resetUploadBudgets(): void {
  uploadsByIp.clear();
}
