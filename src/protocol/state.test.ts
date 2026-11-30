import {describe, expect, it} from 'vitest';
import {DEFAULT_MAP_SIZE, tileCount} from '../shared/grid';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import {MIRRORED_GRIDS} from '../sim/map';
import type {MapSnapshot} from './messages';
import type {UnitRow} from './sabLayout';
import {
  decodeState,
  encodeCmd,
  encodeHot,
  encodeInit,
  encodePing,
  encodePong,
  encodeStruct,
} from './state';

const TILES = tileCount(DEFAULT_MAP_SIZE);

function row(id: number, patch: Partial<UnitRow> = {}): UnitRow {
  return {
    id,
    x: 1,
    y: 2,
    maxHp: 480,
    kind: 7,
    owner: 3,
    hpPct: 200,
    action: 1,
    order: 4,
    profession: 2,
    carryGood: 27,
    carryCount: 10,
    rank: 4,
    ammo: 3,
    facing: 255,
    targetDist: 12,
    flags: 1,
    ...patch,
  };
}

function fakeMap(): MapSnapshot {
  const map: MapSnapshot = {
    size: DEFAULT_MAP_SIZE,
    play: DEFAULT_MAP_SIZE,
    terrain: new Uint8Array(TILES),
    sea: new Uint8Array(TILES),
    node: new Uint8Array(TILES),
    blocked: new Uint8Array(TILES),
    pathLevel: new Uint8Array(TILES),
    buildingAt: new Int32Array(TILES),
    height: new Float32Array(TILES),
  };
  for (let i = 0; i < TILES; i++) {
    map.terrain[i] = i % 7;
    map.sea[i] = (i >> 1) % 2;
    map.node[i] = i % 5;
    map.blocked[i] = i % 2;
    map.pathLevel[i] = i % 3;
    // Negative values prove the signedness survives (-1 = no building).
    // ...and ids past 16 bits that they are carried whole.
    map.buildingAt[i] = i % 11 === 0 ? -1 : i * 7;
    map.height[i] = i * 0.015625; // exact in binary32
  }
  return map;
}

describe('state frames', () => {
  it('round-trips the init frame, map arrays and all', () => {
    const map = fakeMap();
    const explored = new Uint8Array(TILES).map((_, i) => (i % 4 === 0 ? 1 : 0));
    const frame = decodeState(
      encodeInit(42, 3, map, explored, {buildings: [{id: 1}]}),
    );
    expect(frame?.kind).toBe('init');
    if (frame?.kind !== 'init') return;
    expect(frame.tick).toBe(42);
    expect(frame.playerId).toBe(3);
    expect(frame.json).toEqual({buildings: [{id: 1}]});
    for (const grid of MIRRORED_GRIDS) {
      expect(frame.map[grid], grid).toEqual(map[grid]);
    }
    expect(frame.explored).toEqual(explored);
  });

  it('decodes an init frame that is not byte-aligned in its buffer', () => {
    // WebSocket payloads arrive as views into a larger pooled buffer, so the
    // decoder must never assume a zero (or aligned) byteOffset.
    const map = fakeMap();
    const encoded = encodeInit(1, 0, map, new Uint8Array(TILES), null);
    const padded = new Uint8Array(encoded.length + 3);
    padded.set(encoded, 3);
    const frame = decodeState(padded.subarray(3));
    expect(frame?.kind).toBe('init');
    if (frame?.kind !== 'init') return;
    expect(frame.map.buildingAt).toEqual(map.buildingAt);
    expect(frame.map.height).toEqual(map.height);
  });

  it('round-trips the hot frame, 32-bit ids and 16-bit hit points', () => {
    const units: UnitRow[] = [
      row(1, {x: 12.5, y: 0.25}),
      row(100_000, {x: 63.75, y: 31.5, maxHp: 65535, owner: 0, flags: 0}),
    ];
    const frame = decodeState(encodeHot(7, units));
    expect(frame?.kind).toBe('hot');
    if (frame?.kind !== 'hot') return;
    expect(frame.tick).toBe(7);
    expect(frame.units).toEqual(units);
  });

  it('drops a hot frame shorter than the rows it claims', () => {
    const whole = encodeHot(7, [row(1), row(2)]);
    expect(decodeState(whole.subarray(0, whole.length - 3))).toBeNull();
  });

  it('round-trips an empty hot frame', () => {
    const frame = decodeState(encodeHot(0, []));
    expect(frame?.kind).toBe('hot');
    if (frame?.kind !== 'hot') return;
    expect(frame.units).toEqual([]);
  });

  it('round-trips struct and cmd frames', () => {
    const struct = decodeState(encodeStruct(11, {buildings: [], jobs: []}));
    expect(struct).toEqual({
      kind: 'struct',
      tick: 11,
      json: {buildings: [], jobs: []},
    });

    const cmd = decodeState(encodeCmd(5, [{kind: CommandKind.surrender}]));
    expect(cmd).toEqual({
      kind: 'cmd',
      seq: 5,
      commands: [{kind: CommandKind.surrender}],
    });
  });

  it('round-trips the clock probe', () => {
    expect(decodeState(encodePing(123456))).toEqual({
      kind: 'ping',
      clientTimeMs: 123456,
    });
    expect(decodeState(encodePong(123456, 999))).toEqual({
      kind: 'pong',
      clientTimeEcho: 123456,
      serverTimeMs: 999,
    });
  });

  it('returns null for tags it does not own', () => {
    expect(decodeState(new Uint8Array([0x7f, 0, 0, 0, 0]))).toBeNull();
  });

  it('drops a corrupt init frame instead of allocating for it', () => {
    const good = encodeInit(1, 0, fakeMap(), new Uint8Array(TILES), null);

    // An impossible map size (the u16 at offset 10 maxed out) must not
    // reach the tile-array allocations.
    const oversize = good.slice();
    new DataView(oversize.buffer).setUint16(10, 0xffff, true);
    expect(decodeState(oversize)).toBeNull();

    // A frame that claims more map than it carries is refused, not read
    // off the end of the buffer.
    expect(decodeState(good.subarray(0, good.length - 1000))).toBeNull();
  });
});
