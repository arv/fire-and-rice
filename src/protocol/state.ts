/**
 * Server -> client state frames, and the client's command frame back.
 *
 * This is the server-authoritative protocol: the server simulates and ships
 * state, rather than relaying inputs for every client to simulate (that is
 * src/protocol/net.ts, the lockstep protocol this replaces). Shared by the
 * server and the browser, so relative imports carry `.ts` and nothing here
 * touches the DOM.
 *
 * The split mirrors the one the client already had internally: units move
 * every tick and ride a delta-coded binary frame (hotCodec.ts); buildings,
 * stock and tech
 * change slowly and ride JSON. Commands stay JSON too — they are
 * click-rate, and binary only pays on the 20 Hz frame.
 */
import {
  gridFor,
  MAX_MAP_SIZE,
  MIN_MAP_SIZE,
  tileCount,
} from '../shared/grid.ts';
import type {SimCommand} from '../sim/commands.ts';
import {emptyGrid, MIRRORED_GRIDS} from '../sim/map.ts';
import {STATE_HOT} from './hotCodec.ts';
import type {MapSnapshot} from './messages.ts';

/** Clock probe, kept from the lockstep protocol that this replaces — it is
 * the one frame that was never about relaying inputs. */
export const PING = 0x05;
export const PONG = 0x06;

export const STATE_INIT = 0x10;
export const STATE_STRUCT = 0x12;
export const CMD_SUBMIT = 0x13;

/** Byte size of the map arrays in a STATE_INIT frame: the mirrored grids in
 * order, then the seat's explored grid. */
function mapBytes(tiles: number): number {
  let bytes = tiles;
  for (const grid of MIRRORED_GRIDS) bytes += emptyGrid(grid, tiles).byteLength;
  return bytes;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function rawBytes(a: ArrayBufferView): Uint8Array {
  return new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
}

/**
 * Match start (and rejoin): the immutable map plus everything the client
 * needs to build its mirror. Sent once per client — the map arrays are tens
 * of KiB and worldgen never rewrites terrain or height.
 *
 * `explored` is the seat's ever-seen grid, straight from the server's own
 * visibility filter. It exists so a reload keeps its memory of the map:
 * the renderer's fog re-accumulates from live sight, and without this a
 * rejoining player found everything they had scouted dark again — and the
 * build gate refusing ground they had legitimately explored.
 */
export function encodeInit(
  tick: number,
  playerId: number,
  map: MapSnapshot,
  explored: Uint8Array,
  json: unknown,
): Uint8Array<ArrayBuffer> {
  const tiles = tileCount(map.size);
  const body = enc.encode(JSON.stringify(json));
  const out = new Uint8Array(14 + mapBytes(tiles) + body.length);
  const view = new DataView(out.buffer);
  out[0] = STATE_INIT;
  view.setUint32(1, tick, true);
  out[5] = playerId;
  view.setUint32(6, body.length, true);
  view.setUint16(10, map.size, true);
  view.setUint16(12, map.play, true);
  let off = 14;
  for (const grid of MIRRORED_GRIDS) {
    const bytes = rawBytes(map[grid]);
    out.set(bytes, off);
    off += bytes.length;
  }
  out.set(explored, off);
  off += tiles;
  out.set(body, off);
  return out;
}

export interface InitFrame {
  kind: 'init';
  tick: number;
  playerId: number;
  map: MapSnapshot;
  /** Ever-seen grid for this seat — fog memory across reloads. */
  explored: Uint8Array;
  json: unknown;
}

function decodeInit(data: Uint8Array): InitFrame {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tick = view.getUint32(1, true);
  const playerId = data[5]!;
  const jsonLen = view.getUint32(6, true);
  const size = view.getUint16(10, true);
  const play = view.getUint16(12, true);
  // Nothing off the wire earns an allocation on its own say-so: the sizes
  // must be ones the game can actually generate, and the frame must really
  // hold the arrays (and JSON) it claims — a corrupt or hostile frame gets
  // an exception here, not a multi-gigabyte Float32Array further down.
  if (
    play < MIN_MAP_SIZE ||
    play > MAX_MAP_SIZE ||
    play % 2 !== 0 || // play sizes are even by contract (resolveMapSize)
    size < play ||
    size > gridFor(MAX_MAP_SIZE) ||
    (size - play) % 2 !== 0
  ) {
    throw new Error(`corrupt init frame: map size ${size}/${play}`);
  }
  const tiles = tileCount(size);
  if (data.byteLength < 14 + mapBytes(tiles) + jsonLen) {
    throw new Error('corrupt init frame: truncated');
  }
  let off = 14;
  const map = {size, play} as Record<string, unknown>;
  for (const grid of MIRRORED_GRIDS) {
    // Copied, never viewed: the frame's offset has no alignment guarantee,
    // and the mirror owns these arrays for the rest of the match.
    const array = emptyGrid(grid, tiles);
    rawBytes(array).set(data.subarray(off, off + array.byteLength));
    off += array.byteLength;
    map[grid] = array;
  }
  const explored = data.slice(off, off + tiles);
  off += tiles;
  const json =
    jsonLen > 0
      ? JSON.parse(dec.decode(data.subarray(off, off + jsonLen)))
      : undefined;
  return {
    kind: 'init',
    tick,
    playerId,
    map: map as unknown as MapSnapshot,
    explored,
    json,
  };
}

/** The slow frame: buildings, stock, tech, events, map deltas. */
export function encodeStruct(
  tick: number,
  json: unknown,
): Uint8Array<ArrayBuffer> {
  return encodeStructBody(tick, JSON.stringify(json));
}

/** encodeStruct for a payload the caller already stringified — the server
 * compares the body against the last one sent before paying for a frame. */
export function encodeStructBody(
  tick: number,
  body: string,
): Uint8Array<ArrayBuffer> {
  const bytes = enc.encode(body);
  const out = new Uint8Array(5 + bytes.length);
  new DataView(out.buffer).setUint32(1, tick, true);
  out[0] = STATE_STRUCT;
  out.set(bytes, 5);
  return out;
}

export interface StructFrame {
  kind: 'struct';
  tick: number;
  json: unknown;
}

function decodeStruct(data: Uint8Array): StructFrame {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    kind: 'struct',
    tick: view.getUint32(1, true),
    json: JSON.parse(dec.decode(data.subarray(5))),
  };
}

/**
 * Client -> server orders. `seq` is monotonic per connection so the server
 * can drop duplicates on a reconnect; playerId is never on the wire — the
 * server stamps it from the authenticated seat.
 */
export function encodeCmd(
  seq: number,
  commands: SimCommand[],
): Uint8Array<ArrayBuffer> {
  const body = enc.encode(JSON.stringify(commands));
  const out = new Uint8Array(5 + body.length);
  new DataView(out.buffer).setUint32(1, seq, true);
  out[0] = CMD_SUBMIT;
  out.set(body, 5);
  return out;
}

export interface CmdFrame {
  kind: 'cmd';
  seq: number;
  commands: SimCommand[];
}

function decodeCmd(data: Uint8Array): CmdFrame {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    kind: 'cmd',
    seq: view.getUint32(1, true),
    commands: JSON.parse(dec.decode(data.subarray(5))) as SimCommand[],
  };
}

export function encodePing(clientTimeMs: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(5);
  out[0] = PING;
  new DataView(out.buffer).setUint32(1, clientTimeMs >>> 0, true);
  return out;
}

export function encodePong(
  clientTimeEcho: number,
  serverTimeMs: number,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(9);
  const view = new DataView(out.buffer);
  out[0] = PONG;
  view.setUint32(1, clientTimeEcho >>> 0, true);
  view.setUint32(5, serverTimeMs >>> 0, true);
  return out;
}

export interface PingFrame {
  kind: 'ping';
  clientTimeMs: number;
}

export interface PongFrame {
  kind: 'pong';
  clientTimeEcho: number;
  serverTimeMs: number;
}

/** The 20 Hz unit frame, delta-coded against the ones before it: only the
 * receiver's HotDecoder (hotCodec.ts) can read it. */
export interface HotFrame {
  kind: 'hot';
  data: Uint8Array;
}

export type StateFrame =
  | InitFrame
  | HotFrame
  | StructFrame
  | CmdFrame
  | PingFrame
  | PongFrame;

/** Returns null for tags this protocol does not own. */
export function decodeState(data: Uint8Array): StateFrame | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  switch (data[0]) {
    case PING:
      return {kind: 'ping', clientTimeMs: view.getUint32(1, true)};
    case PONG:
      return {
        kind: 'pong',
        clientTimeEcho: view.getUint32(1, true),
        serverTimeMs: view.getUint32(5, true),
      };
    case STATE_INIT:
      // A frame that fails validation (impossible size, truncated arrays,
      // unparseable JSON) is dropped like a foreign tag rather than thrown:
      // this runs in the net worker's socket handler, and one corrupt frame
      // must not crash the whole worker.
      try {
        return decodeInit(data);
      } catch {
        return null;
      }
    case STATE_HOT:
      return {kind: 'hot', data};
    case STATE_STRUCT:
      return decodeStruct(data);
    case CMD_SUBMIT:
      return decodeCmd(data);
    default:
      return null;
  }
}
