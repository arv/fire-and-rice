/**
 * The replay shelf's rules, the same wherever it runs: on the Node server
 * (replayApi.ts, replayUploads.ts, a directory on its volume) and on
 * Cloudflare (../worker/replayShelf.ts, R2 and D1). What a recording is
 * called, what the listing says about it, what the two labels on an upload
 * mean, and the limits.
 *
 * Nothing about this is load-bearing for play. The client uploads without
 * interrupting the player and without caring whether it worked (see
 * src/account/replayUpload.ts), so every limit below is free to refuse: a
 * refused upload costs an observation, never a game. The limits are also
 * promises: the replay notice (src/ui/ReplayNotice.tsx) states them to
 * players, and build/licensing.test.ts holds the two to each other.
 */

import type {ReplayData} from '../../src/protocol/replay.ts';
import {difficultyDef} from '../../src/sim/defs/difficulty.ts';
import {missionDef} from '../../src/sim/defs/missions.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {logEvent, type LogFields} from './event.ts';
import type {GeoLocation} from './geo.ts';

/**
 * The largest upload the server will read. A long four-seat match logs
 * every order the AI seats gave as well as the player's, so these are
 * megabytes rather than kilobytes — but a body past this is not a replay
 * we want, and reading it to find out is the attack.
 */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/** How many recordings the shelf keeps, and how much room they may take
 * between them. Whichever bites first, the oldest go. */
export const MAX_STORED_REPLAYS = 500;
export const MAX_STORED_BYTES = 256 * 1024 * 1024;

/** Uploads one address may land in an hour. A match takes minutes, so this
 * is far above honest play and far below anything worth storing. */
export const MAX_UPLOADS_PER_HOUR = 20;

/** How a recording reached the server: a local sim's own log, or a seat's
 * copy of a relayed match. The client says which — the two are otherwise
 * indistinguishable, since a one-human room looks exactly like solo. */
export type ReplaySource = 'solo' | 'net';

/**
 * How the match stopped: played to a winner, or walked out of.
 *
 * Both are filed. A match people leave is not a failed recording — it is
 * the commoner event, and the one that says where a game loses someone —
 * so the shelf keeps the distinction rather than collecting only the
 * games that ended tidily. Networked matches are `decided` by
 * construction: the relay hands out a room's log only once its outcome
 * has nothing left to hide (rooms.ts, replayFor), so a seat that quits
 * mid-match is answered with nothing and files nothing.
 */
export type ReplayEnding = 'decided' | 'abandoned';

/** What the listing shows for one recording. Everything here is derived
 * from the replay itself at upload time, so the shelf never opens a
 * recording it is only naming. */
export interface ReplaySummary {
  id: string;
  /** When the server filed it (the client's own savedAt rides inside the
   * replay, and is not to be trusted with the ordering). */
  uploadedMs: number;
  /** Size of the stored replay's JSON, after screening. */
  bytes: number;
  source: ReplaySource;
  ending: ReplayEnding;
  /** The REPLAY_VERSION it was recorded under. A build that plays a
   * different number cannot watch it — the shelf says so rather than
   * offering a link that fails on arrival. */
  replayVersion: number;
  /** Where the recording stops. With TICK_MS this is the match's length. */
  endTick: number;
  seed: number;
  /** Which seat the recording watches through. */
  seat?: number;
  mission?: string;
  difficulty?: string;
  seats: {kind: string; difficulty?: string}[];
  /** Orders logged, all seats together — a rough measure of how busy the
   * match was, and the one number that separates a game played from a
   * game left running. */
  commands: number;
  /** Lines said at the table. Multiplayer only; solo has nobody to talk to. */
  chat: number;
  /** Roughly where the upload came from — which is where the human behind
   * `seat` was sitting, since a client files its own match. A place name
   * and never the address it was read off: the address is not stored.
   * Absent when it could not be placed, and on every recording filed
   * before the shelf asked. */
  location?: GeoLocation;
}

/**
 * Ids are minted here and nowhere else, and everything that takes one from
 * a URL checks it against this: an id is joined onto a directory path or
 * an R2 key, so it is the one place a request could otherwise name a file
 * outside the shelf.
 *
 * They sort chronologically as strings (`YYYYMMDD-HHMMSSsss-<rand>`, UTC),
 * so the sort that orders the shelf is the sort that orders the prune.
 */
const ID_RE = /^\d{8}-\d{9}-[0-9a-f]{6}$/;

export function isReplayId(raw: unknown): raw is string {
  return typeof raw === 'string' && ID_RE.test(raw);
}

export function mintReplayId(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  // To the millisecond, not the second: the ordering of the shelf and of
  // the prune is this string's sort, and two matches ending inside the
  // same second would otherwise be ranked by the random tail.
  const stamp =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-` +
    `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}` +
    String(now.getUTCMilliseconds()).padStart(3, '0');
  const tail = Array.from(crypto.getRandomValues(new Uint8Array(3)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  return `${stamp}-${tail}`;
}

/**
 * The two labels the client puts on an upload, taken at their word where
 * they are one of the values that exist and defaulted where they are not.
 *
 * Neither is worth a refusal: they are columns on a listing, and a
 * garbled one costs a sort key, while refusing over it would cost the
 * recording. `decided` is the safe default for the same reason it is the
 * one an older client sends by saying nothing — a match on the shelf at
 * least got as far as being filed.
 */
export function sourceFrom(params: URLSearchParams): ReplaySource {
  return params.get('source') === 'net' ? 'net' : 'solo';
}

export function endingFrom(params: URLSearchParams): ReplayEnding {
  return params.get('ending') === 'abandoned' ? 'abandoned' : 'decided';
}

/** The replay's own account of itself, for the shelf. Names rather than
 * enum numbers: the listing is read by a person, and the numbers are an
 * implementation detail of the sim that is free to move. */
export function summarize(
  id: string,
  replay: ReplayData,
  opts: {
    bytes: number;
    uploadedMs: number;
    source: ReplaySource;
    ending: ReplayEnding;
    location?: GeoLocation | null;
  },
): ReplaySummary {
  const {config} = replay;
  let commands = 0;
  for (const entry of replay.commands) commands += entry.commands.length;
  return {
    id,
    uploadedMs: opts.uploadedMs,
    bytes: opts.bytes,
    source: opts.source,
    ending: opts.ending,
    replayVersion: replay.replayVersion,
    endTick: replay.endTick,
    seed: config.seed,
    ...(config.myPlayerId !== undefined ? {seat: config.myPlayerId} : {}),
    ...(config.mission !== undefined
      ? {mission: missionDef(config.mission)?.key}
      : {}),
    ...(config.difficulty !== undefined
      ? {difficulty: difficultyDef(config.difficulty).key}
      : {}),
    seats: config.players.map(p => ({
      kind: p.kind === PlayerKind.ai ? 'ai' : 'human',
      ...(p.difficulty !== undefined
        ? {difficulty: difficultyDef(p.difficulty).key}
        : {}),
    })),
    commands,
    chat: replay.chat?.length ?? 0,
    ...(opts.location ? {location: opts.location} : {}),
  };
}

/** Log a recording's arrival; `more` is what only one of the stores knows. */
export function logUploaded(
  ip: string,
  summary: ReplaySummary,
  more: LogFields = {},
): void {
  const {location} = summary;
  logEvent(
    'replay_upload',
    `replay ${summary.id} uploaded ` +
      `(${summary.source}, ${summary.ending}, ${summary.endTick} ticks)`,
    {
      ip,
      ok: true,
      id: summary.id,
      source: summary.source,
      ending: summary.ending,
      replayVersion: summary.replayVersion,
      endTick: summary.endTick,
      bytes: summary.bytes,
      ...more,
      commands: summary.commands,
      seats: summary.seats.length,
      mission: summary.mission ?? null,
      difficulty: summary.difficulty ?? null,
      country: location?.country ?? null,
      region: location?.region ?? null,
      city: location?.city ?? null,
    },
  );
}
