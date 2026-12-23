/**
 * The wire between the waiting room and the server: the match settings and
 * the lobby's messages, all JSON text frames. The host tunes the settings,
 * every seat watches, and the server builds the world from its own sanitized
 * copy. Nothing here is trusted off the wire: sanitizeLobbyConfig is the one
 * gate for settings.
 */
import {MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid.ts';
import {DEADLINE_CHOICES} from '../sim/defs/prestige.ts';
import {OMENS} from '../sim/defs/variety.ts';
import {screenVariety} from '../sim/systems/variety.ts';

export interface LobbyConfig {
  /** Computer seats to fill at match start. A joining human takes a chair
   * ahead of a computer. */
  ai: number;
  /** Worldgen seed. */
  seed: number;
  /** Playable side in tiles. Absent unless the host names one: the world
   * is then sized by how many sit down (sim/defs/mapGen.ts). */
  size?: number;
  /** 'easy', 'normal' or 'hard' for the computer seats; a word the sim does
   * not know is normal. */
  difficulty: string;
  /** The match is won by conquest alone. Absent or false: by conquest or
   * prestige. */
  conquestOnly?: boolean;
  /** The time limit in minutes, one of DEADLINE_CHOICES: then the seat in
   * the running with the most prestige wins. Absent: none. */
  deadline?: number;
  /** A home layout's key, or "random" (sim/defs/variety.ts). Absent: the
   * valley. */
  home?: string;
  /** Omens' keys, or "random". Absent: none. */
  omens?: readonly string[] | 'random';
}

type Clearable = 'size' | 'deadline' | 'home' | 'omens';

/** A change to the settings. A `size` of null goes back to sizing the map by
 * the seats, a `deadline` of null to no time limit, a `home` of null to the
 * valley and `omens` of null to none. */
export type LobbyPatch = Partial<Omit<LobbyConfig, Clearable>> & {
  [K in Clearable]?: LobbyConfig[K] | null;
};

/** How the lobby names who sits in a seat. */
export type SeatKind = 'human' | 'ai';

export interface LobbySeat {
  kind: SeatKind;
  connected: boolean;
  /** The display name of a signed-in player (docs/login.md). Absent for a
   * guest, whom the lobby calls "Guest", and for a computer. */
  name?: string;
}

/** One row of the room browser. */
export interface RoomListing {
  code: string;
  filled: number;
  total: number;
  /** Computer seats the host asked for. */
  ai: number;
  ageMs: number;
}

export type ClientLobbyMsg =
  | {t: 'list'}
  | {t: 'create'; open?: boolean; config?: unknown}
  | {t: 'join'; code: string}
  /** Host only. */
  | {t: 'config'; config?: unknown}
  /** Host only: listed in the room browser, or joined by code alone. */
  | {t: 'visibility'; open?: boolean}
  /** Host only. */
  | {t: 'start'}
  /** Sit back down in a running match. */
  | {t: 'rejoin'; token: string}
  | {t: 'debug'; enabled?: boolean}
  /** The page is hidden: keep the seat, stop the frames. */
  | {t: 'hidden'; hidden?: boolean}
  /** Ask for this seat's replay; answered once the match is decided. */
  | {t: 'replay'}
  | {t: 'chat'; text?: unknown};

export type ServerLobbyMsg =
  | {t: 'rooms'; rooms: RoomListing[]}
  | {
      t: 'room';
      code: string;
      yourSeat: number;
      seats: LobbySeat[];
      config: LobbyConfig;
      open: boolean;
    }
  | {
      t: 'begin';
      playerId: number;
      token: string;
      seats: {kind: SeatKind}[];
      /** Where the match is played, when that is not the server that
       * seated the table: on Cloudflare a room object of its own, placed
       * near the players (see matchRelayUrl). Absent on the Node server,
       * which plays every match itself. */
      room?: string;
    }
  | {t: 'rejoined'; playerId: number; seats: {kind: SeatKind}[]}
  | {t: 'peer'; playerId: number; connected: boolean}
  | {t: 'chat'; playerId: number; text: string}
  | {t: 'replay'; data: string | null}
  | {t: 'error'; message: string};

/** Where the relay answers. The Worker routes its sockets on this path,
 * and hands every other one to the game's static files; the Node server
 * answers on any path. */
export const RELAY_PATH = '/relay';

/**
 * A relay address as someone wrote it (?relay=, VITE_RELAY_URL), sent to
 * the relay's own path when it names only a host. An address with a path
 * of its own is taken as it is.
 */
export function relayEndpoint(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  if (url.pathname === '/' || url.pathname === '') url.pathname = RELAY_PATH;
  return url.href;
}

/**
 * The socket address of the match a 'begin' named, from the relay's own.
 * The room id is the server's word, so it is held to the shape the server
 * makes (a Durable Object id) before it goes into a URL.
 */
export function matchRelayUrl(
  relayUrl: string,
  room: string | undefined,
): string {
  if (room === undefined || !/^[0-9a-f]{64}$/.test(room)) return relayUrl;
  // Onto the path, wherever a query or fragment sits after it.
  const url = new URL(relayUrl);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/room/${room}`;
  return url.href;
}

/** Seats at the table, people and computers together. */
export const MAX_SEATS = 4;

export const DEFAULT_SEED = 17;

export function defaultLobbyConfig(): LobbyConfig {
  return {
    ai: 0,
    seed: DEFAULT_SEED,
    difficulty: 'normal',
  };
}

/** Lay an untrusted patch over a good config: unknown and wrong-typed fields
 * are ignored and numbers clamped. */
export function sanitizeLobbyConfig(
  base: LobbyConfig,
  patch: unknown,
): LobbyConfig {
  const out = {...base};
  if (typeof patch !== 'object' || patch === null) return out;
  const p = patch as Record<string, unknown>;
  if (typeof p.ai === 'number' && Number.isFinite(p.ai)) {
    out.ai = Math.max(0, Math.min(MAX_SEATS - 1, Math.floor(p.ai)));
  }
  if (typeof p.seed === 'number' && Number.isFinite(p.seed)) {
    out.seed = p.seed | 0;
  }
  if (p.size === null) delete out.size;
  else if (typeof p.size === 'number' && Number.isFinite(p.size)) {
    // Even, as the world builder will make it.
    out.size =
      Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.floor(p.size))) & ~1;
  }
  if (typeof p.difficulty === 'string' && p.difficulty.length <= 24) {
    out.difficulty = p.difficulty;
  }
  if (typeof p.conquestOnly === 'boolean') out.conquestOnly = p.conquestOnly;
  if (p.deadline === null) delete out.deadline;
  else if (
    typeof p.deadline === 'number' &&
    DEADLINE_CHOICES.includes(p.deadline)
  ) {
    out.deadline = p.deadline;
  }
  if (p.home === null) delete out.home;
  if (p.omens === null) delete out.omens;
  // Known keys only, each omen once: the world drops any that disagree.
  const {home, omens} = screenVariety(
    p.home,
    Array.isArray(p.omens)
      ? [...new Set(p.omens)].slice(0, OMENS.length)
      : p.omens,
  );
  if (home !== undefined) out.home = home;
  if (omens !== undefined) out.omens = omens;
  return out;
}
