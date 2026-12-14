/**
 * The main thread's side of the lobby: a short-lived JSON WebSocket for
 * setting a match up. When the match starts it hands over a seat token and
 * closes; the net worker then opens its own socket to the server.
 *
 * The settings live on the room, changed by the host and echoed to every
 * seat, and the server builds the world from its own copy. Everything shown
 * from here was written by the server or by a stranger at the table: it goes
 * on screen as text, never as markup.
 *
 * This module owns the socket and no part of the screen (ui/Lobby.tsx).
 */
import {createSignal, type Accessor} from 'solid-js';
import {
  defaultLobbyConfig,
  matchRelayUrl,
  MAX_SEATS,
  RELAY_PATH,
  relayEndpoint,
  sanitizeLobbyConfig,
  type ClientLobbyMsg,
  type LobbyConfig,
  type LobbyPatch,
  type LobbySeat,
  type RoomListing,
  type SeatKind,
  type ServerLobbyMsg,
} from '../protocol/lobby';
import type {NetInfo} from '../protocol/messages';
import {accountKey} from './activeAccount';

export interface LobbyResult {
  net: NetInfo;
  seats: {kind: SeatKind}[];
  myPlayerId: number;
}

/** Which room to sit down in, and the settings a new one opens with. */
export interface LobbyRequest {
  /** 'new' to host a room, or the code of one to join. */
  mp: string;
  /** Host only: list the room in everyone's browser. */
  open: boolean;
  /** The settings of a room being created; ignored when joining one. */
  init: LobbyConfig;
  /** One line of context from the journey here, shown in the lobby. */
  notice?: string;
}

export interface ChatLine {
  id: number;
  /** The seat that said it, which is also its colour. */
  seat: number;
  /** Who said it, as the table stood when it was said: seats are numbered
   * again when someone leaves, so the seat alone would put an old line
   * under whoever moved up into it. */
  mine: boolean;
  /** The speaker's display name; absent for a guest. */
  name?: string;
  text: string;
}

export interface LobbyView {
  notice?: string;
  /** The server has seated us: the rest of this is the room's word. */
  seated: boolean;
  code: string;
  yourSeat: number;
  seats: LobbySeat[];
  config: LobbyConfig;
  /** Listed in everyone's room browser, or found by its code only. */
  open: boolean;
  /** Oldest first, this seat's own lines included: the server echoes every
   * line to everyone, so the log is the same on every screen. */
  chat: ChatLine[];
}

export interface LobbyHooks {
  view: Accessor<LobbyView>;
  /** Host only; the server echoes the change back to every seat. */
  onConfig: (patch: LobbyPatch) => void;
  /** Host only: list the room in the browser, or take it off. */
  onListed: (open: boolean) => void;
  onStart: () => void;
  onChat: (text: string) => void;
  /** Hand the invite link over; resolves with how it went. */
  onShare: () => Promise<'shared' | 'copied'>;
}

/** Loopback in the spellings a URL can produce. */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Is this a server a link may point us at?
 *
 * Only our own host, or loopback while developing from loopback (vite and
 * the server run side by side on different ports there). Everything the
 * lobby shows is written by the server, and this page holds the saves and
 * the seat token. A URL parameter does not get to choose whose server that
 * is.
 */
function allowedRelay(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return false;
  if (url.hostname === location.hostname) return true;
  return LOOPBACK.has(url.hostname) && LOOPBACK.has(location.hostname);
}

export function relayUrl(search: string): string {
  const params = new URLSearchParams(search);
  const fromParam = params.get('relay');
  if (fromParam && allowedRelay(fromParam)) return relayEndpoint(fromParam);
  if (fromParam)
    console.warn(
      '[lobby] ignoring ?relay= pointing off this origin:',
      fromParam,
    );
  const fromEnv = import.meta.env.VITE_RELAY_URL as string | undefined;
  if (fromEnv) return relayEndpoint(fromEnv);
  // Production is served by the game's own server: same origin, same port,
  // upgraded in place. Dev runs vite and the server side by side. The path
  // is what the Worker routes on (the Node server answers on any path); it
  // keeps the relay apart from the game's own pages.
  if (import.meta.env.PROD) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${RELAY_PATH}`;
  }
  return `ws://${location.hostname}:8787${RELAY_PATH}`;
}

function parse(data: unknown): ServerLobbyMsg | null {
  // A rejoin's answer is chased by a binary state frame on this socket; the
  // net worker fetches its own, so anything that is not text is not ours.
  if (typeof data !== 'string') return null;
  try {
    return JSON.parse(data) as ServerLobbyMsg;
  } catch {
    return null;
  }
}

/** How long a request for the room list may take. */
const LIST_TIMEOUT_MS = 4000;

/** Ask for the open rooms and hang up. Null if the server is not there. */
export function listRooms(url: string): Promise<RoomListing[] | null> {
  return new Promise(resolve => {
    const ws = new WebSocket(url);
    let settled = false;
    const done = (rooms: RoomListing[] | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.close();
      resolve(rooms);
    };
    const timer = setTimeout(() => done(null), LIST_TIMEOUT_MS);
    ws.onerror = () => done(null);
    ws.onclose = () => done(null);
    ws.onopen = () =>
      ws.send(JSON.stringify({t: 'list'} satisfies ClientLobbyMsg));
    ws.onmessage = e => {
      const msg = parse(e.data);
      if (msg?.t === 'rooms') done(msg.rooms);
    };
  });
}

/**
 * Hand the invite link over by whatever route this device offers: the share
 * sheet where there is one, the clipboard elsewhere. The url is the whole
 * payload: share sheets put any title in front of the link, and a recipient
 * who copies it gets a sentence instead of something to paste.
 */
async function shareInvite(url: string): Promise<'shared' | 'copied'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({url});
      return 'shared';
    } catch {
      // Dismissed, or unshareable: fall through to copying.
    }
  }
  await navigator.clipboard.writeText(url);
  return 'copied';
}

/** Chat lines the lobby keeps. */
const CHAT_LOG_MAX = 60;

/**
 * The seat, stashed so a reload can sit back down in a running match. Kept in
 * both sessionStorage and localStorage: the session copy keeps each tab's own
 * seat through a reload, and the local copy lets a closed tab come back
 * while the room lives. Two tabs on one seat resolve at the server, which
 * gives it to the newest socket. A signed-in player's seat is account data,
 * under the account's prefix (`accountKey`): the server lets no one else
 * rejoin it anyway, and so no other account is even offered it.
 */
const SEAT_STASH = 'sengoku-seat';

export interface SeatStash {
  code: string;
  token: string;
  playerId: number;
  seats: {kind: SeatKind}[];
  /** Where the match is played, when 'begin' named a room of its own. */
  room?: string;
}

/** One store, one guard: where site data is blocked, touching storage
 * throws, and one store can fail without the other. */
function stashRead(
  kind: 'session' | 'local',
  key: string | null,
): SeatStash | null {
  if (key === null) return null;
  try {
    const store = kind === 'session' ? sessionStorage : localStorage;
    const stash = JSON.parse(store.getItem(key) ?? 'null') as SeatStash;
    return typeof stash?.token === 'string' && typeof stash.code === 'string'
      ? stash
      : null;
  } catch {
    return null;
  }
}

function stashWrite(
  kind: 'session' | 'local',
  key: string | null,
  value: SeatStash | null,
): void {
  if (key === null) return;
  try {
    const store = kind === 'session' ? sessionStorage : localStorage;
    if (value === null) store.removeItem(key);
    else store.setItem(key, JSON.stringify(value));
  } catch {
    // Denied or full: this copy of the seat just doesn't happen.
  }
}

/** The match this tab, or the last one to start, has a seat in. */
export async function stashedSeat(): Promise<SeatStash | null> {
  const key = await accountKey(SEAT_STASH);
  return stashRead('session', key) ?? stashRead('local', key);
}

/** The stashed seat in one room, if there is one. */
function seatIn(key: string | null, code: string): SeatStash | null {
  const wanted = code.toUpperCase();
  const found = [stashRead('session', key), stashRead('local', key)];
  return found.find(s => s?.code === wanted) ?? null;
}

/** Forget a seat the server no longer knows. */
function forgetSeat(key: string | null, code: string): void {
  for (const kind of ['session', 'local'] as const) {
    if (stashRead(kind, key)?.code === code) stashWrite(kind, key, null);
  }
}

export interface LobbyUi {
  /** There is a lobby to show. Not called when a stashed seat sits straight
   * back down in its match. */
  present: (hooks: LobbyHooks) => void;
  /** Aborted when the player backs out: the socket closes, which gives the
   * chair up. */
  signal: AbortSignal;
}

/**
 * Run the lobby until the match starts. Resolves when the server says
 * 'begin' (or takes a stashed seat back), rejects when the server refuses or
 * cannot be reached, and never settles if the player leaves.
 */
export async function runLobby(
  url: string,
  req: LobbyRequest,
  ui: LobbyUi,
): Promise<LobbyResult> {
  const key = await accountKey(SEAT_STASH);
  if (ui.signal.aborted) return new Promise(() => {});
  return new Promise((resolve, reject) => {
    const isHost = req.mp === 'new';
    const stash = isHost ? null : seatIn(key, req.mp);
    // A stashed seat knocks where its match is played.
    const ws = new WebSocket(stash ? matchRelayUrl(url, stash.room) : url);
    /** Done with this socket: nothing it says matters any more. */
    let over = false;

    const [view, setView] = createSignal<LobbyView>({
      notice: req.notice,
      seated: false,
      code: '',
      yourSeat: -1,
      seats: [],
      config: req.init,
      open: req.open,
      chat: [],
    });
    let chatId = 0;
    const send = (msg: ClientLobbyMsg): void => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    };

    /** Let go of the socket. */
    const finish = (): void => {
      over = true;
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      ws.close();
    };
    ui.signal.addEventListener('abort', finish, {once: true});

    // A stashed seat sits straight back down: showing the lobby for the
    // round trip would flash it over every reload of a running match.
    if (!stash) {
      ui.present({
        view,
        onConfig(patch) {
          // Shown at once: the server echoes the room straight back, and its
          // copy, through the same sanitizer, wins.
          setView(v => ({...v, config: sanitizeLobbyConfig(v.config, patch)}));
          send({t: 'config', config: patch});
        },
        // Not shown at once: the switch must not claim a listing that never
        // took. The room's echo moves it.
        onListed: open => send({t: 'visibility', open}),
        onStart: () => send({t: 'start'}),
        // No local echo, so every screen's log reads the same.
        onChat: text => send({t: 'chat', text}),
        onShare: () =>
          shareInvite(
            `${location.origin}${location.pathname}?mp=${encodeURIComponent(view().code)}`,
          ),
      });
    }

    const fail = (message: string): void => {
      if (over) return;
      finish();
      reject(new Error(message));
    };

    const begin = (
      token: string,
      playerId: number,
      seats: {kind: SeatKind}[],
      room: string | undefined,
    ): void => {
      finish();
      resolve({
        net: {relayUrl: matchRelayUrl(url, room), token, playerId},
        seats,
        myPlayerId: playerId,
      });
    };

    ws.onerror = () => fail(`Cannot reach the game server at ${url}.`);
    ws.onclose = () => fail('Lost the connection to the game server.');
    ws.onopen = () => {
      send(
        stash
          ? {t: 'rejoin', token: stash.token}
          : isHost
            ? {t: 'create', open: req.open, config: req.init}
            : {t: 'join', code: req.mp},
      );
    };
    ws.onmessage = e => {
      if (over) return;
      const msg = parse(e.data);
      if (!msg) return;
      switch (msg.t) {
        case 'room':
          setView(v => ({
            notice: v.notice,
            seated: true,
            code: String(msg.code),
            yourSeat: Number(msg.yourSeat),
            seats: msg.seats.slice(0, MAX_SEATS),
            config: sanitizeLobbyConfig(defaultLobbyConfig(), msg.config),
            open: msg.open,
            chat: v.chat,
          }));
          return;
        case 'chat': {
          if (typeof msg.text !== 'string') return;
          const text = msg.text;
          const seat = msg.playerId;
          setView(v => {
            const name = v.seats[seat]?.name;
            const line: ChatLine = {
              id: ++chatId,
              seat,
              mine: seat === v.yourSeat,
              ...(name !== undefined ? {name} : {}),
              text,
            };
            return {...v, chat: [...v.chat, line].slice(-CHAT_LOG_MAX)};
          });
          return;
        }
        case 'begin': {
          const seat: SeatStash = {
            code: view().code || req.mp.toUpperCase(),
            token: msg.token,
            playerId: msg.playerId,
            seats: msg.seats,
            ...(typeof msg.room === 'string' ? {room: msg.room} : {}),
          };
          stashWrite('session', key, seat);
          stashWrite('local', key, seat);
          begin(msg.token, msg.playerId, msg.seats, seat.room);
          return;
        }
        case 'rejoined':
          if (stash) begin(stash.token, msg.playerId, msg.seats, stash.room);
          return;
        case 'error':
          if (!stash) {
            fail(msg.message);
            return;
          }
          // The room no longer knows the seat: it was swept, or the server
          // lost it. Forget it and knock as anyone would, on a new socket
          // (the server closes this one), and say what happened.
          forgetSeat(key, stash.code);
          finish();
          runLobby(
            url,
            {...req, notice: 'Your previous match has ended.'},
            ui,
          ).then(resolve, reject);
          return;
      }
    };
  });
}
