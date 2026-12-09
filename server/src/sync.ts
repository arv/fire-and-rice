/**
 * Turning the authoritative world into per-seat frames.
 *
 * This is the file that ends information cheating. A client is not trusted
 * to hide what it has been told — it is never told. Everything a seat
 * receives passes through the filters here, so a maphack has nothing to
 * reveal and a debugger attached to the browser finds only what that seat
 * has legitimately observed.
 *
 * Two rules:
 * - units by *current* visibility — a raider you saw a minute ago is gone
 * - ground and buildings by *memory*, frozen at last sight — a camp does not
 *   walk away, but nor do you watch it being built from across the map
 *
 * Each seat's memory of the ground is a copy of the map's mirrored grids
 * (SeatView.known): the landscape as the match began, changed only where the
 * seat has looked. Every tile that reaches a client comes out of that copy,
 * a rejoin's whole map included, so felled trees, levelled sites and rival
 * walls stay unknown until somebody goes and sees them.
 *
 * `pendingDeltas` and `pendingEvents` on the world are drain-once outboxes,
 * so they are emptied a single time per pump and then distributed. Draining
 * per seat would hand seat 0 the map deltas and leave everyone else stale.
 */

import {BuildingFeed} from '../../src/protocol/buildingFeed.ts';
import {HotEncoder} from '../../src/protocol/hotCodec.ts';
import type {
  Cargo,
  HeapSnap,
  BuildingSnap,
  MapSnapshot,
  PlayerSnap,
} from '../../src/protocol/messages.ts';
import type {UnitRow} from '../../src/protocol/sabLayout.ts';
import {
  garrisons,
  snapBuilding,
  snapCargo,
  snapHeaps,
  snapMap,
  snapPlayers,
  unitRows,
} from '../../src/protocol/snapshot.ts';
import {encodeInit, encodeStructBody} from '../../src/protocol/state.ts';
import {StatsFeed} from '../../src/protocol/statsFeed.ts';
import {tileCount} from '../../src/shared/grid.ts';
import {debugOverlay} from '../../src/sim/debug/overlay.ts';
import {EVERYONE, type GameEvent} from '../../src/sim/events.ts';
import {
  footprintOf,
  forEachFootprintTile,
  type Facing,
} from '../../src/sim/footprint.ts';
import * as BuildingStatus from '../../src/sim/ids/buildingStatusEnum.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import type {BuildingTypeId, EntityId} from '../../src/sim/ids/types.ts';
import * as UnitOrder from '../../src/sim/ids/unitOrderEnum.ts';
import {inPlayArea, MIRRORED_GRIDS, tileBlocks} from '../../src/sim/map.ts';
import {awayByBuilding} from '../../src/sim/systems/harvestLeave.ts';
import {historyOf} from '../../src/sim/systems/history.ts';
import {buyView, NOT_BUYING} from '../../src/sim/systems/market.ts';
import {forgePlan, noForgePlan} from '../../src/sim/systems/smithing.ts';
import {weatherOf} from '../../src/sim/systems/weather.ts';
import {SeatVision} from '../../src/sim/visibility.ts';
import type {MapDelta, World} from '../../src/sim/world.ts';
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
  /** The map as this seat knows it: see the top of this file. */
  readonly known: MapSnapshot;
  /** What the seat has been told about units, which the next hot frame is
   * a delta from. Replaced by sendInit: a new socket knows nothing. */
  hot = new HotEncoder();
  /** Enemy buildings as this seat last saw them, by id. */
  readonly lastSeen = new Map<EntityId, BuildingSnap>();
  /** Tiles whose news in `known` the client has yet to be sent. */
  readonly owedTiles = new Set<number>();
  /** Events owed likewise. They are drained from the world once per pump,
   * so a seat that is between structural frames has to keep its own copy
   * or the raid warning is simply lost. */
  readonly owedEvents: GameEvent[] = [];
  lastStructTick = -1;
  /** Which buildings the seat is up to date on. Replaced by sendInit. */
  buildings = new BuildingFeed();
  /** Likewise its statistics samples. */
  stats = new StatsFeed();
  /** The other sections as last sent, stringified — how an unchanged one is
   * recognized and left out of the frame (and an entirely news-less frame
   * skipped). Reset by sendInit: the init frame re-baselines the client. */
  lastPlayersBody = '';
  lastMiscBody = '';
  lastWeatherBody = '';
  lastCargoBody = '';
  lastHeapsBody = '';
  /** Whether the seat, now that it sees everything (seesAll), has had the
   * ground the fog held back. */
  liftedFog = false;

  /** `known` is landscapeMemory() of a match that is starting, or what a
   * snapshot kept of one that is resuming. */
  constructor(known: MapSnapshot) {
    this.known = known;
    this.vision = new SeatVision(known.size);
  }
}

/**
 * What every seat knows before it has looked anywhere: the shape of the
 * land and what grows or lies on it, without which the map reads as a void,
 * and nothing anybody has built. Only a world that has not ticked may be
 * asked: later the landscape itself tells a rival's story.
 *
 * `blocked` is rebuilt rather than copied, because a tile blocked on open
 * ground is a building by elimination.
 */
export function landscapeMemory(world: World): MapSnapshot {
  const map = snapMap(world);
  for (let i = 0; i < tileCount(map.size); i++) {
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

function knownDelta(known: MapSnapshot, idx: number): MapDelta {
  const delta = {idx} as MapDelta;
  for (const grid of MIRRORED_GRIDS) delta[grid] = known[grid][idx]!;
  return delta;
}

/** The seat is looking at this tile: remember it, and owe the client any
 * news in it. Ground that is as the seat remembers owes nothing, so wandering
 * sight circles cost no frames in a quiet match. */
function observeTile(world: World, view: SeatView, idx: number): void {
  const {map} = world;
  const {known} = view;
  let news = false;
  for (const grid of MIRRORED_GRIDS) {
    if (known[grid][idx] !== map[grid][idx]) {
      known[grid][idx] = map[grid][idx]!;
      news = true;
    }
  }
  if (news) view.owedTiles.add(idx);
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

/** Refresh every seat's vision and note what each one newly observed,
 * whether or not anyone is on the line to be told: a seat's people go on
 * looking while its player is away. */
export function recomputeVision(room: Room): void {
  const world = room.world;
  if (!world) return;
  for (const seat of room.seats) {
    const view = seat.view;
    if (!view) continue;
    view.vision.recompute(world, seat.playerId);
    // Newly lit ground: a delta only fires when a tile *changes*, so land
    // built on while we were not looking would stay wrong forever.
    for (const idx of view.vision.revealed) observeTile(world, view, idx);
    observeBuildings(world, view, seat.playerId);
  }
}

/** Every seat's block, but only our own carries stores, head counts and
 * offers of submission: rival economies are what scouting is meant to cost.
 * Policies and prestige are public (hand-off sections 8 and 11), and so is
 * who is whose vassal. */
function redactPlayers(players: PlayerSnap[], seatId: number): PlayerSnap[] {
  return players.map(p =>
    p.id === seatId
      ? p
      : {
          ...p,
          stock: {},
          freeRice: 0,
          priceCut: {},
          buyPrices: {},
          population: 0,
          populationCap: 0,
          smithy: [],
          samurai: 0,
          stipendOwed: 0,
          distribution: {},
          offers: [],
        },
  );
}

/** A rival's building as a seat may see it: the walls, the goods stacked
 * outside and, for a paddy, what stands in the field. What is behind the
 * walls stays there. */
function redactBuilding(b: BuildingSnap): BuildingSnap {
  return {
    ...b,
    paused: false,
    priority: false,
    workX: -1,
    workY: -1,
    mixStone: 1,
    mixSulfur: 1,
    needs: {},
    refund: {},
    inputs: {},
    stock: {},
    sales: [],
    buying: NOT_BUYING,
    recipe: -1,
    progress01: 0,
    forge: noForgePlan(),
    productivity01: 0,
    status: BuildingStatus.ok,
    missing: 0,
    staffed: false,
    garrison: 0,
    troops: [],
    training: [],
    keepGarrisons: false,
    away: 0,
    spoilTick: -1,
  };
}

function eventsFor(events: GameEvent[], seatId: number): GameEvent[] {
  return events.filter(e => e.playerId === EVERYONE || e.playerId === seatId);
}

/** Every live building snapped once, shared by all seats in a pump. */
function snapLiveBuildings(world: World): Map<EntityId, BuildingSnap> {
  const inside = garrisons(world);
  const away = awayByBuilding(world);
  const out = new Map<EntityId, BuildingSnap>();
  for (const b of world.buildings.values()) {
    if (!b.dead) {
      out.set(
        b.id,
        snapBuilding(
          b,
          inside.get(b.id),
          away.get(b.id),
          buyView(world, b),
          forgePlan(world, b),
        ),
      );
    }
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

/** Show a seat that now sees everything (seesAll) the ground it was kept
 * from: without it the lifted fog shows rival villages that were never
 * scouted with grass through their floors and no trails between them. Once:
 * the deltas after it keep the seat current. */
function liftFog(world: World, view: SeatView): void {
  view.liftedFog = true;
  for (let i = 0; i < tileCount(world.map.size); i++) {
    observeTile(world, view, i);
  }
}

/** A building shows as soon as any tile under it does: its walls reach the
 * seat's map tile by tile, and the two must agree. */
function inSight(
  view: SeatView,
  b: {type: BuildingTypeId; x: number; y: number; facing: Facing},
): boolean {
  let seen = false;
  forEachFootprintTile(footprintOf(b), (x, y) => {
    seen ||= view.vision.canSee(x, y);
  });
  return seen;
}

/** Keep the seat's memory of rival buildings: those in sight as they are,
 * and the ones that turn out to be gone forgotten. */
function observeBuildings(
  world: World,
  view: SeatView,
  seatId: number,
  snaps?: Map<EntityId, BuildingSnap>,
): void {
  let inside: ReturnType<typeof garrisons> | undefined;
  for (const b of world.buildings.values()) {
    if (b.dead || b.owner === seatId || !inSight(view, b)) continue;
    const snap =
      snaps?.get(b.id) ??
      snapBuilding(b, (inside ??= garrisons(world)).get(b.id));
    view.lastSeen.set(b.id, redactBuilding(snap));
  }
  for (const [id, snap] of view.lastSeen) {
    const live = world.buildings.get(id);
    // We are looking right at it and the world says it is gone. Destroyed
    // out of sight, the memory holds until we look again.
    if ((!live || live.dead) && inSight(view, snap)) view.lastSeen.delete(id);
  }
}

/** Buildings this seat may see: its own live, rivals' as it last saw them. */
function buildingsFor(
  world: World,
  seatId: number,
  view: SeatView,
  snaps: Map<EntityId, BuildingSnap>,
): BuildingSnap[] {
  if (seesAll(world, seatId)) return [...snaps.values()];
  observeBuildings(world, view, seatId, snaps);
  const own: BuildingSnap[] = [];
  for (const snap of snaps.values()) {
    if (snap.owner === seatId) own.push(snap);
  }
  return [...own, ...view.lastSeen.values()];
}

export function sendInit(room: Room, seat: Seat): void {
  const world = room.world;
  const view = seat.view;
  if (!world || !view) return;
  if (seesAll(world, seat.playerId)) liftFog(world, view);
  // The frame carries the whole of what the seat knows.
  view.hot = new HotEncoder();
  view.owedTiles.clear();
  // The rosters ride the init frame itself, so the next struct frame must
  // compare against nothing and resend whatever has news.
  view.buildings = new BuildingFeed();
  view.stats = new StatsFeed();
  view.lastPlayersBody = '';
  view.lastMiscBody = '';
  view.lastWeatherBody = '';
  view.lastCargoBody = '';
  view.lastHeapsBody = '';
  send(
    seat,
    encodeInit(world.tick, seat.playerId, view.known, view.vision.explored, {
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
    }),
  );
  if (world.outcome.state === MatchState.over) sendHistory(world, seat, view);
}

/** The whole of the statistics, which the init frame does not carry. A
 * running room's next struct frame brings them; a decided one is not pumped
 * again, so a seat that comes back to it (a rejoin, an unhide, a restart of
 * the server) is sent them here, for its end screen. */
function sendHistory(world: World, seat: Seat, view: SeatView): void {
  const stats = view.stats.next(historyOf(world), seat.playerId, true);
  if (!stats) return;
  send(
    seat,
    encodeStructBody(
      world.tick,
      JSON.stringify({
        mapDeltas: [],
        admin: world.admin,
        events: [],
        outcome: world.outcome,
        invariantViolations: [],
        stats,
      }),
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
      if (own) {
        mine.push(u);
        continue;
      }
      const at = facedPoint(u);
      const hideBearing = at !== undefined && !view.vision.canSee(at.x, at.y);
      if (!hideBearing && u.order === UnitOrder.none && u.ammo === 0) {
        mine.push(u);
        continue;
      }
      // Its standing order and powder are its owner's business: the card
      // that shows them is only ever drawn for one's own.
      mine.push({
        ...u,
        order: UnitOrder.none,
        ammo: 0,
        ...(hideBearing ? {facing: 0, targetDist: 0} : {}),
      });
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
  let boats: Cargo[] | undefined;
  let lying: HeapSnap[] | undefined;
  /** The same for every seat, wherever the storm is. */
  let weatherBody: string | undefined;
  for (const seat of room.seats) {
    const view = seat.view;
    if (!view) continue;
    // Changes on ground we can see; ground we just walked into came in
    // with the vision. Spectators (eliminated seats, and every seat of a
    // decided match) see all of it.
    const spectator = seesAll(world, seat.playerId);
    if (spectator && !view.liftedFog) liftFog(world, view);
    for (const d of deltas) {
      if (spectator || view.vision.visible[d.idx]) {
        observeTile(world, view, d.idx);
      }
    }
    if (!seat.connected || !seat.ws || seat.hidden) {
      // Nothing to hold: a reconnect — and an unhide, which works the same
      // way — is answered with a fresh init frame carrying everything the
      // seat knows, so a growing backlog would be waste.
      view.owedTiles.clear();
      view.owedEvents.length = 0;
      continue;
    }
    view.owedEvents.push(...eventsFor(events, seat.playerId));

    const due = world.tick - view.lastStructTick >= MIN_STRUCT_GAP;
    if (!due && view.owedTiles.size === 0 && view.owedEvents.length === 0)
      continue;
    players ??= snapPlayers(world);
    snaps ??= snapLiveBuildings(world);
    view.lastStructTick = world.tick;
    const mapDeltas: MapDelta[] = [];
    // From the seat's memory: ground that went dark while owed is sent as
    // it was seen, not as it is.
    for (const idx of view.owedTiles) {
      mapDeltas.push(knownDelta(view.known, idx));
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
    const stats = view.stats.next(historyOf(world), seat.playerId, spectator);
    const playersChanged = playersBody !== view.lastPlayersBody;
    const miscChanged = miscBody !== view.lastMiscBody;
    weatherBody ??= JSON.stringify(weatherOf(world));
    const weatherChanged = weatherBody !== view.lastWeatherBody;
    // A boat's or a pack horse's load shows to whoever can see it, as a
    // carrier's does.
    boats ??= snapCargo(world);
    const cargoBody = JSON.stringify(
      boats.filter(({id}) => {
        const boat = world.units.get(id);
        return (
          boat !== undefined &&
          (spectator ||
            boat.owner === seat.playerId ||
            view.vision.canSee(boat.x, boat.y))
        );
      }),
    );
    const cargoChanged = cargoBody !== view.lastCargoBody;
    // Goods lying out in the open show to whoever can see the tile.
    lying ??= snapHeaps(world);
    const heapsBody = JSON.stringify(
      lying.filter(
        h =>
          spectator ||
          h.owner === seat.playerId ||
          view.vision.canSee(h.x + 0.5, h.y + 0.5),
      ),
    );
    const heapsChanged = heapsBody !== view.lastHeapsBody;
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
      !weatherChanged &&
      !cargoChanged &&
      !heapsChanged &&
      !stats &&
      debug === undefined
    ) {
      continue; // a quiet interval — the seat already knows all of this
    }
    view.lastPlayersBody = playersBody;
    view.lastMiscBody = miscBody;
    view.lastWeatherBody = weatherBody;
    view.lastCargoBody = cargoBody;
    view.lastHeapsBody = heapsBody;
    let body =
      `{"mapDeltas":${JSON.stringify(mapDeltas)}` +
      `,"admin":${JSON.stringify(world.admin)}` +
      `,"events":${JSON.stringify(owedEvents)}` +
      `,"outcome":${JSON.stringify(world.outcome)}` +
      `,"invariantViolations":[]`;
    if (buildings) body += `,"buildings":${JSON.stringify(buildings)}`;
    if (playersChanged) body += `,"players":${playersBody}`;
    if (weatherChanged) body += `,"weather":${weatherBody}`;
    if (cargoChanged) body += `,"cargo":${cargoBody}`;
    if (heapsChanged) body += `,"heaps":${heapsBody}`;
    if (stats) body += `,"stats":${JSON.stringify(stats)}`;
    if (debug) body += `,"debug":${JSON.stringify(debug)}`;
    body += '}';
    send(seat, encodeStructBody(world.tick, body));
  }
}
