/**
 * What rooms full of busy seats cost: bytes to each seat, time per pump,
 * memory, and what a restart costs. A measurement, not a check.
 *
 *   node --expose-gc server/src/bench.ts [--rooms=1] [--carriers=150]
 *     [--buildings=60] [--soldiers=30] [--minutes=3]
 *
 * Each room is a flat 144-tile map with a working town in each quarter and a
 * company of soldiers marching about it, on the real rooms.ts and sync.ts,
 * with sockets that only count. Rooms are pumped one tick at a time as fast
 * as they go, so the clock of the match is not the clock on the wall.
 *
 * On a busy machine read the processor time: the wall times then measure how
 * long the process waited for a core.
 */
import {performance} from 'node:perf_hooks';
import type {WebSocket} from 'ws';
import {STATE_HOT} from '../../src/protocol/hotCodec.ts';
import {landscapeMemory} from '../../src/protocol/seatMemory.ts';
import {STATE_INIT, STATE_STRUCT} from '../../src/protocol/state.ts';
import {Rng} from '../../src/shared/rng.ts';
import {plantGrove, spawnSettlers} from '../../src/sim/debug/scenario.ts';
import {drainKilns} from '../../src/sim/debug/town.ts';
import {START_STOCK} from '../../src/sim/defs/economy.ts';
import {goodEntries} from '../../src/sim/defs/goods.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {placementProblem} from '../../src/sim/footprint.ts';
import * as BuildingTypeId from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../../src/sim/ids/commandKindEnum.ts';
import * as GoodId from '../../src/sim/ids/goodIdEnum.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import type {BuildingTypeId as BuildingType} from '../../src/sim/ids/types.ts';
import * as UnitTypeId from '../../src/sim/ids/unitTypeIdEnum.ts';
import {playMin} from '../../src/sim/map.ts';
import {bareWorld} from '../../src/sim/testUtils.ts';
import {
  placeBuilding,
  spawnUnit,
  walkableTilesNear,
  type World,
} from '../../src/sim/world.ts';
import {roomFromRecord, roomToRecord} from './roomRecord.ts';
import {
  pumpRoom,
  queueCommands,
  type Room,
  RoomTable,
  TICK_MS,
} from './rooms.ts';
import {SeatView, recomputeVision, sendInit} from './sync.ts';

const table = new RoomTable();
const args = new Map(
  process.argv.slice(2).map(a => {
    const [key, value] = a.replace(/^--/, '').split('=');
    return [key!, Number(value)] as const;
  }),
);
const ROOMS = args.get('rooms') ?? 1;
const CARRIERS = args.get('carriers') ?? 150;
const BUILDINGS = args.get('buildings') ?? 60;
const SOLDIERS = args.get('soldiers') ?? 30;
const MINUTES = args.get('minutes') ?? 3;

const SEATS = 4;
const PLAY = 144;
const QUARTER = PLAY / 2;
const BAND_DEPTH = 15;
const BANDS = 4;

/** A seat's quarter of the map, by its top-left tile. */
function quarter(world: World, seat: number): {x: number; y: number} {
  const m = playMin(world.map);
  return {x: m + (seat % 2) * QUARTER, y: m + (seat >> 1) * QUARTER};
}

function replant(world: World): void {
  for (let seat = 0; seat < SEATS; seat++) {
    const at = quarter(world, seat);
    for (let band = 0; band < BANDS; band++) {
      const top = at.y + 4 + band * BAND_DEPTH;
      plantGrove(world, at.x + 3, top, QUARTER - 6, 3, 4);
    }
  }
}

/** The town of sim/debug/town.ts, folded into one quarter per seat: rows of
 * woodcutters along strips of forest, rows of kilns between them. */
function fourTowns(seed: number): World {
  const world = bareWorld(SEATS, PLAY, seed);
  for (let seat = 0; seat < SEATS; seat++) {
    const at = quarter(world, seat);
    let placed = 0;
    const put = (type: BuildingType, x: number, y: number): boolean => {
      const view = {map: world.map, buildings: world.buildings.values()};
      if (placementProblem(view, seat, type, x, y, 0) !== null) return false;
      placeBuilding(world, type, seat, x, y, {built: true});
      placed++;
      return true;
    };
    const stores = [
      [20, 33],
      [50, 33],
    ].flatMap(([x, y]) => {
      const before = world.nextId;
      return put(BuildingTypeId.headquarters, at.x + x!, at.y + y!)
        ? [world.buildings.get(before)!]
        : [];
    });
    for (let band = 0; band < BANDS && placed < BUILDINGS; band++) {
      const top = at.y + 4 + band * BAND_DEPTH;
      for (let x = at.x + 4; x < at.x + QUARTER - 5; x += 5) {
        if (placed < BUILDINGS) put(BuildingTypeId.woodcutter, x, top + 5);
        if (placed < BUILDINGS) put(BuildingTypeId.charcoalKiln, x, top + 9);
      }
    }
    for (const store of stores) {
      for (const [good, n] of goodEntries(START_STOCK)) {
        store.stock[good] = n * 40;
      }
      store.stock[GoodId.axe] = BUILDINGS;
      store.stock[GoodId.hammer] = 10;
      spawnSettlers(
        world,
        seat,
        store.x + 1,
        store.y + 6,
        Math.ceil((CARRIERS + placed) / stores.length),
      );
    }
    for (const idx of walkableTilesNear(
      world.map,
      at.x + 36,
      at.y + 36,
      SOLDIERS,
    )) {
      spawnUnit(
        world,
        UnitTypeId.ashigaru,
        seat,
        (idx % world.map.size) + 0.5,
        ((idx / world.map.size) | 0) + 0.5,
      );
    }
  }
  replant(world);
  world.pendingDeltas.length = 0;
  return world;
}

interface Tally {
  frames: number;
  bytes: number;
}

/** Bytes a seat was sent, by the frame's tag. */
type Wire = Map<number, Tally>;

function countingSocket(wire: Wire): WebSocket {
  return {
    bufferedAmount: 0,
    send(frame: Uint8Array) {
      const tally = wire.get(frame[0]!) ?? {frames: 0, bytes: 0};
      tally.frames++;
      // The WebSocket header of a server's frame, TCP and TLS left out.
      tally.bytes +=
        frame.length + (frame.length < 126 ? 2 : frame.length < 65536 ? 4 : 10);
      wire.set(frame[0]!, tally);
    },
    terminate() {},
  } as unknown as WebSocket;
}

function busyRoom(n: number): {room: Room; wires: Wire[]} {
  const room = table.createRoom('closed', {
    ai: 0,
    seed: 100 + n,
    size: PLAY,
    difficulty: 'normal',
  });
  const wires: Wire[] = [];
  for (let i = 0; i < SEATS; i++) {
    const wire: Wire = new Map();
    wires.push(wire);
    table.addSeat(room, 'human', countingSocket(wire));
  }
  table.startMatch(room);
  // The towns in place of the match that was started.
  room.world = fourTowns(5 + n);
  room.replay = undefined;
  for (const seat of room.seats) {
    seat.view = new SeatView(landscapeMemory(room.world));
  }
  recomputeVision(room);
  for (const seat of room.seats) sendInit(room, seat);
  return {room, wires};
}

const orders = new Rng(1);
let seq = 0;

/** Keep the town busy and the soldiers on the move. */
function stress(room: Room): void {
  const world = room.world!;
  const t = world.tick;
  if (t % (TICKS_PER_SECOND * 5) === 0) drainKilns(world);
  if (t > 0 && t % (TICKS_PER_SECOND * 60) === 0) replant(world);
  if (t % (TICKS_PER_SECOND * 15) !== 0) return;
  for (const seat of room.seats) {
    const at = quarter(world, seat.playerId);
    const unitIds = [...world.units.values()]
      .filter(u => u.owner === seat.playerId && u.kind === UnitTypeId.ashigaru)
      .map(u => u.id);
    queueCommands(room, seat, ++seq, [
      {
        kind: CommandKind.moveUnits,
        unitIds,
        x: at.x + 10 + orders.int(QUARTER - 20),
        y: at.y + 10 + orders.int(QUARTER - 20),
        queue: false,
      },
    ]);
  }
}

const times: number[] = [];
/** Processor time spent in the timed advances, every thread's, in ms. */
let processorMs = 0;

function advance(rooms: {room: Room}[], ticks: number, timed: boolean): void {
  const started = process.cpuUsage();
  for (let i = 0; i < ticks; i++) {
    for (const {room} of rooms) {
      stress(room);
      const from = performance.now();
      pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
      if (timed) times.push(performance.now() - from);
    }
  }
  if (!timed) return;
  const used = process.cpuUsage(started);
  processorMs += (used.user + used.system) / 1000;
}

const MB = 1024 * 1024;

function memory(): {heap: number; arrays: number; rss: number} {
  const gc = (globalThis as {gc?: () => void}).gc;
  if (!gc) throw new Error('run with --expose-gc');
  gc();
  gc();
  const m = process.memoryUsage();
  return {heap: m.heapUsed / MB, arrays: m.arrayBuffers / MB, rss: m.rss / MB};
}

function showMemory(label: string, m: ReturnType<typeof memory>): void {
  console.log(
    `${label}: heap ${m.heap.toFixed(0)} MB, array buffers ` +
      `${m.arrays.toFixed(0)} MB, resident ${m.rss.toFixed(0)} MB`,
  );
}

function showWire(label: string, wires: Wire[], seconds: number): void {
  console.log(label);
  wires.forEach((wire, i) => {
    const rate = (tag: number): string => {
      const t = wire.get(tag) ?? {frames: 0, bytes: 0};
      return `${(t.bytes / 1024 / seconds).toFixed(1)} KiB/s (${(t.frames / seconds).toFixed(1)}/s)`;
    };
    const total = [STATE_HOT, STATE_STRUCT].reduce(
      (sum, tag) => sum + (wire.get(tag)?.bytes ?? 0),
      0,
    );
    console.log(
      `  seat ${i}: ${(total / 1024 / seconds).toFixed(1)} KiB/s = ` +
        `units ${rate(STATE_HOT)} + the rest ${rate(STATE_STRUCT)}`,
    );
  });
}

function showTimes(label: string): void {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number): string =>
    sorted[Math.floor(q * (sorted.length - 1))]!.toFixed(2);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(
    `${label}, per pump (one room, one tick): processor ` +
      `${(processorMs / times.length).toFixed(2)} ms; wall mean ${mean.toFixed(2)}, ` +
      `median ${at(0.5)}, p95 ${at(0.95)}, p99 ${at(0.99)}, worst ${at(1)} ms`,
  );
  times.length = 0;
  processorMs = 0;
}

/** Units a seat is being told about, and buildings it knows of. */
function inView(room: Room): string {
  const world = room.world!;
  return room.seats
    .map(seat => {
      const view = seat.view!;
      let units = 0;
      for (const u of world.units.values()) {
        if (u.inside) continue;
        if (u.owner === seat.playerId || view.vision.canSee(u.x, u.y)) units++;
      }
      return units;
    })
    .join(', ');
}

const idle = memory();
showMemory('before any room', idle);

const rooms = Array.from({length: ROOMS}, (_, n) => busyRoom(n));
// A town takes a while to get going: travel fields, jobs, trails.
advance(rooms, TICKS_PER_SECOND * 90, false);

const first = rooms[0]!;
const world = first.room.world!;
console.log(
  `${ROOMS} room(s), each ${SEATS} seats on ${PLAY} tiles (grid ${world.map.size}): ` +
    `${world.units.size} people, ${world.buildings.size} buildings`,
);
console.log(`units in each seat's view: ${inView(first.room)}`);
for (const r of rooms) for (const wire of r.wires) wire.clear();

const measured = TICKS_PER_SECOND * 60 * MINUTES;
advance(rooms, measured, true);
showWire(
  `to each seat of the first room, over ${MINUTES} min:`,
  first.wires,
  measured / TICKS_PER_SECOND,
);
showTimes('in fog');
const busy = memory();
showMemory('with the rooms busy', busy);
console.log(
  `per room: heap +${((busy.heap - idle.heap) / ROOMS).toFixed(0)} MB, array buffers ` +
    `+${((busy.arrays - idle.arrays) / ROOMS).toFixed(0)} MB, resident ` +
    `+${((busy.rss - idle.rss) / ROOMS).toFixed(0)} MB`,
);

// A whole map frame, as a rejoin or a page coming back into view is sent.
for (const wire of first.wires) wire.clear();
let from = performance.now();
sendInit(first.room, first.room.seats[0]!);
console.log(
  `init frame: ${((first.wires[0]!.get(STATE_INIT)?.bytes ?? 0) / 1024).toFixed(0)} KiB, ` +
    `${(performance.now() - from).toFixed(1)} ms`,
);

// A restart.
from = performance.now();
const body = JSON.stringify(roomToRecord(first.room));
const saved = performance.now() - from;
from = performance.now();
const revived = roomFromRecord(JSON.parse(body), Date.now());
const restored = performance.now() - from;
revived.code = first.room.code;
const pumps: number[] = [];
for (let i = 0; i < 5; i++) {
  from = performance.now();
  pumpRoom(
    revived,
    revived.matchStartMs! + (revived.world!.tick + 1) * TICK_MS,
  );
  pumps.push(performance.now() - from);
}
console.log(
  `restart: snapshot ${(body.length / MB).toFixed(1)} MB a room, written in ` +
    `${saved.toFixed(0)} ms, read back in ${restored.toFixed(0)} ms; first pumps ` +
    `${pumps.map(p => p.toFixed(0)).join(', ')} ms`,
);

// The most a seat can be sent: a decided match shows everybody everything.
Object.assign(first.room.world!.outcome, {state: MatchState.over, winner: 0});
advance([first], TICKS_PER_SECOND * 5, false);
for (const wire of first.wires) wire.clear();
advance([first], TICKS_PER_SECOND * 60, true);
console.log(
  `units in each seat's view if all were lit: ${first.room.world!.units.size}`,
);
showWire('with the fog lifted, over 1 min:', first.wires.slice(0, 1), 60);
showTimes('fog lifted');
