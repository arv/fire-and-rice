import {describe, expect, it} from 'vitest';
import type {WebSocket} from 'ws';
import {HotDecoder} from '../../src/protocol/hotCodec.ts';
import type {
  BuildingSnap,
  BuildingsUpdate,
} from '../../src/protocol/messages.ts';
import type {UnitRow} from '../../src/protocol/sabLayout.ts';
import {decodeState} from '../../src/protocol/state.ts';
import {DEFAULT_MAP_SIZE, tileIdx} from '../../src/shared/grid.ts';
import * as BuildingTypeId from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import * as UnitAction from '../../src/sim/ids/unitActionEnum.ts';
import * as UnitTypeId from '../../src/sim/ids/unitTypeIdEnum.ts';
import {spawnUnit, type MapDelta} from '../../src/sim/world.ts';
import {
  addSeat,
  createRoom,
  startMatch,
  type Room,
  type Seat,
} from './rooms.ts';
import {facedPoint, sendHot, sendInit, sendStruct} from './sync.ts';

/** A two-seat match with one human whose socket keeps what is written. */
function rig(): {room: Room; seat: Seat; frames: Uint8Array[]} {
  const room = createRoom('closed', {
    ai: 1,
    seed: 7,
    size: DEFAULT_MAP_SIZE,
    difficulty: 'normal',
  });
  const frames: Uint8Array[] = [];
  const ws = {
    bufferedAmount: 0,
    send: (f: Uint8Array) => frames.push(f),
    terminate: () => {},
  } as unknown as WebSocket;
  const seat = addSeat(room, 'human', ws);
  startMatch(room);
  return {room, seat, frames};
}

/** A unit's row as the seat now has it. */
function rowOf(frames: Uint8Array[], id: number): UnitRow | undefined {
  // Each frame is a delta from the one before, so replay them all.
  const decoder = new HotDecoder();
  let units: UnitRow[] = [];
  for (const f of frames) {
    const frame = decodeState(f);
    if (frame?.kind === 'hot') units = decoder.decode(frame.data)!.units;
  }
  return units.find(u => u.id === id);
}

/** Every structural body sent so far. */
function structs(frames: Uint8Array[]): {
  mapDeltas: MapDelta[];
  buildings?: BuildingsUpdate;
}[] {
  return frames.flatMap(f => {
    const s = decodeState(f);
    return s?.kind === 'struct' ? [s.json as {mapDeltas: MapDelta[]}] : [];
  });
}

const rivalKeep = (room: Room, seat: Seat) =>
  [...room.world!.buildings.values()].find(
    b => b.owner !== seat.playerId && b.type === BuildingTypeId.headquarters,
  )!;

describe('sendHot', () => {
  it("never sends a rival's unit that is out of sight", () => {
    const {room, seat, frames} = rig();
    const theirs = [...room.world!.units.values()].filter(
      u => u.owner !== seat.playerId,
    );
    sendHot(room);
    for (const u of theirs) expect(rowOf(frames, u.id)).toBeUndefined();
  });

  /**
   * A unit's facing and range bytes reconstruct the point it is turned
   * toward, so the pair carries a location as surely as coordinates do.
   */
  function fighter(): ReturnType<typeof rig> & {id: number} {
    const r = rig();
    const u = spawnUnit(r.room.world!, UnitTypeId.musketeer, 1, 40.5, 41);
    u.action = UnitAction.fight;
    u.lookX = 43;
    u.lookY = 41;
    const vision = r.seat.view!.vision;
    vision.visible.fill(0);
    vision.visible[tileIdx(40, 41, r.room.world!.map.size)] = 1;
    return {...r, id: u.id};
  }

  it("drops a rival's bearing when the point it names is unseen", () => {
    const {room, frames, id} = fighter();
    sendHot(room);
    expect(rowOf(frames, id)).toMatchObject({facing: 0, targetDist: 0});
  });

  it('keeps the bearing when that ground is lit as well', () => {
    const {room, seat, frames, id} = fighter();
    seat.view!.vision.visible[tileIdx(43, 41, room.world!.map.size)] = 1;
    sendHot(room);
    expect(rowOf(frames, id)).toMatchObject({facing: 64, targetDist: 20});
  });

  it('puts a point that lands on a tile line back on it', () => {
    // cos(3π/2) is -1.8e-16, which would floor into the tile before.
    const at = facedPoint({
      x: 30.5,
      y: 3,
      facing: 192,
      targetDist: 20,
    } as UnitRow)!;
    expect(at.x).toBeCloseTo(28);
    expect(Math.floor(at.y)).toBe(3);
  });
});

describe('what a seat is told of a rival', () => {
  it('gets neither their roster entry nor their ground until it looks', () => {
    const {room, seat, frames} = rig();
    const keep = rivalKeep(room, seat);
    sendInit(room, seat);
    const init = decodeState(frames.at(-1)!);
    expect(init?.kind).toBe('init');
    if (init?.kind !== 'init') return;
    const idx = tileIdx(keep.x, keep.y, init.map.size);
    expect(init.map.buildingAt[idx]).toBe(-1);
    expect(init.map.blocked[idx]).toBe(0);
    const json = init.json as {
      buildings: BuildingSnap[];
      players: {id: number; stock: object; population: number}[];
    };
    expect(json.buildings.map(b => b.id)).not.toContain(keep.id);
    expect(json.players[1]).toMatchObject({stock: {}, population: 0});
  });

  it('sees the walls of a building in sight, not what is in it', () => {
    const {room, seat, frames} = rig();
    const keep = rivalKeep(room, seat);
    seat.view!.vision.visible[
      tileIdx(keep.x + 1, keep.y + 1, room.world!.map.size)
    ] = 1;
    sendStruct(room, [], []);
    const seen = structs(frames)[0]!.buildings!.changed.find(
      b => b.id === keep.id,
    );
    expect(seen).toMatchObject({type: BuildingTypeId.headquarters, stock: {}});
    expect(Object.keys(keep.stock).length).toBeGreaterThan(0);
  });
});

/** A decided match lifts the fog for every seat, and the ground the fog
 * held back has to come with it. */
describe('sendStruct: the fog lifting owes what it hid', () => {
  const keepTile = (room: Room, seat: Seat): number => {
    const keep = rivalKeep(room, seat);
    const idx = tileIdx(keep.x, keep.y, room.world!.map.size);
    expect(seat.view!.vision.explored[idx]).toBe(0);
    return idx;
  };
  const deltasAt = (frames: Uint8Array[], idx: number): MapDelta[] =>
    structs(frames)
      .flatMap(s => s.mapDeltas)
      .filter(d => d.idx === idx);

  it('sends a decided match the ground it never scouted, once', () => {
    const {room, seat, frames} = rig();
    const idx = keepTile(room, seat);
    sendStruct(room, [], []);
    expect(deltasAt(frames, idx)).toHaveLength(0);

    room.world!.outcome = {state: MatchState.over, winner: seat.playerId};
    room.world!.tick += 10;
    sendStruct(room, [], []);
    expect(deltasAt(frames, idx)).toHaveLength(1);
    expect(deltasAt(frames, idx)[0]!.buildingAt).toBe(
      room.world!.map.buildingAt[idx],
    );

    room.world!.tick += 10;
    sendStruct(room, [], []);
    expect(deltasAt(frames, idx)).toHaveLength(1);
  });

  it('ships the whole map to a seat that rejoins a decided match', () => {
    const {room, seat, frames} = rig();
    const idx = keepTile(room, seat);
    room.world!.outcome = {state: MatchState.over, winner: seat.playerId};
    sendInit(room, seat);
    const init = decodeState(frames.at(-1)!);
    expect(init?.kind === 'init' && init.map.buildingAt[idx]).toBe(
      room.world!.map.buildingAt[idx],
    );
    room.world!.tick += 10;
    sendStruct(room, [], []);
    expect(deltasAt(frames, idx)).toHaveLength(0);
  });
});
