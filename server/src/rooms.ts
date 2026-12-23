import {
  MAX_SEATS,
  type LobbyConfig,
  type RoomListing,
  type SeatKind,
} from '../../src/protocol/lobby.ts';
import {
  REPLAY_FORMAT,
  serializeReplay,
  type ReplayData,
} from '../../src/protocol/replay.ts';
import {landscapeMemory} from '../../src/protocol/seatMemory.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import {AiSeats} from '../../src/sim/aiSeats.ts';
import type {SimCommand} from '../../src/sim/commands.ts';
import {createWorld, type WorldConfig} from '../../src/sim/create.ts';
import {
  difficultyDef,
  parseDifficultyId,
} from '../../src/sim/defs/difficulty.ts';
import {TICK_MS} from '../../src/sim/defs/time.ts';
import type {GameEvent} from '../../src/sim/events.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {wonByPrestige} from '../../src/sim/systems/prestige.ts';
import {tickWorld, type PlayerCommand} from '../../src/sim/tick.ts';
import type {MapDelta, World} from '../../src/sim/world.ts';
import {logEvent} from './event.ts';
import {SeatView, recomputeVision, sendHot, sendStruct} from './sync.ts';

export {TICK_MS};

/**
 * A pump that woke up very late (GC, a suspended container) must not try to
 * simulate the whole gap in one go. Ticks are ~0.05 ms, so ten per 10 ms pump
 * still catches up 50x faster than real time.
 */
const MAX_CATCHUP = 10;

/**
 * Ticks between visibility recomputes. Stamping sight circles for every
 * seat is the most expensive thing the server does per room — far more
 * than the tick itself — and units cross a fraction of a tile in this
 * time, so recomputing at every tick buys nothing a player could notice.
 * The renderer throttles its own fog to ~12 Hz for the same reason.
 */
const VISION_INTERVAL = 2;

/**
 * What a seat needs of its socket. Node's `ws` and the Workers runtime's
 * WebSocket both fit it (the Worker wraps its own, see worker/socket.ts),
 * so nothing that sends frames knows which one it is talking to.
 */
export interface SeatSocket {
  /** 1 is OPEN in both runtimes. */
  readonly readyState: number;
  /** Bytes queued and not yet sent. The Workers runtime does not say, and
   * reports 0. */
  readonly bufferedAmount: number;
  send(data: string | Uint8Array): void;
  /** Cut it now, without the closing handshake: what a stalled client
   * gets (see sync.ts). */
  terminate(): void;
}

export const SOCKET_OPEN = 1;

/** Who a seat belongs to: the account (none for a guest), and the token
 * when one was already given out. */
export interface SeatHolder {
  name?: string;
  userId?: string;
  token?: string;
}

export interface Seat {
  playerId: number;
  kind: SeatKind;
  /** The display name of the account sitting here; absent for a guest
   * and a computer. */
  name?: string;
  /** The account that took this seat; absent for a guest and a computer.
   * Only that account may rejoin it (docs/login.md). */
  userId?: string;
  token: string;
  ws: SeatSocket | null;
  lastSeq: number;
  /** Unit orders this seat may still give (see ORDER_RATE), as of
   * `budgetTick`. Unset is a full budget: a seat, or a restored room,
   * starts with one. */
  budget?: number;
  budgetTick?: number;
  connected: boolean;
  /** The page behind this socket reports itself hidden (a backgrounded
   * phone). The seat keeps its chair and its socket — this is a battery
   * saver, not a disconnect — but no frames are sent until it returns,
   * when one init frame catches it up. Cleared on every fresh bind. */
  hidden?: boolean;
  /** What this seat has observed, and what it has been told. Created when
   * the match starts — a lobby seat has nothing to see yet, and an AI seat
   * never gets one: its brain reads the world directly, so a filtered view
   * would only be recomputed for nobody. */
  view?: SeatView;
  /** Debug overlay open on this seat's client ({t:'debug'} message) — only
   * then do its struct frames carry the overlay. */
  wantsDebug?: boolean;
}

/** Cap on a listing response — the browser has no pagination. */
const LIST_LIMIT = 20;

/**
 * Orders one client may submit in a single frame. A frame is one click's
 * worth of intent — the UI never sends more than a handful — so this is
 * only ever reached by something that is not playing the game.
 */
export const MAX_COMMANDS_PER_FRAME = 32;

/** Re-exported for index.ts; the number itself lives with the lobby wire
 * contract, which the client shares. */
export {MAX_SEATS};

export interface Room {
  code: string;
  state: 'lobby' | 'running';
  /** Open rooms are listed for anyone to join; closed ones need the code. */
  visibility: 'open' | 'closed';
  createdMs: number;
  /**
   * Match settings, host-edited from the War Council until the match
   * starts. Always a sanitized copy — the world is built from this, never
   * from anything straight off the wire.
   */
  config: LobbyConfig;
  /** In the lobby these are the humans only; the AI seats config asks for
   * are materialized at startMatch, so a joining human always outranks
   * a computer for a chair. */
  seats: Seat[];
  /**
   * The authoritative world. It exists only here — clients receive filtered
   * views of it and never simulate, which is what makes information cheating
   * impossible rather than merely inconvenient.
   */
  world?: World;
  /** Brains for this room's AI seats, run in-process next to the world. */
  ai?: AiSeats;
  /**
   * The match's replay log, written as it happens (see src/protocol/replay.ts):
   * what the world booted from plus every command each tick executed, the
   * AI seats' moves included — playback never re-runs the brains, so the
   * AI is free to change between builds. Started by startMatch and carried
   * through deploy snapshots while the version holds (persist.ts); a
   * cross-version restore rebases onto the snapshot world instead, since
   * the new sim cannot be trusted to re-simulate the old ticks. Handed out
   * by replayFor, and only once the match is decided — before that the log
   * is a full-information view of a fogged world.
   */
  replay?: {
    replayVersion: number;
    config: ReplayData['config'];
    loadData?: string;
    /** Beside a rebased loadData: each seat's explored grid as of that
     * snapshot, packed, indexed by playerId. Fog is per seat, so the
     * requester's is the one that ships — a replay must show the seat its
     * own memory of the map, never another's. */
    exploredBySeat?: string[];
    commands: ReplayData['commands'];
    /** What was said at the table, under the tick it arrived on. Optional
     * because a snapshot from before chat was recorded carries none. */
    chat?: ReplayData['chat'];
  };
  matchStartMs?: number;
  /** Mirrors world.tick; -1 until the match starts (the PONG sentinel). */
  closedTick: number;
  /** Orders accepted since the last tick; applied at the next one. */
  queued: PlayerCommand[];
  lastVisionTick: number;
  /** Rolling cost of a pump, in ms — what says whether this process has room
   * for more matches. See serverStats(). */
  pumpMsAvg: number;
  pumpMsPeak: number;
  /** Pumps that threw, for log rate-limiting (see the clock in index.ts). */
  pumpErrors?: number;
  /** When the last human disconnected (running rooms only; sweep target). */
  emptySinceMs?: number;
}

/**
 * The exact WorldConfig this room's match is built from — one function so
 * the world and its replay log can never describe two different matches.
 * Requires the AI seats to be materialized already (playerId order is the
 * players array).
 */
export function matchWorldConfig(room: Room): WorldConfig {
  return {
    seed: room.config.seed,
    // A running (or restored) world already knows its size; before the
    // match starts, the sanitized lobby setting is the promise.
    mapSize: room.world?.map.play ?? room.config.size,
    players: room.seats.map(s => ({
      // The lobby speaks in words on the wire (a room message is meant to
      // be readable in a log); the sim takes the number.
      kind: s.kind === 'ai' ? PlayerKind.ai : PlayerKind.human,
    })),
    // One tier for the table; an unknown word is the sim's normal.
    difficulty: parseDifficultyId(room.config.difficulty),
    conquestOnly: room.config.conquestOnly,
    ...(room.config.deadline !== undefined
      ? {deadlineMinutes: room.config.deadline}
      : {}),
    ...(room.config.home !== undefined ? {home: room.config.home} : {}),
    ...(room.config.omens !== undefined ? {omens: room.config.omens} : {}),
    // Cheats are a single-player affair; a networked world never honors them.
    adminEnabled: false,
  };
}

/**
 * Unit orders a seat may give per second, and at once. An order costs one,
 * and one more for each unit it names: the units are what a tick pays for
 * (each one ordered to walk is a path search), and an order naming none is
 * nearly free. A whole army of the most units one order can name
 * (MAX_ORDER_UNITS) goes at once, and a few more right after; a client in
 * a loop gets this much a second and no more, where it once got hundreds
 * of searches a tick. The budget is per seat, so no seat's orders can
 * crowd out another's.
 */
export const ORDER_RATE = 1024;
export const ORDER_BURST = 2048;

/** The order as the tick will take it: each unit it names once, and only
 * the seat's own, which are all a handler acts on (ownership never
 * changes). What a client names besides costs nothing and is kept in no
 * replay. */
function ownOrder(world: World, playerId: number, cmd: SimCommand): SimCommand {
  if (!('unitIds' in cmd)) return cmd;
  const unitIds = [...new Set(cmd.unitIds)].filter(
    id => world.units.get(id)?.owner === playerId,
  );
  return {...cmd, unitIds};
}

/**
 * Queue a client's orders for the next tick. `seq` only guards against
 * duplicates on a reconnect — ordering within a tick is by seat, and the
 * playerId is stamped here from the authenticated seat, never trusted from
 * the wire. Orders past the seat's budget are dropped.
 */
export function queueCommands(
  room: Room,
  seat: Seat,
  seq: number,
  commands: SimCommand[],
): void {
  const world = room.world;
  if (!world) return;
  if (seq <= seat.lastSeq) return; // already applied (reconnect replay)
  if (isDecided(room)) return; // nothing will ever apply them
  seat.lastSeq = seq;
  // Refilled by the match's own clock, so a paused or restored match
  // gives no more than it plays.
  const refill =
    ((world.tick - (seat.budgetTick ?? 0)) * ORDER_RATE * TICK_MS) / 1000;
  let budget = Math.min(ORDER_BURST, (seat.budget ?? ORDER_BURST) + refill);
  for (const raw of commands) {
    const cmd = ownOrder(world, seat.playerId, raw);
    const cost = 1 + ('unitIds' in cmd ? cmd.unitIds.length : 0);
    if (cost > budget) break;
    budget -= cost;
    room.queued.push({playerId: seat.playerId, cmd});
  }
  seat.budget = budget;
  seat.budgetTick = world.tick;
}

/**
 * How long a pump may take before it is worth complaining about. A room
 * costs well under a millisecond; ticking is only a fraction of the 50 ms
 * budget, and this process ticks every room on one thread, so a room that
 * regularly runs long is the signal that the box is full.
 */
const SLOW_PUMP_MS = 8;

function isDecided(room: Room): boolean {
  return room.world?.outcome.state === MatchState.over;
}

/**
 * Pump a room on its clock. One that manages to throw despite the screening
 * at the socket boundary loses its own tick, and nothing else: an uncaught
 * error would stop the interval, and freeze every match on it.
 */
export function pumpSafely(room: Room, nowMs: number): void {
  try {
    pumpRoom(room, nowMs);
  } catch (err) {
    room.pumpErrors = (room.pumpErrors ?? 0) + 1;
    // Loud the first time, then occasionally: this fires at 100 Hz.
    if (room.pumpErrors === 1 || room.pumpErrors % 1000 === 0) {
      console.error(
        `[serf] room ${room.code} pump failed (x${room.pumpErrors}):`,
        err,
      );
    }
  }
}

/** Advance the world to wall-clock time and broadcast what changed. */
export function pumpRoom(room: Room, nowMs: number): void {
  const world = room.world;
  if (room.state !== 'running' || !world || room.matchStartMs === undefined)
    return;
  // A decided match stands still: its replay ends where it was decided, and
  // the pump that decided it has told every seat. Whoever comes back later
  // is told by the init frame.
  if (world.outcome.state === MatchState.over) return;
  const target = Math.floor((nowMs - room.matchStartMs) / TICK_MS);
  if (target <= world.tick) return;
  // In a Worker the clock stands still while code runs, so this reads 0
  // there and the slow-pump warning never fires: Cloudflare's own CPU
  // metrics are the measure of a room object.
  const startedAt = performance.now();

  const ticks = Math.min(target - world.tick, MAX_CATCHUP);
  const deltas: MapDelta[] = [];
  const events: GameEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const commands = room.queued;
    room.queued = [];
    // Brains decide from the state this tick starts in, and their orders
    // go in with the players' — no frame of hindsight.
    if (room.ai) commands.push(...room.ai.decide(world));
    // Log everything this tick executes, the AI's moves included, under
    // the tick it applies on — playback replays the log verbatim rather
    // than re-running the brains.
    if (room.replay && commands.length > 0) {
      room.replay.commands.push({tick: world.tick, commands: commands.slice()});
    }
    tickWorld(world, commands);
    // Drain every tick of the burst: these are outboxes, and the next tick
    // would otherwise pile onto news nobody has been handed yet.
    deltas.push(...world.pendingDeltas.splice(0));
    events.push(...world.pendingEvents.splice(0));
    // (Asked through the room: tickWorld changes what was narrowed above.)
    if (isDecided(room)) break;
  }
  room.closedTick = world.tick;

  const decided = isDecided(room);
  if (decided) {
    room.queued = [];
    logEvent(
      'match_end',
      `room ${room.code}: ` +
        (world.outcome.winner < 0
          ? 'nobody won'
          : `seat ${world.outcome.winner} won`),
      {
        room: room.code,
        winner: world.outcome.winner,
        prestige: wonByPrestige(world.outcome),
        tick: world.tick,
      },
    );
  }

  if (decided || world.tick - room.lastVisionTick >= VISION_INTERVAL) {
    room.lastVisionTick = world.tick;
    recomputeVision(room);
  }

  // Exactly one hot frame per burst. The renderer reads movement by diffing
  // the two newest frames, so a duplicated tick reads as "standing still".
  sendHot(room);
  sendStruct(room, deltas, events);

  const took = performance.now() - startedAt;
  // Exponential average: one slow pump is a GC pause, a sustained one is a
  // capacity problem, and only the second is worth acting on.
  room.pumpMsAvg =
    room.pumpMsAvg === 0 ? took : room.pumpMsAvg * 0.9 + took * 0.1;
  if (took > room.pumpMsPeak) room.pumpMsPeak = took;
  if (room.pumpMsAvg > SLOW_PUMP_MS) {
    console.warn(
      `[serf] room ${room.code} pumps slowly: ${room.pumpMsAvg.toFixed(1)}ms avg ` +
        `(${room.seats.length} seats, tick ${world.tick})`,
    );
    room.pumpMsAvg = 0; // re-arm rather than warn every pump
  }
}

/**
 * One seat's copy of the room's replay, serialized for the wire — or null
 * while the match is still being played. The gate is the whole security
 * story: the log plus the config reconstructs the entire world at every
 * tick, so handing it out mid-match would hand out everything the fog
 * exists to withhold. Once the outcome is decided there is nothing left to
 * protect. myPlayerId is stamped per request, so playback opens on the
 * requester's own seat.
 */
export function replayFor(room: Room, seat: Seat): string | null {
  const world = room.world;
  if (!world || !room.replay || world.outcome.state !== MatchState.over)
    return null;
  // replayVersion right after format — readReplayVersion scans only the
  // head of the file for it.
  return serializeReplay({
    format: REPLAY_FORMAT,
    replayVersion: room.replay.replayVersion,
    savedAt: new Date().toISOString(),
    config: {...room.replay.config, myPlayerId: seat.playerId},
    ...(room.replay.loadData !== undefined
      ? {loadData: room.replay.loadData}
      : {}),
    ...(room.replay.exploredBySeat?.[seat.playerId]
      ? {explored: room.replay.exploredBySeat[seat.playerId]}
      : {}),
    commands: room.replay.commands,
    ...(room.replay.chat && room.replay.chat.length > 0
      ? {chat: room.replay.chat}
      : {}),
    endTick: world.tick,
  });
}

/**
 * Write a line of chat into the room's replay, under the tick the world is
 * at when it arrives — the same clock the commands are logged on, so
 * playback says it where the match heard it. Nothing before the match
 * starts: the lobby's talk is not part of the match it precedes.
 */
export function recordChat(room: Room, playerId: number, text: string): void {
  const world = room.world;
  if (!world || !room.replay || room.state !== 'running') return;
  (room.replay.chat ??= []).push({tick: world.tick, playerId, text});
}

/**
 * What the match actually plays at, for the log. The lobby screens the
 * difficulty's shape only, so a word no tier answers to reads as what the
 * sim does with it: normal.
 */
export function matchSummary(room: Room): {difficulty: string; ai: number} {
  const tier = room.world
    ? parseDifficultyId(room.config.difficulty)
    : undefined;
  return {
    difficulty: tier ? difficultyDef(tier).key : 'normal',
    ai: room.world?.players.filter(p => p.kind === PlayerKind.ai).length ?? 0,
  };
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/** How long a running room with nobody connected is kept for a rejoin. */
export const EMPTY_ROOM_TTL_MS = 5 * 60_000;

/**
 * The rooms one server holds, and the seat tokens that lead into them. The
 * Node relay keeps one table for the whole process; on Cloudflare the lobby
 * object keeps one for the rooms still gathering, and each room object one
 * holding its single match. A table is plain state: several of them can
 * share an isolate, which Durable Objects of one script do, without seeing
 * each other's rooms.
 */
export class RoomTable {
  readonly #rooms = new Map<string, Room>();
  /** Every seat by its token. Rejoins spike exactly when the server is
   * busiest (every client reconnect-loops through a deploy), and the token
   * is client-controlled — a scan over rooms × seats per attempt was both
   * the slow path and the cheap way to make the server walk it. */
  readonly #seatsByToken = new Map<string, {room: Room; seat: Seat}>();
  /** Matches begun since this table was made. Resets with every deploy, so
   * it is a health-check curiosity; the durable count is the log's
   * match_start lines. */
  #matchesStarted = 0;

  [Symbol.iterator](): IterableIterator<Room> {
    return this.#rooms.values();
  }

  get size(): number {
    return this.#rooms.size;
  }

  /** A room code no room in this table has. Codes are only unique within
   * a table: the Cloudflare lobby hands its rooms over to room objects at
   * 'begin', and from then on the code is a label and the object id the
   * address. */
  #makeCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.#rooms.has(code)) return code;
    }
  }

  createRoom(
    visibility: 'open' | 'closed',
    config: LobbyConfig,
    code = this.#makeCode(),
  ): Room {
    const room: Room = {
      code,
      state: 'lobby',
      visibility,
      createdMs: Date.now(),
      config,
      seats: [],
      closedTick: -1,
      queued: [],
      lastVisionTick: -1,
      pumpMsAvg: 0,
      pumpMsPeak: 0,
    };
    this.#rooms.set(room.code, room);
    return room;
  }

  getRoom(code: string): Room | undefined {
    return this.#rooms.get(code.toUpperCase());
  }

  /**
   * Seat a room rebuilt from a persistence record (see persist.ts). Refused
   * when the code is already live: the snapshot is data off disk, and two
   * rooms under one code would cross their seat tokens.
   */
  adoptRoom(room: Room): boolean {
    if (this.#rooms.has(room.code)) return false;
    this.#rooms.set(room.code, room);
    for (const seat of room.seats) {
      this.#seatsByToken.set(seat.token, {room, seat});
    }
    return true;
  }

  findSeatByToken(token: string): {room: Room; seat: Seat} | undefined {
    return this.#seatsByToken.get(token);
  }

  /** A new chair at the end of the table, for `who` sits in it. A `token`
   * is for a seat that was already promised one elsewhere: the lobby
   * object's, handed on with the room to the object that plays the match. */
  addSeat(
    room: Room,
    kind: SeatKind,
    ws: SeatSocket | null,
    who: SeatHolder = {},
  ): Seat {
    const seat: Seat = {
      playerId: room.seats.length,
      kind,
      ...(who.name !== undefined ? {name: who.name} : {}),
      ...(who.userId !== undefined ? {userId: who.userId} : {}),
      token: who.token ?? crypto.randomUUID(),
      ws,
      lastSeq: -1,
      connected: ws !== null,
    };
    room.seats.push(seat);
    this.#seatsByToken.set(seat.token, {room, seat});
    return seat;
  }

  /**
   * Take a chair away again — a lobby seat whose occupant left for another
   * room. Only ever a lobby operation: playerId is the index into the world
   * the match will build, so the remaining seats renumber, which a running
   * room could not survive.
   */
  removeSeat(room: Room, seat: Seat): void {
    const at = room.seats.indexOf(seat);
    if (at < 0) return;
    room.seats.splice(at, 1);
    this.#seatsByToken.delete(seat.token);
    room.seats.forEach((s, i) => (s.playerId = i));
  }

  /** The one door out of the table, so the token index can never leak a
   * deleted room's seats. */
  dropRoom(room: Room): void {
    if (this.#rooms.get(room.code) !== room) return;
    this.#rooms.delete(room.code);
    for (const seat of room.seats) this.#seatsByToken.delete(seat.token);
  }

  /** Build the world and start the clock. The server generates it from the
   * room's own sanitized settings: with one simulator there is no
   * cross-engine worldgen risk, and no blob to ship. */
  startMatch(room: Room): void {
    this.#matchesStarted++;
    // The computer seats the host asked for, minus the chairs humans took —
    // AI fills in, it never holds a seat against a person.
    const aiFill = Math.max(
      0,
      Math.min(room.config.ai, MAX_SEATS - room.seats.length),
    );
    for (let i = 0; i < aiFill; i++) this.addSeat(room, 'ai', null);
    const config = matchWorldConfig(room);
    room.world = createWorld(config);
    room.replay = {
      replayVersion: REPLAY_VERSION,
      // Asked again now that there is a world: the log names the size the
      // match was built at, whoever chose it.
      config: matchWorldConfig(room),
      commands: [],
    };
    room.ai = new AiSeats(room.world);
    room.state = 'running';
    room.closedTick = 0;
    room.matchStartMs = Date.now();
    // Human seats only: recomputing vision is the most expensive thing the
    // server does per room, and an AI seat would never consume its view —
    // the brain reads the world directly, and no socket ever asks for its
    // frames.
    for (const seat of room.seats) {
      if (seat.kind === 'human') {
        seat.view = new SeatView(landscapeMemory(room.world));
      }
    }
    // Seats must be able to see their own starting village before the first
    // frame goes out, or the opening init would arrive with an empty map.
    recomputeVision(room);
  }

  /** Lobby rooms die at once when the last human leaves; running matches
   * linger — there is a window where every lobby socket has closed and no
   * worker socket has bound yet (match start), and disconnected players may
   * rejoin by token. */
  deleteRoomIfDead(room: Room): void {
    if (room.seats.some(s => s.kind === 'human' && s.connected)) {
      room.emptySinceMs = undefined;
      return;
    }
    if (room.state === 'lobby') this.dropRoom(room);
    else room.emptySinceMs ??= Date.now();
  }

  /** Sweep long-abandoned running rooms. */
  sweepRooms(nowMs: number): void {
    for (const room of this.#rooms.values()) {
      if (
        room.emptySinceMs !== undefined &&
        nowMs - room.emptySinceMs > EMPTY_ROOM_TTL_MS
      ) {
        this.dropRoom(room);
      }
    }
  }

  /**
   * Rooms a stranger may join: still in the lobby, and open. A room that
   * has started drops out of the list by construction — its state is
   * 'running' — which is what keeps the browser self-cleaning alongside
   * deleteRoomIfDead.
   *
   * The room code is the identity. There are no player names anywhere in
   * the sim, and inventing one here would be inventing a whole social
   * feature.
   */
  listOpenRooms(nowMs: number): RoomListing[] {
    const out: RoomListing[] = [];
    for (const room of this.#rooms.values()) {
      if (room.state !== 'lobby' || room.visibility !== 'open') continue;
      out.push({
        code: room.code,
        // Lobby seats are all human, and AI only fills what stays empty, so
        // a human can always join until the table itself is full.
        filled: room.seats.length,
        total: MAX_SEATS,
        ai: room.config.ai,
        ageMs: Math.max(0, nowMs - room.createdMs),
      });
    }
    // Newest first, then capped — a player wants the room someone just made.
    out.sort((a, z) => a.ageMs - z.ageMs);
    return out.slice(0, LIST_LIMIT);
  }

  /** A snapshot for /health: is this server comfortable? */
  serverStats(): {
    rooms: number;
    running: number;
    seats: number;
    matchesStarted: number;
    pumpMsAvg: number;
    pumpMsPeak: number;
  } {
    let running = 0;
    let seats = 0;
    let avg = 0;
    let peak = 0;
    for (const room of this.#rooms.values()) {
      seats += room.seats.length;
      if (room.state !== 'running') continue;
      running++;
      avg += room.pumpMsAvg;
      peak = Math.max(peak, room.pumpMsPeak);
    }
    return {
      rooms: this.#rooms.size,
      running,
      seats,
      matchesStarted: this.#matchesStarted,
      pumpMsAvg: running > 0 ? Number((avg / running).toFixed(3)) : 0,
      pumpMsPeak: Number(peak.toFixed(3)),
    };
  }
}
