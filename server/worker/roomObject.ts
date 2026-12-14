/**
 * One match, in a Durable Object of its own.
 *
 * The lobby object creates it when the host says go, near the players
 * (region.ts), and hands it the table: the settings, and a token for each
 * person. From then on this object owns the world exactly as the Node
 * server does — it ticks it on its own clock, sends every seat a filtered
 * view of it, and takes orders from the seats' sockets — through the same
 * relay.
 *
 * It writes itself down as it plays. There is no warning before a deploy
 * resets an object, nothing like the Node server's SIGTERM, so the match
 * is kept in the object's storage every few seconds and on every change of
 * who is at the table, and a reset object picks it up from there. A deploy
 * costs the players at most the last few seconds of play, and the clock is
 * rebased across the gap, the way a Node restore reads its outage: as a
 * pause.
 *
 * The same storage outlives the players: a table that has gone for good is
 * deleted by an alarm once nobody has come back for a while.
 */
import {DurableObject} from 'cloudflare:workers';
import type {LobbyConfig, SeatKind} from '../../src/protocol/lobby.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import {logMatchStart, Relay, type SocketsOf} from '../src/relay.ts';
import {
  roomFromRecord,
  roomToRecord,
  type PersistedRoom,
} from '../src/roomRecord.ts';
import {
  EMPTY_ROOM_TTL_MS,
  RoomTable,
  pumpRoom,
  type Room,
} from '../src/rooms.ts';
import {SignedOut} from './signedOut.ts';
import {acceptRelaySocket, accountFromHeader} from './socket.ts';

/** What the lobby hands over at the word go. */
export interface RoomInit {
  code: string;
  visibility: 'open' | 'closed';
  createdMs: number;
  config: LobbyConfig;
  /** The people at the table, in seat order, each with the token the lobby
   * is about to give them and the account (if any) that holds the seat. */
  seats: {token: string; userId?: string}[];
  /** The region asked for, for the log. */
  region?: string;
}

/** How often a running match is written down. The most play a reset can
 * cost. */
const SAVE_EVERY_MS = 10_000;

/** How often signed-in sockets are checked for having been open too long
 * (Relay.retireSockets). */
const RETIRE_EVERY_MS = 60_000;

/** A SQLite-backed object takes up to 8 MB per key and value; a snapshot is
 * stored in parts well under that, so no one match can outgrow it. */
const PART_BYTES = 1 << 20;

/** How the snapshot sits in storage: this record, then its parts. */
interface SnapshotHead {
  version: 1;
  savedMs: number;
  parts: number;
  /** When the last person left, so the countdown to deleting the room
   * survives the object being reset or evicted. */
  emptySinceMs?: number;
}

const HEAD_KEY = 'snapshot';
const partKey = (i: number): string => `snapshot/${i}`;

export class RoomObject extends DurableObject<Env> {
  readonly #table = new RoomTable();
  readonly #relay = new Relay(this.#table, {
    lobby: false,
    begin() {
      throw new Error('This server plays one match and seats no one.');
    },
    seatsChanged: room => this.#seatsChanged(room),
  });
  readonly #signedOut = new SignedOut(this.ctx.storage);
  #room: Room | undefined;
  #clock: ReturnType<typeof setInterval> | undefined;
  #lastSaveMs = 0;
  #lastRetireMs = 0;
  /** The world tick the last save wrote down. */
  #lastSaveTick = -1;
  /** Whether the snapshot taken since the match was decided is written, so
   * the decision itself is never what a reset loses. */
  #savedDecided = false;
  #parts = 0;
  /** The save being written, and whether another was asked for meanwhile:
   * saves never overlap, and the last one asked for always happens. */
  #saving: Promise<void> | undefined;
  #saveAgain = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Nothing reaches the object before the match it was playing is back.
    void ctx.blockConcurrencyWhile(() => this.#restore());
  }

  /** The lobby's handover: build the world and start the clock. */
  async init(init: RoomInit): Promise<{seats: {kind: SeatKind}[]}> {
    if (this.#room) throw new Error(`room ${init.code} is already playing`);
    const room = this.#table.createRoom(
      init.visibility,
      init.config,
      init.code,
    );
    room.createdMs = init.createdMs;
    for (const holder of init.seats) {
      this.#table.addSeat(room, 'human', null, holder);
    }
    this.#table.startMatch(room);
    // Nobody is connected yet: the clients come over from the lobby next.
    // A room nobody reaches is swept like any other.
    this.#table.deleteRoomIfDead(room);
    this.#room = room;
    logMatchStart(room, {region: init.region ?? null});
    await this.#save();
    await this.#scheduleSweep(room);
    this.#run();
    return {seats: room.seats.map(s => ({kind: s.kind}))};
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade') !== 'websocket') {
      return new Response('expected a websocket', {status: 426});
    }
    // A socket to a room that is not (or no longer) playing is still
    // answered, with the relay's own refusal: the client's rejoin finds
    // no seat and is told the match is over.
    return acceptRelaySocket(
      request,
      this.#relay,
      await this.#signedOut.vet(accountFromHeader(request), Date.now()),
    );
  }

  /** Close the sockets of an account, or of one session of it, at sign-out
   * (the lobby asks). Their seats wait, as for any socket gone. */
  async closeSockets(of: SocketsOf): Promise<void> {
    await this.#signedOut.mark(of, Date.now());
    this.#relay.closeSockets(of);
  }

  /** The countdown on an empty table. */
  async alarm(): Promise<void> {
    const room = this.#room;
    if (!room) {
      await this.ctx.storage.deleteAll();
      return;
    }
    this.#table.sweepRooms(Date.now());
    if (this.#table.size > 0) {
      await this.#scheduleSweep(room);
      return;
    }
    // Nothing may write the room back after it is deleted: the clock
    // stops, a save already under way lands first, and any later one finds
    // no room to write.
    this.#stop();
    this.#room = undefined;
    await this.#saving;
    await this.ctx.storage.deleteAll();
    console.log(`[serf] room ${room.code} swept`);
  }

  async #restore(): Promise<void> {
    const head = await this.ctx.storage.get<SnapshotHead>(HEAD_KEY);
    if (!head) return;
    try {
      const keys = Array.from({length: head.parts}, (_, i) => partKey(i));
      const parts = await this.ctx.storage.get<Uint8Array>(keys);
      const bytes = new Uint8Array(
        keys.reduce((n, k) => n + (parts.get(k)?.byteLength ?? 0), 0),
      );
      let at = 0;
      for (const key of keys) {
        const part = parts.get(key);
        if (!part) throw new Error(`snapshot part ${key} is missing`);
        bytes.set(part, at);
        at += part.byteLength;
      }
      const json = await inflate(bytes);
      const now = Date.now();
      const room = roomFromRecord(JSON.parse(json) as PersistedRoom, now);
      // The countdown runs from when the last person left, not from when
      // this object woke: a room that empties, is evicted and is woken by
      // its alarm must not start its five minutes over every time.
      room.emptySinceMs = head.emptySinceMs ?? now;
      this.#table.adoptRoom(room);
      this.#room = room;
      this.#parts = head.parts;
      this.#savedDecided = room.world?.outcome.state === MatchState.over;
      console.log(
        `[serf] room ${room.code} restored at tick ${room.world?.tick}`,
      );
      await this.#scheduleSweep(room);
      this.#run();
    } catch (err) {
      // A snapshot that cannot be read is a match that cannot come back;
      // keeping it would only fail the same way on every wake.
      console.error('[serf] room snapshot unreadable; dropping it:', err);
      await this.ctx.storage.deleteAll();
    }
  }

  /** The room's clock: as the Node server's, but for one room. */
  #run(): void {
    if (this.#clock !== undefined) return;
    this.#clock = setInterval(() => {
      const room = this.#room;
      if (!room) return;
      const now = Date.now();
      try {
        pumpRoom(room, now);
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
      const decided = room.world?.outcome.state === MatchState.over;
      if (
        // The decision is written down at once, and again a second later
        // for as long as that keeps failing.
        (decided && !this.#savedDecided && now - this.#lastSaveMs >= 1000) ||
        // Only when the world has moved: a decided match, or one whose
        // clock is stalled, has nothing new to write down.
        (now - this.#lastSaveMs >= SAVE_EVERY_MS &&
          room.world?.tick !== this.#lastSaveTick)
      ) {
        void this.#save();
      }
      if (now - this.#lastRetireMs >= RETIRE_EVERY_MS) {
        this.#lastRetireMs = now;
        this.#relay.retireSockets(now);
      }
    }, 10);
  }

  #stop(): void {
    if (this.#clock !== undefined) clearInterval(this.#clock);
    this.#clock = undefined;
  }

  #seatsChanged(room: Room): void {
    void this.#save().then(() => this.#scheduleSweep(room));
  }

  async #scheduleSweep(room: Room): Promise<void> {
    if (room.emptySinceMs === undefined) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    // A moment past the deadline, so the sweep finds it passed.
    await this.ctx.storage.setAlarm(
      room.emptySinceMs + EMPTY_ROOM_TTL_MS + 1000,
    );
  }

  /** Write the match down, whole, in place of the last copy — after the
   * save under way, if there is one. */
  #save(): Promise<void> {
    if (this.#saving) {
      this.#saveAgain = true;
      return this.#saving;
    }
    this.#saving = this.#write()
      .catch((err: unknown) => {
        console.error('[serf] room save failed:', err);
      })
      .finally(() => {
        this.#saving = undefined;
        if (this.#saveAgain) {
          this.#saveAgain = false;
          void this.#save();
        }
      });
    return this.#saving;
  }

  async #write(): Promise<void> {
    const room = this.#room;
    if (!room) return;
    this.#lastSaveMs = Date.now();
    // What this save holds, counted as saved only once it is written: a
    // failed write leaves the next one due.
    const tick = room.world?.tick ?? -1;
    const decided = room.world?.outcome.state === MatchState.over;
    let record: PersistedRoom | undefined;
    try {
      record = roomToRecord(room);
    } catch (err) {
      console.error(`[serf] room ${room.code} failed to persist:`, err);
      return;
    }
    if (!record) return;
    const bytes = await deflate(JSON.stringify(record));
    const parts = Math.ceil(bytes.byteLength / PART_BYTES);
    const entries: Record<string, unknown> = {};
    for (let i = 0; i < parts; i++) {
      // A copy, not a view: storage clones a view's whole buffer, so
      // every part would hold the entire snapshot.
      entries[partKey(i)] = bytes.slice(i * PART_BYTES, (i + 1) * PART_BYTES);
    }
    const head: SnapshotHead = {
      version: 1,
      savedMs: this.#lastSaveMs,
      parts,
      ...(room.emptySinceMs !== undefined
        ? {emptySinceMs: room.emptySinceMs}
        : {}),
    };
    entries[HEAD_KEY] = head;
    // One put is one transaction: the head never names parts that are not
    // the ones written with it.
    await this.ctx.storage.put(entries);
    if (this.#parts > parts) {
      const stale = [];
      for (let i = parts; i < this.#parts; i++) stale.push(partKey(i));
      await this.ctx.storage.delete(stale);
    }
    this.#parts = parts;
    this.#lastSaveTick = tick;
    if (decided) this.#savedDecided = true;
  }
}

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Response(stream).text();
}
