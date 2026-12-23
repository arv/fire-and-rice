import {describe, expect, it} from 'vitest';
import type {WebSocket} from 'ws';
import {HotDecoder} from '../../src/protocol/hotCodec.ts';
import type {LobbyConfig} from '../../src/protocol/lobby.ts';
import type {
  BuildingSnap,
  BuildingsUpdate,
  PlayerSnap,
} from '../../src/protocol/messages.ts';
import type {UnitRow} from '../../src/protocol/sabLayout.ts';
import {decodeState} from '../../src/protocol/state.ts';
import type {StatsUpdate} from '../../src/protocol/statsFeed.ts';
import {DEFAULT_MAP_SIZE, tileIdx} from '../../src/shared/grid.ts';
import {SEASON_TICKS} from '../../src/sim/defs/seasons.ts';
import type {GameEvent} from '../../src/sim/events.ts';
import * as BuildingStatus from '../../src/sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../../src/sim/ids/commandKindEnum.ts';
import * as EventKind from '../../src/sim/ids/eventKindEnum.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import * as NodeId from '../../src/sim/ids/nodeIdEnum.ts';
import * as UnitAction from '../../src/sim/ids/unitActionEnum.ts';
import * as UnitOrder from '../../src/sim/ids/unitOrderEnum.ts';
import * as UnitTypeId from '../../src/sim/ids/unitTypeIdEnum.ts';
import {reapedRice} from '../../src/sim/systems/submission.ts';
import {getSlice} from '../../src/sim/systems/system.ts';
import {varietyOf} from '../../src/sim/systems/variety.ts';
import {weatherSlice, type Weather} from '../../src/sim/systems/weather.ts';
import {
  destroyBuilding,
  killUnit,
  placeBuilding,
  spawnUnit,
  tileChanged,
  type MapDelta,
  type Unit,
  type World,
} from '../../src/sim/world.ts';
import {
  pumpRoom,
  queueCommands,
  type Room,
  RoomTable,
  type Seat,
  TICK_MS,
} from './rooms.ts';
import {
  facedPoint,
  recomputeVision,
  sendHot,
  sendInit,
  sendStruct,
} from './sync.ts';

const rooms = new RoomTable();
type Sent = {stats?: StatsUpdate};

/** A two-seat match with one human whose socket keeps what is written. */
function rig(more: Partial<LobbyConfig> = {}): {
  room: Room;
  seat: Seat;
  frames: Uint8Array[];
} {
  const room = rooms.createRoom('closed', {
    ai: 1,
    seed: 7,
    size: DEFAULT_MAP_SIZE,
    difficulty: 'normal',
    ...more,
  });
  const frames: Uint8Array[] = [];
  const ws = {
    bufferedAmount: 0,
    send: (f: Uint8Array) => frames.push(f),
    terminate: () => {},
  } as unknown as WebSocket;
  const seat = rooms.addSeat(room, 'human', ws);
  rooms.startMatch(room);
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

/** A client must not learn what its fog hides by naming ids at it. The sim
 * refuses the order, and the sim only ever runs here. */
describe('an attack on a named target, as a client sends it', () => {
  /** A match, with an ashigaru of the human seat by its headquarters. */
  function armed(): {room: Room; seat: Seat; soldier: Unit; seq: number} {
    const {room, seat} = rig();
    const world = room.world!;
    const home = [...world.buildings.values()].find(
      b => b.owner === seat.playerId,
    )!;
    const soldier = spawnUnit(
      world,
      UnitTypeId.ashigaru,
      seat.playerId,
      home.x - 1.5,
      home.y + 0.5,
    );
    return {room, seat, soldier, seq: seat.lastSeq};
  }

  /** The client's frame, then one tick of the room. */
  function attack(
    {room, seat, soldier, seq}: ReturnType<typeof armed>,
    targetId: number,
  ): void {
    queueCommands(room, seat, seq + 1, [
      {kind: CommandKind.attackTarget, unitIds: [soldier.id], targetId},
    ]);
    pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
  }

  const stood = (soldier: Unit): unknown => ({
    order: soldier.order,
    targetId: soldier.targetId,
    path: soldier.path,
  });
  const idle = {order: UnitOrder.none, targetId: -1, path: []};

  it('ignores a unit out of sight', () => {
    const match = armed();
    const keep = rivalKeep(match.room, match.seat);
    const hidden = spawnUnit(
      match.room.world!,
      UnitTypeId.settler,
      keep.owner,
      keep.x - 1.5,
      keep.y + 0.5,
    );
    recomputeVision(match.room);
    expect(match.seat.view!.vision.canSee(hidden.x, hidden.y)).toBe(false);
    attack(match, hidden.id);
    expect(stood(match.soldier)).toEqual(idle);
  });

  it('ignores a building out of sight', () => {
    const match = armed();
    attack(match, rivalKeep(match.room, match.seat).id);
    expect(stood(match.soldier)).toEqual(idle);
  });

  it('goes after a unit in sight', () => {
    const match = armed();
    const {soldier} = match;
    const seen = spawnUnit(
      match.room.world!,
      UnitTypeId.settler,
      rivalKeep(match.room, match.seat).owner,
      soldier.x - 3,
      soldier.y,
    );
    attack(match, seen.id);
    expect(soldier.targetId).toBe(seen.id);
  });
});

/** An offer of submission tells how weak a rival is, so only the seat it is
 * made to may hear of it. Who is whose vassal is everybody's business. */
describe('an offer of submission, over the wire', () => {
  interface Client {
    seat: Seat;
    frames: Uint8Array[];
  }

  /** Two people and a computer seat. The first has four times its army and
   * a harvest to its none; the second has no harvest. */
  function table(): {room: Room; clients: [Client, Client]} {
    const room = rooms.createRoom('closed', {
      ai: 1,
      seed: 7,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const join = (): Client => {
      const frames: Uint8Array[] = [];
      const ws = {
        bufferedAmount: 0,
        send: (f: Uint8Array) => frames.push(f),
        terminate: () => {},
      } as unknown as WebSocket;
      return {seat: rooms.addSeat(room, 'human', ws), frames};
    };
    const clients: [Client, Client] = [join(), join()];
    rooms.startMatch(room);
    const world = room.world!;
    // The computer seat keeps one soldier.
    const theirs = [...world.units.values()].filter(
      u => u.owner === 2 && u.kind === UnitTypeId.ashigaru,
    );
    for (const u of theirs.slice(1)) killUnit(world, u);
    const home = world.starts[0]!;
    for (let i = 0; i < 4; i++) {
      spawnUnit(world, UnitTypeId.ashigaru, 0, home.x - 2.5, home.y + i + 0.5);
    }
    reapedRice(world, 0, 12);
    return {room, clients};
  }

  function tick(room: Room): void {
    pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
  }

  function endSeason(room: Room): void {
    const world = room.world!;
    world.tick = Math.ceil((world.tick + 1) / SEASON_TICKS) * SEASON_TICKS - 1;
    tick(room);
  }

  /** Every players list and event a seat has been sent, rejoins included. */
  function heard(client: Client): {
    players: PlayerSnap[][];
    events: GameEvent[];
  } {
    const players: PlayerSnap[][] = [];
    const events: GameEvent[] = [];
    for (const frame of client.frames) {
      const s = decodeState(frame);
      if (s?.kind !== 'struct' && s?.kind !== 'init') continue;
      const json = s.json as {players?: PlayerSnap[]; events?: GameEvent[]};
      if (json.players) players.push(json.players);
      events.push(...(json.events ?? []));
    }
    return {players, events};
  }

  const offered = (client: Client): GameEvent[] =>
    heard(client).events.filter(e => e.kind === EventKind.submissionOffered);

  it('reaches only the seat it is made to, rejoining or not', () => {
    const {room, clients} = table();
    const [strong, bystander] = clients;
    endSeason(room);
    endSeason(room);
    // Past the gap between structural frames.
    for (let i = 0; i < 10; i++) tick(room);
    for (const client of clients) sendInit(room, client.seat);

    expect(offered(strong)).toHaveLength(1);
    expect(heard(strong).players.at(-1)![0]!.offers).toEqual([2]);
    expect(offered(bystander)).toEqual([]);
    const told = heard(bystander).players;
    expect(told.length).toBeGreaterThan(0);
    for (const players of told) {
      expect(players.map(p => p.offers)).toEqual([[], [], []]);
      expect(players[2]!.stock).toEqual({});
      expect(players[2]!.population).toBe(0);
    }
  });

  it('is answered through the server, by that seat alone', () => {
    const {room, clients} = table();
    const [strong, bystander] = clients;
    endSeason(room);
    endSeason(room);
    const accept = {
      kind: CommandKind.answerSubmission,
      from: 2,
      accept: true,
    } as const;
    queueCommands(room, bystander.seat, bystander.seat.lastSeq + 1, [accept]);
    tick(room);
    expect(room.world!.players[2]!.lord).toBe(-1);
    queueCommands(room, strong.seat, strong.seat.lastSeq + 1, [accept]);
    for (let i = 0; i < 10; i++) tick(room);
    expect(room.world!.players[2]!.lord).toBe(0);
    for (const client of clients) {
      const players = heard(client).players.at(-1)!;
      expect(players[2]!.lord).toBe(0);
      expect(players[2]!.stock).toEqual({});
      expect(players[0]!.offers).toEqual([]);
    }
  });
});

describe('the statistics a seat is sent', () => {
  it("holds nothing of a rival's but its prestige", () => {
    const {room, seat, frames} = rig();
    const rival = 1 - seat.playerId;
    for (let i = 0; i < 700; i++) {
      pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
    }
    sendInit(room, seat);
    for (let i = 0; i < 10; i++) {
      pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
    }
    const sent = frames.flatMap(f => {
      const s = decodeState(f);
      const stats = s?.kind === 'struct' ? (s.json as Sent).stats : undefined;
      return stats ? [stats] : [];
    });
    // Once as the match began, and all of it again after the rejoin.
    expect(sent.at(-1)!.all).toBe(true);
    expect(sent.at(-1)!.samples.length).toBeGreaterThanOrEqual(2);
    for (const {samples} of sent) {
      for (const sample of samples) {
        expect(sample.seats[seat.playerId]!.full).toBeDefined();
        expect(Object.keys(sample.seats[rival]!)).toEqual(['prestige']);
      }
    }
  });
});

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

describe('the init frame', () => {
  it("tells the seat the match's home ground and omens", () => {
    const {room, seat, frames} = rig({home: 'upland', omens: ['lean']});
    sendInit(room, seat);
    const init = decodeState(frames.at(-1)!);
    expect(init?.kind).toBe('init');
    if (init?.kind !== 'init') return;
    expect((init.json as {variety: unknown}).variety).toEqual(
      varietyOf(room.world!),
    );
    expect(varietyOf(room.world!).omens).toHaveLength(1);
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

    Object.assign(room.world!.outcome, {
      state: MatchState.over,
      winner: seat.playerId,
    });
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
    Object.assign(room.world!.outcome, {
      state: MatchState.over,
      winner: seat.playerId,
    });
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

/** What a pump does with a burst's tile changes. */
function publish(room: Room): void {
  recomputeVision(room);
  sendStruct(room, room.world!.pendingDeltas.splice(0), []);
}

function lastInit(frames: Uint8Array[]) {
  const frame = decodeState(frames.at(-1)!);
  if (frame?.kind !== 'init') throw new Error('no init frame');
  return {...frame, json: frame.json as {buildings: BuildingSnap[]}};
}

/** A tree on open ground this seat has never looked at. */
function farTree(world: World, seat: Seat): number {
  const idx = world.map.node.findIndex(
    (node, i) => node === NodeId.tree && !seat.view!.vision.explored[i],
  );
  expect(idx).toBeGreaterThanOrEqual(0);
  return idx;
}

describe('a seat knows only what it has seen', () => {
  it('hears nothing of ground that changed where it never looked', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    // A rival fells a tree and levels the ground, out of anyone's sight.
    const height = world.map.height[idx]!;
    world.map.node[idx] = NodeId.none;
    world.map.height[idx] = height + 1;
    tileChanged(world, idx);
    publish(room);
    expect(
      structs(frames).flatMap(s => s.mapDeltas.map(d => d.idx)),
    ).not.toContain(idx);
    sendInit(room, seat);
    const {map} = lastInit(frames);
    expect(map.node[idx]).toBe(NodeId.tree);
    expect(map.height[idx]).toBe(height);
    expect(map.blocked[idx]).toBe(1);
  });

  it('rejoins to explored ground as it last saw it, not as it is', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    const {size} = world.map;
    const x = (idx % size) + 0.5;
    const y = ((idx / size) | 0) + 0.5;
    // A scout looks, and leaves.
    const scout = spawnUnit(world, UnitTypeId.settler, seat.playerId, x, y + 1);
    publish(room);
    world.units.delete(scout.id);
    publish(room);
    expect(seat.view!.vision.explored[idx]).toBe(1);
    expect(seat.view!.vision.visible[idx]).toBe(0);

    world.map.node[idx] = NodeId.none;
    tileChanged(world, idx);
    publish(room);
    sendInit(room, seat);
    expect(lastInit(frames).map.node[idx]).toBe(NodeId.tree);

    // Looking again is what brings the news.
    spawnUnit(world, UnitTypeId.settler, seat.playerId, x, y + 1);
    publish(room);
    sendInit(room, seat);
    expect(lastInit(frames).map.node[idx]).toBe(NodeId.none);
  });

  it('keeps what its people saw while its player was away', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    const {size} = world.map;
    seat.connected = false;
    const scout = spawnUnit(
      world,
      UnitTypeId.settler,
      seat.playerId,
      (idx % size) + 0.5,
      ((idx / size) | 0) + 1.5,
    );
    publish(room);
    world.map.node[idx] = NodeId.none;
    tileChanged(world, idx);
    publish(room);
    world.units.delete(scout.id);
    publish(room);
    seat.connected = true;
    sendInit(room, seat);
    expect(lastInit(frames).map.node[idx]).toBe(NodeId.none);
  });

  it('remembers a rival building it saw until it sees it gone', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    const {size} = world.map;
    const x = idx % size;
    const y = (idx / size) | 0;
    world.map.node[idx] = NodeId.none;
    const hut = placeBuilding(world, BuildingTypeId.woodcutter, 1, x, y, {
      built: true,
    });
    const known = () => {
      sendInit(room, seat);
      const init = lastInit(frames);
      return {
        there: init.json.buildings.some(b => b.id === hut.id),
        tile: init.map.buildingAt[idx],
      };
    };
    publish(room);
    expect(known()).toEqual({there: false, tile: -1});

    const stand = () =>
      spawnUnit(world, UnitTypeId.settler, seat.playerId, x + 0.5, y - 0.5);
    let scout = stand();
    publish(room);
    world.units.delete(scout.id);
    publish(room);
    expect(known()).toEqual({there: true, tile: hut.id});

    destroyBuilding(world, hut);
    world.buildings.delete(hut.id);
    publish(room);
    expect(known()).toEqual({there: true, tile: hut.id});

    scout = stand();
    publish(room);
    expect(known()).toEqual({there: false, tile: -1});
  });

  it('sees its own building come down with none of its people near', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    const {size} = world.map;
    world.map.node[idx] = NodeId.none;
    const hut = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      seat.playerId,
      idx % size,
      (idx / size) | 0,
      {built: true},
    );
    const tile = () => {
      sendInit(room, seat);
      return lastInit(frames).map.buildingAt[idx];
    };
    publish(room);
    expect(tile()).toBe(hut.id);

    // Its own building was all that watched that ground.
    destroyBuilding(world, hut);
    world.buildings.delete(hut.id);
    publish(room);
    expect(tile()).toBe(-1);
  });

  it('knows a rival building and its ground alike when it falls as its watcher does', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    const {size} = world.map;
    const x = idx % size;
    const y = (idx / size) | 0;
    world.map.node[idx] = NodeId.none;
    const hut = placeBuilding(world, BuildingTypeId.woodcutter, 1, x, y, {
      built: true,
    });
    const scout = spawnUnit(
      world,
      UnitTypeId.settler,
      seat.playerId,
      x + 0.5,
      y - 0.5,
    );
    publish(room);
    // Whichever the seat is held to have seen, the roster and the ground
    // must say the same.
    destroyBuilding(world, hut);
    world.buildings.delete(hut.id);
    world.units.delete(scout.id);
    publish(room);
    sendInit(room, seat);
    const init = lastInit(frames);
    expect(init.json.buildings.some(b => b.id === hut.id)).toBe(
      init.map.buildingAt[idx] === hut.id,
    );
  });

  it('knows a rival building gone with its ground, though nobody is there to tell', () => {
    const {room, seat, frames} = rig();
    const world = room.world!;
    const idx = farTree(world, seat);
    const {size} = world.map;
    const x = idx % size;
    const y = (idx / size) | 0;
    world.map.node[idx] = NodeId.none;
    const hut = placeBuilding(world, BuildingTypeId.woodcutter, 1, x, y, {
      built: true,
    });
    const scout = spawnUnit(
      world,
      UnitTypeId.settler,
      seat.playerId,
      x + 0.5,
      y - 0.5,
    );
    publish(room);
    // The seat's player is away. The hut falls as the scout leaves, in a
    // pump between two workings of the sight: the ground is learnt by the
    // sight there was, and so must the building be.
    seat.connected = false;
    destroyBuilding(world, hut);
    world.buildings.delete(hut.id);
    world.units.delete(scout.id);
    sendStruct(room, world.pendingDeltas.splice(0), []);
    publish(room);
    seat.connected = true;
    sendInit(room, seat);
    const init = lastInit(frames);
    expect({
      there: init.json.buildings.some(b => b.id === hut.id),
      tile: init.map.buildingAt[idx],
    }).toEqual({there: false, tile: -1});
  });

  it("is told nothing of what goes on inside a rival's walls", () => {
    const {room, seat, frames} = rig();
    const keep = rivalKeep(room, seat);
    keep.status = BuildingStatus.noInput;
    keep.paused = true;
    keep.spoilTick = 900;
    const guard = spawnUnit(
      room.world!,
      UnitTypeId.ashigaru,
      1,
      keep.x,
      keep.y,
    );
    guard.inside = true;
    guard.homeId = keep.id;
    spawnUnit(
      room.world!,
      UnitTypeId.settler,
      seat.playerId,
      keep.x - 1,
      keep.y,
    );
    recomputeVision(room);
    sendInit(room, seat);
    expect(
      lastInit(frames).json.buildings.find(b => b.id === keep.id),
    ).toMatchObject({
      garrison: 0,
      status: BuildingStatus.ok,
      paused: false,
      spoilTick: -1,
    });
  });

  it("is not told a rival's standing orders", () => {
    const {room, seat, frames} = rig();
    const u = spawnUnit(room.world!, UnitTypeId.musketeer, 1, 40.5, 41);
    u.order = UnitOrder.patrol;
    u.ammo = 5;
    seat.view!.vision.visible[tileIdx(40, 41, room.world!.map.size)] = 1;
    sendHot(room);
    expect(rowOf(frames, u.id)).toMatchObject({order: UnitOrder.none, ammo: 0});
  });
});

describe('the weather', () => {
  /** The weather in every structural frame that carried any. */
  const told = (frames: Uint8Array[]): Weather[] =>
    structs(frames).flatMap(s => {
      const {weather} = s as {weather?: Weather};
      return weather ? [weather] : [];
    });

  it('reaches a seat once, again when it changes, and after a rejoin', () => {
    const {room, seat, frames} = rig();
    const later = () => {
      room.world!.tick += 10;
      sendStruct(room, [], []);
    };
    later();
    later();
    expect(told(frames)).toEqual([{rain: false, typhoon: null}]);

    getSlice(room.world!, weatherSlice).rain = true;
    later();
    expect(told(frames).at(-1)).toMatchObject({rain: true});
    expect(told(frames)).toHaveLength(2);

    sendInit(room, seat);
    later();
    expect(told(frames)).toHaveLength(3);
  });
});
