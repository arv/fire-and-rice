/**
 * The relay's side of the socket protocol, without the socket server: what
 * each lobby message and binary frame does to a table of rooms. Lobby
 * traffic is JSON text frames; in-match traffic is the binary protocol from
 * src/protocol/state.ts.
 *
 * It runs in two hosts. The Node server (index.ts) keeps one relay over one
 * table for the whole process, and starts matches in place. On Cloudflare
 * (worker/) the lobby object keeps one for the rooms still gathering and
 * hands each match, at 'start', to a room object of its own, whose relay
 * only ever seats the players of that one match. `RelayHost` is the whole
 * difference between them.
 */
import {sanitizeChatText} from '../../src/protocol/chat.ts';
import {
  defaultLobbyConfig,
  sanitizeLobbyConfig,
  type ClientLobbyMsg,
  type LobbySeat,
  type SeatKind,
  type ServerLobbyMsg,
} from '../../src/protocol/lobby.ts';
import {decodeState, encodePong} from '../../src/protocol/state.ts';
import {sanitizeCommands} from '../../src/sim/commands.ts';
import {budgetAddress} from './address.ts';
import {logEvent, type ClientFields} from './event.ts';
import {
  MAX_COMMANDS_PER_FRAME,
  MAX_SEATS,
  SOCKET_OPEN,
  matchSummary,
  queueCommands,
  recordChat,
  replayFor,
  type Room,
  type RoomTable,
  type Seat,
  type SeatHolder,
  type SeatSocket,
} from './rooms.ts';
import {sendInit} from './sync.ts';

/** A client's socket, as the relay drives it. */
export interface RelaySocket extends SeatSocket {
  close(): void;
}

/** The account behind a socket, as the host read it from the session
 * cookie when the socket opened (the Worker's; never on the Node server). */
export interface ConnAccount {
  userId: string;
  /** The SHA-256 of the session's token, as `sessions` keys it. */
  session: string;
  /** The display name, for the seat. */
  name: string;
  /** When the session runs out: its sockets are closed then (see
   * `Relay.retireSockets`). */
  expiresMs: number;
}

/** How long a signed-in socket stays open before it is closed (see
 * `Relay.retireSockets`); the page opens a new one at once. */
export const ACCOUNT_SOCKET_MAX_MS = 24 * 60 * 60 * 1000;

/** Which sockets to close: an account's, or only one session's of it. */
export interface SocketsOf {
  userId: string;
  /** Only this session's sockets (signing out); every session's if absent
   * (the account's deletion). */
  session?: string;
}

/** One client connection and what it holds. */
export interface Conn {
  readonly ws: RelaySocket;
  room?: Room;
  seat?: Seat;
  /** Per-host socket number: what ties one connection's log lines
   * together, so 'who made room X' is one filter away. */
  readonly id: number;
  /** Where the socket came from, as logged with every action it takes. */
  readonly client: ClientFields;
  /** Absent for a guest, and always on the Node server. */
  readonly account?: ConnAccount;
  readonly openedMs: number;
  /** Last time this socket asked for the room list (rate limiting). */
  lastListMs?: number;
  /** Last time this socket said something to its table (rate limiting). */
  lastChatMs?: number;
}

/** A match as it began: where its players go next, and who sits where. */
export interface Begun {
  /** The address of the room object now playing it, for the clients'
   * match sockets. Absent when the match plays in this same relay. */
  route?: string;
  seats: {kind: SeatKind}[];
}

export interface RelayHost {
  /** Seats players at gathering tables (list, create, join, config,
   * visibility, start). A room object, which only ever plays the match it
   * was handed, refuses them. */
  readonly lobby: boolean;
  /**
   * Start a gathered room's match. Node builds the world right here; the
   * Worker's lobby hands the room to a room object placed near its players
   * and answers with that object's address. While it runs the room is
   * closed to new players and further settings; if it throws, the room
   * goes back to gathering and the host is told why.
   */
  begin(room: Room, conns: readonly Conn[]): Begun | Promise<Begun>;
  /** A seat came or went (a room object writes itself down then). */
  seatsChanged?(room: Room): void;
}

/** The largest frame a client may send. The biggest honest one is a full
 * frame of orders each naming an army. The Node server has ws enforce it
 * (index.ts); the relay checks it again for hosts whose sockets do not. A
 * text frame is measured in characters, which at most triples in bytes. */
export const MAX_CLIENT_FRAME = 256 * 1024;

/** Minimum gap between {t:'list'} requests on one socket. The menu polls at
 * 3s; this only bites on a client that is misbehaving. */
const LIST_MIN_GAP_MS = 1000;

/** Minimum gap between {t:'chat'} lines on one socket. Nobody types two
 * lines in a quarter second; a script can, and every line it sends is a
 * toast on three other screens. Silently dropped rather than an error —
 * an error costs the seat its socket, which is too much for talking. */
const CHAT_MIN_GAP_MS = 250;

/** How many matches one address may begin in START_WINDOW_MS. Each is a
 * world ticking for at least EMPTY_ROOM_TTL_MS, in an object of its own on
 * Cloudflare, so a client starting tables in a loop costs real money. A
 * table needs one start, so this is many matches; a house or a LAN party
 * behind one address has room to play. Counted per address rather than
 * per socket: a socket is free to open. */
export const START_LIMIT = 10;
export const START_WINDOW_MS = 10 * 60_000;

/** A signed-in socket kept past its session, or past ACCOUNT_SOCKET_MAX_MS. */
function overdue({account, openedMs}: Conn, nowMs: number): boolean {
  return (
    account !== undefined &&
    (nowMs >= account.expiresMs || nowMs - openedMs >= ACCOUNT_SOCKET_MAX_MS)
  );
}

/** The account a socket would seat, if it is signed in. */
function holder({account}: Conn): SeatHolder {
  return account ? {name: account.name, userId: account.userId} : {};
}

export function sendJson(ws: SeatSocket, msg: ServerLobbyMsg): void {
  // Simultaneous disconnects race the close callbacks: a seat can still
  // read `connected` while its socket is already CLOSING. A send on a
  // socket that is not open goes nowhere, and this says so out loud.
  if (ws.readyState !== SOCKET_OPEN) return;
  ws.send(JSON.stringify(msg));
}

/** The 'match_start' line, written where the world is built. `table`, for
 * a host that plays many matches, adds how many it has started; a room
 * object only ever starts one, so it passes none. */
export function logMatchStart(
  room: Room,
  fields: Record<string, unknown> = {},
  table?: RoomTable,
): void {
  const humans = room.seats.filter(s => s.kind === 'human').length;
  const stats = table?.serverStats();
  // Off the built world, not off the lobby's config: an unknown tier or
  // playbook name is resolved when the world is made, and the line must
  // say what is being played.
  const played = matchSummary(room);
  logEvent(
    'match_start',
    `${stats ? `match #${stats.matchesStarted}` : 'match'} started in room ${room.code}: ` +
      `${humans} human(s), ${room.seats.length - humans} ai`,
    {
      ...fields,
      room: room.code,
      visibility: room.visibility,
      humans,
      ai: room.seats.length - humans,
      seats: room.seats.length,
      seed: room.config.seed,
      size: room.world!.map.play,
      difficulty: played.difficulty,
      // Since this host booted — the log is the durable count.
      ...(stats
        ? {matchesStarted: stats.matchesStarted, runningRooms: stats.running}
        : {}),
    },
  );
}

export class Relay {
  readonly table: RoomTable;
  readonly #host: RelayHost;
  #nextConnId = 1;
  /** Rooms whose match is being begun (RelayHost.begin) and so take no
   * one new and no more settings. */
  readonly #starting = new Set<Room>();
  /** The connection behind each socket, so the host can read what each
   * client at a starting table said about itself. */
  readonly #conns = new WeakMap<SeatSocket, Conn>();
  /** The connections not yet closed. */
  readonly #open = new Set<Conn>();
  /** When each address (budgetAddress) began its matches, oldest first,
   * within the last START_WINDOW_MS. The map is kept in the order of each
   * address's latest start, so the stale ones are always at its front. */
  readonly #starts = new Map<string, number[]>();

  constructor(table: RoomTable, host: RelayHost) {
    this.table = table;
    this.#host = host;
  }

  open(
    ws: RelaySocket,
    client: ClientFields,
    account?: ConnAccount,
    nowMs = Date.now(),
  ): Conn {
    const conn: Conn = {
      ws,
      id: this.#nextConnId++,
      client,
      openedMs: nowMs,
      ...(account ? {account} : {}),
    };
    this.#conns.set(ws, conn);
    this.#open.add(conn);
    logEvent('connect', `ws #${conn.id} connected from ${client.ip}`, {
      conn: conn.id,
      ...client,
    });
    return conn;
  }

  /** One frame off the wire. A frame the protocol refuses costs the socket
   * an error message and the connection. */
  message(conn: Conn, data: string | Uint8Array, nowMs = Date.now()): void {
    // A socket kept past its session acts no more as the account: it is
    // closed, and the page comes back on a fresh one.
    if (overdue(conn, nowMs)) {
      conn.ws.close();
      this.close(conn);
      return;
    }
    try {
      if (data.length > MAX_CLIENT_FRAME) {
        throw new Error('frame too large');
      }
      if (typeof data === 'string') {
        this.#lobby(conn, JSON.parse(data) as ClientLobbyMsg, nowMs);
      } else {
        this.#binary(conn, data);
      }
    } catch (err) {
      this.#refuse(conn, err);
    }
  }

  /** A socket gone, once: a close the relay made itself is not undone
   * again when the socket's own close event follows. */
  close(conn: Conn): void {
    if (!this.#open.delete(conn)) return;
    const {room, seat, ws} = conn;
    logEvent('disconnect', `ws #${conn.id} closed`, {
      conn: conn.id,
      ip: conn.client.ip,
      durationMs: Date.now() - conn.openedMs,
      room: room?.code ?? null,
      playerId: seat?.playerId ?? null,
    });
    if (!room || !seat) return;
    // A newer socket may have taken this seat over (worker rejoin after the
    // lobby socket) — only the current socket's close disconnects the seat.
    if (seat.ws !== ws) return;
    if (room.state === 'lobby' && !this.#starting.has(room)) {
      // Nothing has been built yet, so the chair goes with them. Merely
      // marking it disconnected left a seat nobody could ever reclaim —
      // lobby occupants have no token until 'begin' — so a vanished host
      // bricked the room outright ('start' wants playerId 0), and every
      // reload stacked one more ghost toward MAX_SEATS. removeSeat
      // reindexes playerIds, so the oldest remaining occupant inherits the
      // host's chair, and the broadcast tells everyone where they now sit.
      this.table.removeSeat(room, seat);
      this.#broadcastRoomState(room);
      this.table.deleteRoomIfDead(room);
      return;
    }
    seat.connected = false;
    seat.ws = null;
    for (const s of room.seats) {
      if (s.connected && s.ws)
        sendJson(s.ws, {t: 'peer', playerId: seat.playerId, connected: false});
    }
    this.table.deleteRoomIfDead(room);
    this.#host.seatsChanged?.(room);
  }

  /**
   * Close the sockets of an account, or of one of its sessions, as though
   * each had gone: a gathering table loses the chair, a match keeps the
   * seat for whoever comes back with its token. Answers how many closed.
   * (A socket of it still on its way is the host's to refuse: see
   * worker/signedOut.ts.)
   */
  closeSockets(of: SocketsOf): number {
    let closed = 0;
    for (const conn of this.#open) {
      const account = conn.account;
      if (account?.userId !== of.userId) continue;
      if (of.session !== undefined && account.session !== of.session) continue;
      conn.ws.close();
      this.close(conn);
      closed++;
    }
    return closed;
  }

  /** Close the signed-in sockets whose session has run out, or that have
   * been open for ACCOUNT_SOCKET_MAX_MS: the lobby remembers where an
   * account plays only so long after its socket opened
   * (worker/accountRooms.ts), and a sign-out must still find every socket.
   * The page's new socket is read and remembered afresh. Their seats wait,
   * as for any socket gone. Answers how many closed. */
  retireSockets(nowMs = Date.now()): number {
    let closed = 0;
    for (const conn of this.#open) {
      if (!overdue(conn, nowMs)) continue;
      conn.ws.close();
      this.close(conn);
      closed++;
    }
    return closed;
  }

  #refuse(conn: Conn, err: unknown): void {
    sendJson(conn.ws, {
      t: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
    conn.ws.close();
  }

  #broadcastRoomState(room: Room): void {
    const seats = room.seats.map((s): LobbySeat => ({
      kind: s.kind,
      connected: s.connected,
      ...(s.name !== undefined ? {name: s.name} : {}),
    }));
    for (const s of room.seats) {
      if (s.connected && s.ws) {
        sendJson(s.ws, {
          t: 'room',
          code: room.code,
          yourSeat: s.playerId,
          seats,
          config: room.config,
          open: room.visibility === 'open',
        });
      }
    }
  }

  /**
   * Give up whatever room this socket is already in. One connection holds
   * one seat: without this, a second `create` or `join` simply overwrote
   * conn.room/conn.seat and the old room kept a seat marked connected, with
   * a live ws, that nothing would ever reclaim — the close handler only
   * knows about the newest room. A client looping `create` grew the room
   * map without bound; join-then-join left a permanent "Ready" ghost that
   * could hold a lobby at full.
   */
  #releaseRoom(conn: Conn): void {
    const {room, seat} = conn;
    conn.room = undefined;
    conn.seat = undefined;
    if (!room || !seat) return;
    if (seat.ws !== conn.ws) return; // a newer socket owns the seat now
    if (room.state === 'lobby' && !this.#starting.has(room)) {
      // Nothing has been built yet: take the chair away rather than leave
      // an empty one at the table.
      this.table.removeSeat(room, seat);
      this.#broadcastRoomState(room);
    } else {
      seat.connected = false;
      seat.ws = null;
      this.#host.seatsChanged?.(room);
    }
    this.table.deleteRoomIfDead(room);
  }

  /** The room this connection hosts or sits in, still gathering. */
  #gathering(conn: Conn): {room: Room; seat: Seat} | undefined {
    const {room, seat} = conn;
    if (!room || !seat) throw new Error('not in a room');
    if (room.state !== 'lobby') throw new Error('already started');
    if (this.#starting.has(room)) return undefined;
    return {room, seat};
  }

  #lobby(conn: Conn, msg: ClientLobbyMsg, nowMs: number): void {
    const {ws} = conn;
    if (!this.#host.lobby) {
      switch (msg.t) {
        case 'list':
        case 'create':
        case 'join':
        case 'config':
        case 'visibility':
        case 'start':
          throw new Error('This server plays one match and seats no one.');
      }
    }
    switch (msg.t) {
      case 'list': {
        const now = Date.now();
        if (
          conn.lastListMs !== undefined &&
          now - conn.lastListMs < LIST_MIN_GAP_MS
        )
          return;
        conn.lastListMs = now;
        sendJson(ws, {t: 'rooms', rooms: this.table.listOpenRooms(now)});
        break;
      }
      case 'create': {
        this.#releaseRoom(conn);
        // The start screen sends open:false for a code-only room. Settings
        // come in as a config the host keeps tuning from the council; AI
        // seats are numbers in it, not chairs, until the match starts.
        const room = this.table.createRoom(
          msg.open === false ? 'closed' : 'open',
          sanitizeLobbyConfig(defaultLobbyConfig(), msg.config),
        );
        const seat = this.table.addSeat(room, 'human', ws, holder(conn));
        conn.room = room;
        conn.seat = seat;
        logEvent(
          'room_create',
          `room ${room.code} created (${room.visibility})`,
          {
            conn: conn.id,
            ip: conn.client.ip,
            room: room.code,
            visibility: room.visibility,
            ai: room.config.ai,
          },
        );
        this.#broadcastRoomState(room);
        break;
      }
      case 'join': {
        const room = this.table.getRoom(msg.code);
        if (!room) throw new Error(`There is no room ${msg.code}.`);
        if (room.state !== 'lobby' || this.#starting.has(room)) {
          throw new Error('That match has already started.');
        }
        // Already sitting here: refresh the view rather than release the
        // seat and immediately claim a second one.
        if (conn.room === room) {
          this.#broadcastRoomState(room);
          break;
        }
        // Every seat counts, AI included: the world has no start layout
        // past four, so letting a fifth in made a room that could never
        // begin.
        if (room.seats.length >= MAX_SEATS)
          throw new Error('That room is full.');
        this.#releaseRoom(conn);
        const seat = this.table.addSeat(room, 'human', ws, holder(conn));
        conn.room = room;
        conn.seat = seat;
        logEvent(
          'room_join',
          `room ${room.code} joined as seat ${seat.playerId}`,
          {
            conn: conn.id,
            ip: conn.client.ip,
            room: room.code,
            playerId: seat.playerId,
            humans: room.seats.length,
          },
        );
        this.#broadcastRoomState(room);
        break;
      }
      case 'config': {
        const at = this.#gathering(conn);
        // Not the host's word: ignored, not fatal — a stale client mustn't
        // lose its seat over a message the room simply doesn't honor.
        if (!at || at.seat.playerId !== 0) break;
        at.room.config = sanitizeLobbyConfig(at.room.config, msg.config);
        this.#broadcastRoomState(at.room);
        break;
      }
      case 'visibility': {
        // Listed or invite only, from the council. The host's word only,
        // and only before the march: a running room is off the list
        // regardless.
        const {room, seat} = conn;
        if (!room || !seat) throw new Error('not in a room');
        if (room.state !== 'lobby' || seat.playerId !== 0) break;
        if (this.#starting.has(room)) break;
        const visibility = msg.open === false ? 'closed' : 'open';
        // Nothing changed: no log line, no push to every seat.
        if (visibility === room.visibility) break;
        room.visibility = visibility;
        logEvent('room_visibility', `room ${room.code} ${room.visibility}`, {
          conn: conn.id,
          room: room.code,
          visibility: room.visibility,
        });
        this.#broadcastRoomState(room);
        break;
      }
      case 'start': {
        const {room, seat} = conn;
        if (!room || !seat) throw new Error('not in a room');
        if (seat.playerId !== 0)
          throw new Error('only the host starts the match');
        if (room.state !== 'lobby') throw new Error('already started');
        if (this.#starting.has(room)) break;
        if (!this.#claimStart(conn, nowMs))
          throw new Error(
            'Too many matches started from here lately. Try again in a few minutes.',
          );
        this.#start(conn, room, nowMs);
        break;
      }
      case 'rejoin': {
        const found = this.table.findSeatByToken(msg.token);
        logEvent(
          'rejoin',
          `rejoin token=${msg.token.slice(0, 8)} found=${!!found}` +
            (found
              ? ` room ${found.room.code} seat ${found.seat.playerId}`
              : ''),
          {
            conn: conn.id,
            ip: conn.client.ip,
            found: !!found,
            room: found?.room.code ?? null,
            playerId: found?.seat.playerId ?? null,
          },
        );
        // A lobby seat's token is the server's own business until 'begin'
        // hands it out, and it names no match yet.
        // A seat an account took is that account's alone: another account,
        // or a guest (signed out, or never signed in), is told the same as
        // for a token nobody holds.
        if (
          !found ||
          found.room.state !== 'running' ||
          (found.seat.userId !== undefined &&
            found.seat.userId !== conn.account?.userId)
        )
          throw new Error('unknown token');
        const {room, seat} = found;
        // Same leak as create/join: a socket that already held a seat must
        // let go of it before binding another.
        if (conn.seat !== seat) this.#releaseRoom(conn);
        seat.ws = ws;
        seat.connected = true;
        // A fresh socket is a fresh command counter: a reloaded page's
        // worker starts its seq back at 1, and the old high-water mark would
        // silently eat its every order until the new count caught up — the
        // same reason a restore resets it (roomRecord.ts). Safe because only
        // the socket that owns the seat may command it (see #binary), so
        // there is no older stream left for the guard to dedupe against.
        seat.lastSeq = -1;
        // A fresh socket is a watching client until it says otherwise (the
        // worker re-sends its hidden state right after this if it isn't).
        seat.hidden = false;
        room.emptySinceMs = undefined;
        conn.room = room;
        conn.seat = seat;
        sendJson(ws, {
          t: 'rejoined',
          playerId: seat.playerId,
          seats: room.seats.map(x => ({kind: x.kind})),
        });
        // Current state, not a replay: the server holds the world, so
        // catching a client up is one frame however long the match has run.
        sendInit(room, seat);
        for (const s of room.seats) {
          if (s !== seat && s.connected && s.ws) {
            sendJson(s.ws, {
              t: 'peer',
              playerId: seat.playerId,
              connected: true,
            });
          }
        }
        this.#host.seatsChanged?.(room);
        break;
      }
      case 'debug': {
        // The debug overlay opened (or closed) on this seat's client: jobs
        // ride its struct frames only while someone is actually watching.
        if (conn.seat) conn.seat.wantsDebug = msg.enabled === true;
        break;
      }
      case 'replay': {
        // This seat's copy of the match's replay log. Answered with null —
        // never a thrown error, which would cost the seat its socket —
        // while the match is still undecided: the log is a
        // full-information view of a fogged world, so it only leaves the
        // server once the outcome has nothing left to hide.
        const {room, seat} = conn;
        if (!room || !seat) break;
        sendJson(ws, {t: 'replay', data: replayFor(room, seat)});
        break;
      }
      case 'chat': {
        // One line for the table. Echoed to every connected seat, the
        // speaker included: the sender sees the line only once the relay
        // has it, so everyone reads the same messages in the same order,
        // and a line lost on the way up is visibly lost rather than shown
        // as sent. The text is the one thing here written by a stranger for
        // other players' screens, so it passes the sanitizer whatever the
        // client claims to have done to it. AI seats have no socket and
        // hear nothing; a hidden seat keeps its socket and is told anyway —
        // a line is a few bytes, and the toast waits on screen for its
        // return.
        const {room, seat} = conn;
        if (!room || !seat) break;
        const text = sanitizeChatText(msg.text);
        if (text === null) break;
        const now = Date.now();
        if (
          conn.lastChatMs !== undefined &&
          now - conn.lastChatMs < CHAT_MIN_GAP_MS
        ) {
          break;
        }
        conn.lastChatMs = now;
        for (const s of room.seats) {
          if (s.connected && s.ws) {
            sendJson(s.ws, {t: 'chat', playerId: seat.playerId, text});
          }
        }
        // Into the replay too, so a recording of the match says what the
        // table said. The lobby's talk is left out by recordChat itself.
        recordChat(room, seat.playerId, text);
        break;
      }
      case 'hidden': {
        // The page behind this seat went to (or came back from) the
        // background. The seat keeps its chair and its socket — it still
        // counts as connected, so the room is not abandoned — but the
        // stream stops, and a pocketed phone spends neither radio nor CPU
        // on a match it cannot show.
        const {room, seat} = conn;
        if (!room || !seat) break;
        const hidden = msg.hidden === true;
        if (seat.hidden === hidden) break;
        seat.hidden = hidden;
        // Coming back: everything since the hide was deliberately never
        // sent, so catch the seat up the way a rejoin does — one init frame
        // with the current state. (No-op in a lobby: no view yet.)
        if (!hidden && room.state === 'running') sendInit(room, seat);
        break;
      }
    }
  }

  /** Count a match start against the address of the host's socket. False,
   * and nothing counted, when its window is full. */
  #claimStart(conn: Conn, nowMs: number): boolean {
    const since = nowMs - START_WINDOW_MS;
    // The addresses whose window has passed go, from the front, so the map
    // holds only those that started something lately, at a cost of what
    // went rather than of every address there is.
    for (const [address, times] of this.#starts) {
      if (times.at(-1)! > since) break;
      this.#starts.delete(address);
    }
    const address = budgetAddress(conn.client.ip);
    const times = (this.#starts.get(address) ?? []).filter(t => t > since);
    if (times.length >= START_LIMIT) {
      logEvent('start_refused', `start refused: ${address} at its limit`, {
        conn: conn.id,
        ip: conn.client.ip,
        room: conn.room?.code ?? null,
      });
      return false;
    }
    times.push(nowMs);
    // To the back: this address started last.
    this.#starts.delete(address);
    this.#starts.set(address, times);
    return true;
  }

  /** A start counted at `startedMs` that began no match: the address has
   * it back. */
  #unclaimStart(conn: Conn, startedMs: number): void {
    const times = this.#starts.get(budgetAddress(conn.client.ip));
    const at = times?.lastIndexOf(startedMs) ?? -1;
    if (at >= 0) times!.splice(at, 1);
  }

  /** Begin the host's match, and tell every seat where to sit down. */
  #start(conn: Conn, room: Room, startedMs: number): void {
    this.#starting.add(room);
    // The lobby's sockets, in seat order, as they stand at the word go.
    const conns = room.seats.map(s => s.ws);
    const settle = (begun: Begun): void => {
      this.#starting.delete(room);
      // Someone left while the match was being handed over: they would
      // never be told their seat, and their village would stand in the
      // match with nobody to come back for it. So the table goes back to
      // gathering without them, and the host starts again. The room object
      // already made is never reached, and sweeps itself as any room
      // nobody comes to.
      const gone = room.seats.filter(s => s.kind === 'human' && !s.connected);
      if (begun.route !== undefined && gone.length > 0) {
        for (const s of gone) this.table.removeSeat(room, s);
        console.warn(
          `[serf] room ${room.code}: ${gone.length} left during the start; back to the lobby`,
        );
        this.#broadcastRoomState(room);
        this.table.deleteRoomIfDead(room);
        return;
      }
      for (const s of room.seats) {
        if (s.kind === 'human' && s.connected && s.ws) {
          sendJson(s.ws, {
            t: 'begin',
            playerId: s.playerId,
            token: s.token,
            seats: begun.seats,
            ...(begun.route !== undefined ? {room: begun.route} : {}),
          });
        }
      }
      // Handed over: the match lives in the room object now, and this
      // table forgets it. The lobby sockets close on their own once their
      // clients have the token; with the seats unbound, those closes are
      // nobody's business here.
      if (begun.route !== undefined) {
        for (const s of room.seats) s.ws = null;
        this.table.dropRoom(room);
      }
    };
    const fail = (err: unknown): void => {
      this.#starting.delete(room);
      this.#unclaimStart(conn, startedMs);
      console.error(`[serf] room ${room.code} failed to start:`, err);
      if (conn.seat?.ws === conn.ws) {
        sendJson(conn.ws, {
          t: 'error',
          message: 'The match could not be started. Try again.',
        });
      }
    };
    let begun: Begun | Promise<Begun>;
    try {
      begun = this.#host.begin(room, this.#connsOf(conns));
    } catch (err) {
      this.#starting.delete(room);
      this.#unclaimStart(conn, startedMs);
      throw err;
    }
    if (begun instanceof Promise) begun.then(settle, fail);
    else settle(begun);
  }

  #connsOf(sockets: (SeatSocket | null)[]): Conn[] {
    const out: Conn[] = [];
    for (const ws of sockets) {
      const conn = ws && this.#conns.get(ws);
      if (conn) out.push(conn);
    }
    return out;
  }

  #binary(conn: Conn, data: Uint8Array): void {
    const {room, seat, ws} = conn;
    if (!room || !seat) throw new Error('binary frame before joining a room');
    const frame = decodeState(data);
    if (!frame) throw new Error('unknown frame from client');
    if (frame.kind === 'cmd') {
      // Only the socket that owns the seat gives orders — the same rule the
      // close handler applies. A superseded socket (a second tab rejoined, a
      // takeover mid-flight) could otherwise interleave its old, high seq
      // numbers with the new socket's fresh count and knock the guard in
      // queueCommands over. Dropped silently: the stale socket is already
      // on its way out.
      if (seat.ws !== ws) return;
      // A lobby room never pumps, so anything queued before the match
      // starts would sit in room.queued forever, growing with every frame.
      // No client submits before it has been told the match began.
      if (room.state !== 'running')
        throw new Error('command frame before the match started');
      // What came off the wire only claims to be commands. Screen it here,
      // at the trust boundary, so nothing malformed can reach the shared
      // tick.
      queueCommands(
        room,
        seat,
        frame.seq,
        sanitizeCommands(frame.commands, MAX_COMMANDS_PER_FRAME),
      );
      return;
    }
    if (frame.kind === 'ping') {
      ws.send(encodePong(frame.clientTimeMs, Date.now() % 0xffffffff));
      return;
    }
    throw new Error(`unexpected ${frame.kind} from client`);
  }
}
