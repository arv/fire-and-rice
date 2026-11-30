/**
 * Turning the authoritative world into per-seat frames.
 *
 * This is the file that ends information cheating. A client is not trusted
 * to hide what it has been told — it is never told. Everything a seat
 * receives passes through the filters here, so a maphack has nothing to
 * reveal and a debugger attached to the browser finds only what that seat
 * has legitimately observed.
 *
 * Two rules, lifted from how the renderer used to hide things:
 * - units by *current* visibility — a raider you saw a minute ago is gone
 * - buildings by *exploration*, frozen at last sight — a camp does not walk
 *   away, but nor do you watch it being built from across the map
 *
 * `pendingDeltas` and `pendingEvents` on the world are drain-once outboxes,
 * so they are emptied a single time per pump and then distributed. Draining
 * per seat would hand seat 0 the map deltas and leave everyone else stale.
 */

import {BuildingFeed} from '../../src/protocol/buildingFeed.ts';
import {HotEncoder} from '../../src/protocol/hotCodec.ts';
import type {
  BuildingSnap,
  MapSnapshot,
  PlayerSnap,
} from '../../src/protocol/messages.ts';
import type {UnitRow} from '../../src/protocol/sabLayout.ts';
import {
  garrisons,
  snapBuilding,
  snapMap,
  snapPlayers,
  unitRows,
} from '../../src/protocol/snapshot.ts';
import {encodeInit, encodeStructBody} from '../../src/protocol/state.ts';
import {tileCount} from '../../src/shared/grid.ts';
import {debugOverlay} from '../../src/sim/debug/overlay.ts';
import {EVERYONE, type GameEvent} from '../../src/sim/events.ts';
import {footprintCentre, footprintOf} from '../../src/sim/footprint.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import type {EntityId} from '../../src/sim/ids/types.ts';
import {inPlayArea, tileBlocks} from '../../src/sim/map.ts';
import {SeatVision} from '../../src/sim/visibility.ts';
import {tileDelta, type MapDelta, type World} from '../../src/sim/world.ts';
import type {Room, Seat} from './rooms.ts';

/** Ticks between structural-frame *checks* — a cadence cap, not a schedule:
 * a checked frame identical to the last one sent goes nowhere. */
const MIN_STRUCT_GAP = 5;

/**
 * Backpressure. A client whose TCP has stalled — a locked phone, a radio
 * drop — fires no 'close' for potentially minutes, while ws buffers every
 * frame in process memory. Hot frames are disposable (the renderer diffs
 * the two newest, and a gap reads as standing still), so they stop first;
 * a socket that keeps falling behind is not a client anymore and is cut,
 * which the rejoin-by-token path recovers from cleanly.
 */
const HOT_DROP_BUFFERED = 64 * 1024;
const STALLED_BUFFERED = 1024 * 1024;

/** Per-seat filtering state, sized to the room's world. */
export class SeatView {
  readonly vision: SeatVision;
  /** What the seat has been told about units, which the next hot frame is
   * a delta from. Replaced by sendInit: a new socket knows nothing. */
  hot = new HotEncoder();
  /** Enemy buildings as this seat last saw them, by id. */
  readonly lastSeen = new Map<EntityId, BuildingSnap>();
  /** Map news owed to this seat, held until the next structural frame. */
  readonly owedTiles = new Set<number>();
  /** Events owed likewise. They are drained from the world once per pump,
   * so a seat that is between structural frames has to keep its own copy
   * or the raid warning is simply lost. */
  readonly owedEvents: GameEvent[] = [];
  lastStructTick = -1;
  /** Which buildings the seat is up to date on. Replaced by sendInit. */
  buildings = new BuildingFeed();
  /** The other sections as last sent, stringified — how an unchanged one is
   * recognized and left out of the frame (and an entirely news-less frame
   * skipped). Reset by sendInit: the init frame re-baselines the client. */
  lastPlayersBody = '';
  lastMiscBody = '';
  /** When each tile's contents were last sent to this seat, stored as
   * `tick + 1` so 0 means "never" even for a send at tick 0. Compared
   * against Room.tileChangedTick (same offset) when ground is re-revealed,
   * so a tile the seat already knows correctly owes it nothing. */
  readonly tileSentTick: Uint32Array;
  /** Whether this seat has been sent the ground the fog held back from it
   * since it began seeing everything (seesAll). Owed once, by the frame
   * that lifts the fog (oweBacklog) or by an init frame that ships the
   * whole map. */
  backlogSent = false;

  constructor(size: number) {
    this.vision = new SeatVision(size);
    this.tileSentTick = new Uint32Array(tileCount(size));
  }
}

/** Whether the seat is too far behind to be sent a hot frame this time. */
function backedUp(seat: Seat): boolean {
  return (seat.ws?.bufferedAmount ?? 0) >= HOT_DROP_BUFFERED;
}

function send(seat: Seat, frame: Uint8Array): void {
  const ws = seat.ws;
  if (!seat.connected || !ws) return;
  if (ws.bufferedAmount >= STALLED_BUFFERED) {
    // Marked disconnected before the terminate so nothing else queues onto
    // the dead socket this pump; the 'close' handler does the rest of the
    // seat bookkeeping when the terminate lands.
    seat.connected = false;
    ws.terminate();
    return;
  }
  ws.send(frame);
}

/** Refresh every seat's vision and note what each one newly observed. */
export function recomputeVision(room: Room): void {
  const world = room.world;
  if (!world) return;
  for (const seat of room.seats) {
    if (!seat.view) continue;
    seat.view.vision.recompute(world, seat.playerId);
    // Newly lit ground: a delta only fires when a tile *changes*, so land
    // built on while we were not looking would stay wrong forever. Ground
    // that has not changed since this seat last received it owes nothing,
    // though — wandering sight circles re-reveal the same quiet tiles all
    // match long.
    for (const idx of seat.view.vision.revealed) {
      if (room.tileChangedTick[idx]! > seat.view.tileSentTick[idx]!) {
        seat.view.owedTiles.add(idx);
      }
    }
  }
}

/**
 * The map as this seat is allowed to know it at match start.
 *
 * The landscape goes out whole: terrain, height and what grows or lies on
 * it are the shape of the world, and the map reads as a void without them.
 * (Task 2E: as the sim starts flattening and felling, those carry news of a
 * rival and want withholding too.)
 *
 * Withheld is what a rival has built and where they walk: `buildingAt` and
 * `pathLevel` arrive tile by tile as ground is observed. `blocked` has to be
 * rebuilt rather than copied, because it is derived from both: a tile
 * blocked on open ground is a building by elimination, and the init frame is
 * resent on every rejoin. Unexplored ground gets only the landscape's share.
 */
function initialMap(world: World, view: SeatView, all = false): MapSnapshot {
  const map = snapMap(world);
  // A seat that sees everything has nothing left to be kept from.
  if (all) return map;
  for (let i = 0; i < tileCount(map.size); i++) {
    if (view.vision.explored[i]) continue;
    map.buildingAt[i] = -1;
    map.pathLevel[i] = 0;
    const x = i % map.size;
    const y = (i / map.size) | 0;
    map.blocked[i] =
      !inPlayArea(map, x, y) || tileBlocks(map.terrain[i]!, map.node[i]!)
        ? 1
        : 0;
  }
  return map;
}

/** Every seat's block, but only our own carries stores and head counts:
 * rival economies are what scouting is meant to cost. Policies and prestige
 * are public (hand-off sections 8 and 11). */
function redactPlayers(players: PlayerSnap[], seatId: number): PlayerSnap[] {
  return players.map(p =>
    p.id === seatId
      ? p
      : {
          ...p,
          stock: {},
          priceCut: {},
          population: 0,
          populationCap: 0,
          smithy: [],
        },
  );
}

/** A rival's building as a seat may see it: the walls, and the goods stacked
 * outside. What is behind the walls stays there. */
function redactBuilding(b: BuildingSnap): BuildingSnap {
  return {
    ...b,
    needs: {},
    inputs: {},
    stock: {},
    sales: [],
    recipe: -1,
    progress01: 0,
    productivity01: 0,
    missing: 0,
    staffed: false,
    priority: false,
    troops: [],
    training: [],
    keepGarrisons: false,
  };
}

function eventsFor(events: GameEvent[], seatId: number): GameEvent[] {
  return events.filter(e => e.playerId === EVERYONE || e.playerId === seatId);
}

/** Every live building snapped once, shared by all seats in a pump. */
function snapLiveBuildings(world: World): Map<EntityId, BuildingSnap> {
  const inside = garrisons(world);
  const out = new Map<EntityId, BuildingSnap>();
  for (const b of world.buildings.values()) {
    if (!b.dead) out.set(b.id, snapBuilding(b, inside.get(b.id)));
  }
  return out;
}

/**
 * The fallen see everything: an eliminated seat can act on nothing, so
 * there is nothing left to hide — and spectating a black map is no
 * consolation prize. A decided match is the same case for every seat at
 * once, and the one where it matters most: a seat beaten by a monument it
 * never scouted is owed a look at the thing that beat it.
 */
function seesAll(world: World, seatId: number): boolean {
  return (
    world.outcome.state === MatchState.over ||
    world.players[seatId]?.alive === false
  );
}

/**
 * The ground a seat that now sees everything (seesAll) was kept from:
 * what it explored and has not been back to since it changed, and what it
 * never saw that holds more than the landscape the init frame drew — a
 * building, a trail, or anything changed since the match began
 * (tileChangedTick starts every tile at 1). Without it the lifted fog
 * shows rival villages that were never scouted with grass through their
 * floors and no roads between them. Owed once, on the frame the fog lifts;
 * the deltas after it keep the seat current.
 */
function oweBacklog(room: Room, world: World, view: SeatView): void {
  view.backlogSent = true;
  const m = world.map;
  for (let i = 0; i < room.tileChangedTick.length; i++) {
    if (room.tileChangedTick[i]! <= view.tileSentTick[i]!) continue;
    if (
      view.vision.explored[i] ||
      room.tileChangedTick[i]! > 1 ||
      m.buildingAt[i]! >= 0 ||
      m.pathLevel[i]! > 0
    ) {
      view.owedTiles.add(i);
    }
  }
}

/** Buildings this seat may see: its own and currently-observed ones live,
 * previously-seen ones frozen as they were left. */
function buildingsFor(
  world: World,
  seatId: number,
  view: SeatView,
  snaps: Map<EntityId, BuildingSnap>,
): BuildingSnap[] {
  const out: BuildingSnap[] = [];
  const shown = new Set<EntityId>();
  const spectator = seesAll(world, seatId);
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    const own = b.owner === seatId;
    const centre = footprintCentre(footprintOf(b));
    if (own || spectator || view.vision.canSee(centre.x, centre.y)) {
      let snap = snaps.get(b.id)!;
      if (!own && !spectator) snap = redactBuilding(snap);
      if (!own) view.lastSeen.set(b.id, snap);
      out.push(snap);
      shown.add(b.id);
    }
  }
  // Remembered buildings: still standing but unobserved, or destroyed while
  // we were not watching. Either way the memory holds until we look again.
  for (const [id, snap] of view.lastSeen) {
    if (shown.has(id)) continue;
    const live = world.buildings.get(id);
    const centre = footprintCentre(footprintOf(snap));
    if (view.vision.canSee(centre.x, centre.y)) {
      // We are looking right at it and the world says it is gone.
      if (!live || live.dead) view.lastSeen.delete(id);
      continue;
    }
    if (view.vision.hasExplored(centre.x, centre.y)) out.push(snap);
  }
  return out;
}

export function sendInit(room: Room, seat: Seat): void {
  const world = room.world;
  const view = seat.view;
  if (!world || !view) return;
  // The frame carries the whole permitted map, so anything owed is moot —
  // explored ground is current as of this tick, unexplored ground has
  // never been sent and owes its first reveal. For a seat that sees
  // everything, the permitted map is all of it.
  const all = seesAll(world, seat.playerId);
  view.hot = new HotEncoder();
  view.owedTiles.clear();
  view.backlogSent = all;
  for (let i = 0; i < tileCount(world.map.size); i++) {
    view.tileSentTick[i] = all || view.vision.explored[i] ? world.tick + 1 : 0;
  }
  // The rosters ride the init frame itself, so the next struct frame must
  // compare against nothing and resend whatever has news.
  view.buildings = new BuildingFeed();
  view.lastPlayersBody = '';
  view.lastMiscBody = '';
  send(
    seat,
    encodeInit(
      world.tick,
      seat.playerId,
      initialMap(world, view, all),
      view.vision.explored,
      {
        buildings: buildingsFor(
          world,
          seat.playerId,
          view,
          snapLiveBuildings(world),
        ),
        players: redactPlayers(snapPlayers(world), seat.playerId),
        admin: {...world.admin},
        outcome: world.outcome,
        seats: room.seats.map(s => ({kind: s.kind})),
      },
    ),
  );
}

/** The 20 Hz frame, built per seat: our own units, plus whoever is lit. */
/**
 * The point a unit's facing + range bytes reconstruct: the enemy it is
 * striking, or the work under its hands — the site it is raising, the tile
 * it is felling, the post it is tending (snapshot.ts). Undefined when the
 * pair says there is nothing to face, which the range byte marks with zero.
 *
 * Exactly the arithmetic the renderer does to fly an archer's arrow, which
 * is the point: the pair IS that location, to an eighth of a tile, and
 * whoever holds the pair holds the location.
 */
export function facedPoint(u: UnitRow): {x: number; y: number} | undefined {
  const dist = u.targetDist / 8;
  if (dist <= 0) return undefined;
  const yaw = (u.facing / 256) * Math.PI * 2;
  return {
    x: onGrid(u.x + Math.sin(yaw) * dist),
    y: onGrid(u.y + Math.cos(yaw) * dist),
  };
}

/**
 * A coordinate a whisker off a whole tile line, put back on it. The
 * quarter-turn bearings do not come out of sin/cos exactly — cos(3π/2) is
 * -1.8e-16, not 0 — so a point that belongs on a tile line lands a hair
 * below it, and `canSee` floors, which reads that hair as the tile before.
 * A man working due west of ground the seat CAN see had his bearing
 * redacted for it. The pair is quantized to an eighth of a tile and a
 * 1.4-degree step in the first place, so a billionth either way is noise
 * beside what the bytes can say at all.
 */
function onGrid(v: number): number {
  const whole = Math.round(v);
  return Math.abs(v - whole) < 1e-9 ? whole : v;
}

export function sendHot(room: Room): void {
  const world = room.world;
  if (!world) return;
  // Nobody on the line, nothing to snapshot. Rooms restored after a deploy
  // simulate with every seat disconnected for up to five minutes before the
  // sweep — snapping every unit at 20 Hz for them was pure waste. Hidden
  // seats count as off the line too: a backgrounded phone told us not to
  // spend its radio on frames nobody is watching.
  if (!room.seats.some(s => s.view && s.connected && s.ws && !s.hidden)) return;
  const all: UnitRow[] = [...unitRows(world)];
  for (const seat of room.seats) {
    const view = seat.view;
    if (!view || !seat.connected || !seat.ws || seat.hidden) continue;
    const spectator = seesAll(world, seat.playerId);
    const mine: UnitRow[] = [];
    for (const u of all) {
      const own = spectator || u.owner === seat.playerId;
      if (!own && !view.vision.canSee(u.x, u.y)) continue;
      // A man can stand at the edge of what this seat can see while what he
      // is turned toward lies past it — an archer loosing into the dark, a
      // woodcutter at a tree or a builder at a frame on unseen ground. The
      // facing + range pair is that location (facedPoint above), so sending
      // it hands over ground buildingsFor would not: that holds a building
      // back until its own center is seen. The bytes go out only when the
      // point is visible too; zero is the wire's "nothing to face", so a
      // redacted unit reads as one that is simply not turned at anything,
      // and the renderer faces him by his own walk like any other.
      const at = own ? undefined : facedPoint(u);
      mine.push(
        at && !view.vision.canSee(at.x, at.y)
          ? {...u, facing: 0, targetDist: 0}
          : u,
      );
    }
    // A dropped frame must not be encoded: the next one is a delta from
    // the last one encoded. A stalled socket still goes through send, which
    // is what cuts it.
    if (backedUp(seat) && seat.ws.bufferedAmount < STALLED_BUFFERED) continue;
    send(seat, view.hot.encode(world.tick, mine));
  }
}

export function sendStruct(
  room: Room,
  deltas: MapDelta[],
  events: GameEvent[],
): void {
  const world = room.world;
  if (!world) return;
  // Lazy, and shared: seats only take struct frames every few ticks, and
  // when they do, the players (a building scan per player) and the building
  // snaps are built once for the whole room, not once per seat.
  let players: PlayerSnap[] | undefined;
  let snaps: Map<EntityId, BuildingSnap> | undefined;
  for (const seat of room.seats) {
    const view = seat.view;
    if (!view) continue;
    if (!seat.connected || !seat.ws || seat.hidden) {
      // Nothing to hold: a reconnect — and an unhide, which works the same
      // way — is answered with a fresh init frame carrying the whole map,
      // so a growing backlog would be waste.
      view.owedTiles.clear();
      view.owedEvents.length = 0;
      continue;
    }
    // Changes on ground we can see, plus ground we just walked into.
    // Spectators (eliminated seats, and every seat of a decided match) are
    // owed everything — the backlog the fog held back included, once.
    const spectator = seesAll(world, seat.playerId);
    if (spectator && !view.backlogSent) oweBacklog(room, world, view);
    for (const d of deltas) {
      if (spectator || view.vision.visible[d.idx]) view.owedTiles.add(d.idx);
    }
    view.owedEvents.push(...eventsFor(events, seat.playerId));

    const due = world.tick - view.lastStructTick >= MIN_STRUCT_GAP;
    if (!due && view.owedTiles.size === 0 && view.owedEvents.length === 0)
      continue;
    players ??= snapPlayers(world);
    snaps ??= snapLiveBuildings(world);
    view.lastStructTick = world.tick;
    const mapDeltas: MapDelta[] = [];
    for (const idx of view.owedTiles) {
      mapDeltas.push(tileDelta(world.map, idx));
      view.tileSentTick[idx] = world.tick + 1;
    }
    view.owedTiles.clear();
    const owedEvents = view.owedEvents.splice(0);
    // Each roster ships only when it differs from what this seat already
    // has: a frame carrying two tiles of trail wear used to drag the whole
    // building list and every player block along at 4 Hz, which was most
    // of the room's bandwidth. The frame is assembled from the compared
    // strings directly, so nothing is stringified twice.
    const buildings = view.buildings.next(
      buildingsFor(world, seat.playerId, view, snaps),
    );
    const playersBody = JSON.stringify(redactPlayers(players, seat.playerId));
    const miscBody = JSON.stringify([world.admin, world.outcome]);
    const playersChanged = playersBody !== view.lastPlayersBody;
    const miscChanged = miscBody !== view.lastMiscBody;
    // The debug overlay only while this seat's is open (the {t:'debug'}
    // lobby message), and then it counts as news every interval.
    const debug = seat.wantsDebug
      ? debugOverlay(world, seat.playerId)
      : undefined;
    if (
      mapDeltas.length === 0 &&
      owedEvents.length === 0 &&
      !buildings &&
      !playersChanged &&
      !miscChanged &&
      debug === undefined
    ) {
      continue; // a quiet interval — the seat already knows all of this
    }
    view.lastPlayersBody = playersBody;
    view.lastMiscBody = miscBody;
    let body =
      `{"mapDeltas":${JSON.stringify(mapDeltas)}` +
      `,"admin":${JSON.stringify(world.admin)}` +
      `,"events":${JSON.stringify(owedEvents)}` +
      `,"outcome":${JSON.stringify(world.outcome)}` +
      `,"invariantViolations":[]`;
    if (buildings) body += `,"buildings":${JSON.stringify(buildings)}`;
    if (playersChanged) body += `,"players":${playersBody}`;
    if (debug) body += `,"debug":${JSON.stringify(debug)}`;
    body += '}';
    send(seat, encodeStructBody(world.tick, body));
  }
}
