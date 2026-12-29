/**
 * Everyone on the map: where each is drawn, which way they face and what they
 * stand on, with their selection rings, health bars and footprints. The bodies
 * are the art's (art/peopleLayer.ts). Positions are interpolated between the
 * two newest publishes.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {Cargo} from '../protocol/messages.ts';
import {
  AUX_FIELDS,
  AUX_STRIDE,
  FLAG_ABILITY,
  FLAG_ALOFT,
  FLAG_COOLING,
  pileOf,
  PUBLISH_INTERVAL_MS,
  type SabReader,
} from '../protocol/sabLayout.ts';
import {inBounds} from '../shared/grid.ts';
import {lerp} from '../shared/math.ts';
import {SEAT_COLOURS} from '../shared/seatColours.ts';
import {TOWER_ARROW_TICKS} from '../sim/defs/combat.ts';
import {NO_GOOD, type GoodAmounts} from '../sim/defs/goods.ts';
import {LED_SPEED} from '../sim/defs/logistics.ts';
import {unitDef, WALK_SPEED} from '../sim/defs/units.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {
  EntityId,
  GoodId,
  Owner,
  PileId,
  ProfessionId,
  UnitTypeId as Kind,
} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import * as Order from '../sim/ids/unitOrderEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {CLIMB_RISE} from './art/climbClips.ts';
import type {Effects} from './art/effects.ts';
import {bowmanKind, type PeopleLayer} from './art/peopleLayer.ts';
import {floorOn, type Bridge} from './bridge.ts';
import {CarryOut, type HaulPile} from './carryOut.ts';
import {climbAt} from './climbs.ts';
import {fieldAt, fieldSpot, type Field, type FieldSpot} from './fieldSpot.ts';
import {fishingSpot, type FishingSpot} from './fishingSpot.ts';
import type {Fog} from './fog.ts';
import {Footprints, type KickFn} from './footprints.ts';
import {gatherSpot} from './gatherSpot.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {Handover} from './handover.ts';
import {
  BAR_BACK,
  barGeometry,
  barMatrix,
  HEALTH_COLOURS,
  healthBand,
} from './healthBar.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {Instances} from './instances.ts';
import {
  castingSpot,
  deckFor,
  nextStep,
  onDeck,
  type Deck,
} from './jettyWalk.ts';
import {deckKey, lookoutsAt, type Lookouts} from './lookouts.ts';
import {SELECTION, WALL} from './palette.ts';
import type {TileLines} from './pathRibbon.ts';
import {trailSpot} from './pathRibbon.ts';
import {
  atShoulder,
  clearOf,
  follow,
  HORSE_LONG,
  stepAside,
  turnToward,
  type Follow,
  type Passer,
  type Turning,
} from './peopleMotion.ts';
import {pierAt, type Pier} from './pier.ts';
import {HAILING, hailingSpot, pierDeck, pierOf} from './pierWalk.ts';
import type {Piles} from './pileSlot.ts';
import {postAt, postSpot, type PostSpot, type Posts} from './postSpot.ts';
import {
  LOOK_CLOCK,
  makeRingTexture,
  RING_SIZE,
  RING_SWELL,
} from './selectionLook.ts';
import {SteadyClock} from './steadyClock.ts';

const kindAt = AUX_FIELDS.indexOf('kind');
const orderAt = AUX_FIELDS.indexOf('order');
const ownerAt = AUX_FIELDS.indexOf('owner');
const actionAt = AUX_FIELDS.indexOf('action');
const goodAt = AUX_FIELDS.indexOf('carryGood');
const countAt = AUX_FIELDS.indexOf('carryCount');
const secondAt = AUX_FIELDS.indexOf('secondGood');
const secondCountAt = AUX_FIELDS.indexOf('secondCount');
const facingAt = AUX_FIELDS.indexOf('facing');
const targetAt = AUX_FIELDS.indexOf('targetDist');
const healthAt = AUX_FIELDS.indexOf('hpPct');
const professionAt = AUX_FIELDS.indexOf('profession');
const flagsAt = AUX_FIELDS.indexOf('flags');

/** The bar over a wounded unit, in tiles. */
const BAR_WIDE = 0.55;
const BAR_HIGH = 0.075;

/** Tiles a second over which someone on the move is drawn walking, and
 * under which it stops: apart, so that one slowing to a stop does not flick
 * between the two. */
const START_MOVING = 0.12;
const STOP_MOVING = 0.06;
/** Seconds over which the way somebody is drawn going is averaged, which
 * takes out the frame-to-frame wobble that would shake its heading. */
const STEADY = 0.06;
/** Tiles in a frame past which a drawn move is a jump, not a step. */
const JUMP = 1;
/** Tiles a second a fisher steps from where the sim stopped it to the water's
 * edge. While the sim walks it, what is left of that step is made up at this
 * share of the walk's own pace, so that it does not lurch off, and still
 * keeps up on a faster game. The same share is the most of its pace that
 * anybody walking makes up: on to a trail, aside for those it meets, and to
 * a pile and back (where it is drawn standing while the sim walks its last
 * steps and its first, handover.ts: slower it may go, and no faster). */
const SHORE_PACE = 1.1;
const SHORE_CATCH_UP = 0.4;
/** Tiles a second it steps to a pile from where the sim has it standing: one
 * handed a load at the door it stood at, which the sim gives a second to
 * step round in (STEP_TO_PILE). */
const PILE_PACE = 1.5;
/** Tiles a second a burner walks his few steps between the kiln's mouth,
 * its piles and its wood (carryOut.ts): a man's walk with a load in his
 * arm, 1.5 m a second, not a step round to a pile at the sim's pace. */
const HAUL_PACE = 1.5 / METRES_PER_TILE;
/** How hard the feet of those who raise dust come down, 0..1, at a walk and
 * at `HARD_PACE` tiles a second and over: soldiers on foot, and horses. The
 * rest tread lightly. */
const FOOT_FORCE = [0.1, 0.4] as const;
const HOOF_FORCE = [0.2, 1] as const;
const HARD_PACE = 2.5;
interface Motion extends Turning, Passer {
  /** Where the sim's place is drawn, with its corners rounded. */
  path: Follow;
  /** Where it was drawn last frame, all told, and the way it went since,
   * averaged, in tiles a second. */
  drawnX: number;
  drawnZ: number;
  goX: number;
  goZ: number;
  moving: boolean;
  speed: number;
  seen: number;
  /** Walking as one who keeps to a trail and makes room for others: not a
   * soldier, whom the sim keeps apart, nor a boat. */
  afoot: boolean;
  /** How far off the sim's way somebody walking keeps: on to the trail, and
   * aside for those it meets. */
  wayX: number;
  wayZ: number;
  /** How far from the sim's place it is drawn, all told: so far off its
   * way, a fisher towards the water, a carrier on to its stand at a pile. */
  offX: number;
  offZ: number;
  /** The jetty a fisher is on, or making for. */
  deck: Deck | null;
}

export interface DrawnUnit {
  id: EntityId;
  x: number;
  /** Height of its middle over zero, and its map y. */
  y: number;
  z: number;
}

export class People {
  readonly group = new THREE.Group();
  /** Where each living unit in view was drawn last frame, for picking. */
  readonly drawn: DrawnUnit[] = [];
  /** How many people the last frame drew, for the test scene's readout. */
  count = 0;
  /** The jetties fishers walk out on. */
  #decks: () => readonly Deck[];
  /** The piers boats moor at. */
  #piers: () => readonly Pier[];
  #map: MapView;
  #fog: Fog;
  #viewer: Owner;
  #rings: Instances;
  #bars: Instances;
  /** Which way the camera looks (Camera.heading), for the bars to face it. */
  heading = 0;
  /** The prints of those who walk. */
  readonly prints: Footprints;
  #art: PeopleLayer;
  #motion = new Map<EntityId, Motion>();
  /** The sim tick, as drawn, each of the dead was first seen dead. */
  #died = new Map<EntityId, number>();
  /** Where between the two newest publishes everybody is drawn. */
  #steady = new SteadyClock();
  /** Those drawn walking last frame, by the tile they were on. */
  #afoot = new Map<number, Motion[]>();
  /** The lines down the middle of the trails, as far as worked out. */
  #lines: TileLines = new Map();
  #cargo = new Map<EntityId, GoodAmounts>();
  /** A horse's leader and a leader's horse, each by the other: one who has
   * its rope, or is on his way to take it. */
  #partner = new Map<EntityId, EntityId>();
  /** By leader: the horse on his rope. */
  #leads = new Map<EntityId, EntityId>();
  /** The living pack horses, as drawn this frame. */
  #horses: Motion[] = [];
  #selected = new Set<EntityId>();
  #lastNow = 0;
  #tick = 0;
  #tints: THREE.Color[] = [];
  /** The paddies, so that a farmer at work is drawn out in the field. */
  #fields: readonly Field[] = [];
  /** The buildings' work places, so that a worker at its post is drawn in. */
  #posts: Posts = new Map();
  #bridges: () => readonly Bridge[] = () => [];
  /** The watchtowers' decks, so that those at the bows are drawn up there. */
  #lookouts: Lookouts = new Map();
  /** Those at each tower's bows this frame, by its middle, in order. */
  #aloft = new Map<number, EntityId[]>();
  /** Those on their way up a tower's ladder to their place on its deck, by
   * how long they have been climbing, in seconds (climbs.ts). */
  #climbs = new Map<EntityId, number>();
  #ringAt = new THREE.Vector3();
  #ringTurn = new THREE.Quaternion();
  #ringScale = new THREE.Vector3();
  /** Who is taking a load up or setting one down, once the piles are
   * known (`usePiles`). */
  #handover: Handover | null = null;
  /** The burners bringing a burn's goods out to the pile. */
  #carryOut: CarryOut | null = null;
  /** What blows and hooves throw up. */
  #effects: Effects | null = null;
  /** How hard the feet now coming down do (`FOOT_FORCE`). */
  #force = 0;
  #kick: KickFn = (x, y, z, yaw, earth) =>
    this.#effects?.kick(x, y, z, yaw, this.#force, earth);

  /** Draw for another seat (a replay). */
  watch(viewer: Owner): void {
    this.#viewer = viewer;
  }

  constructor(
    map: MapView,
    fog: Fog,
    viewer: Owner,
    art: PeopleLayer,
    decks: () => readonly Deck[] = () => [],
    piers: () => readonly Pier[] = () => [],
  ) {
    this.#decks = decks;
    this.#piers = piers;
    this.#map = map;
    this.#fog = fog;
    this.#viewer = viewer;
    this.#art = art;
    this.prints = new Footprints(map, fog);
    this.#rings = new Instances(
      new THREE.PlaneGeometry(RING_SIZE, RING_SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: SELECTION,
        map: makeRingTexture(),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      {shadows: false},
    );
    // Faced to the camera, and drawn over whatever stands in front.
    this.#bars = new Instances(
      barGeometry(),
      new THREE.MeshBasicMaterial({
        depthTest: false,
        depthWrite: false,
        // Transparent at full opacity, for the queue: three draws the whole
        // opaque list before any transparent object, and the ground decals
        // (boot prints) are transparent, so an opaque bar would be drawn
        // under the prints that cross it.
        transparent: true,
        toneMapped: false,
      }),
      {shadows: false, colours: true},
    );
    for (const mesh of this.#bars.object.children) mesh.renderOrder = 1;
    this.group.add(
      this.prints.mesh,
      art.group,
      this.#rings.object,
      this.#bars.object,
    );
  }

  /** The marks over and under them, which the water does not mirror. */
  get marks(): readonly THREE.Object3D[] {
    return [this.#rings.object, this.#bars.object];
  }

  /** Cycles of work done by somebody drawn at work that is heard, a whole
   * number as each is (PeopleLayer.workBeat); else undefined. */
  workBeat(id: EntityId): number | undefined {
    return this.#art.workBeat(id);
  }

  /** Which way somebody is drawn facing, in radians about y; undefined for
   * one not drawn yet. */
  headingOf(id: EntityId): number | undefined {
    return this.#motion.get(id)?.heading;
  }

  /** A bar over somebody wounded: what is left of its health. */
  #bar(
    x: number,
    y: number,
    z: number,
    left: number,
    matrix: THREE.Matrix4,
  ): void {
    const from = -BAR_WIDE / 2;
    const {heading} = this;
    const [wide, high] = [BAR_WIDE + 0.04, BAR_HIGH + 0.04];
    barMatrix(matrix, x, y, z, from - 0.02, wide, high, heading);
    this.#bars.add(matrix, BAR_BACK);
    barMatrix(matrix, x, y, z, from, BAR_WIDE * left, BAR_HIGH, heading);
    this.#bars.add(matrix, HEALTH_COLOURS[healthBand(left)]);
  }

  /** Tiles changed (all of them when null): the trails' lines round them
   * are worked out again when next walked. */
  refresh(tiles: readonly number[] | null): void {
    if (!tiles) return this.#lines.clear();
    const {size} = this.#map;
    for (const tile of tiles) {
      // A tile's line looks two tiles round (pathRibbon.ts).
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++)
          this.#lines.delete(tile + dy * size + dx);
      }
    }
  }

  /** Those walking near enough to (x, z) to be met. */
  *#near(x: number, z: number): Iterable<Motion> {
    const {size} = this.#map;
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    // Two tiles round: they meet a tile and a half off.
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        yield* this.#afoot.get((tz + dz) * size + tx + dx) ?? [];
      }
    }
  }

  /** Where what blows and hooves throw up is drawn. */
  useEffects(effects: Effects): void {
    this.#effects = effects;
    this.#art.effects = effects;
  }

  /** The paddies as they stand now (fieldSpot.ts). */
  useFields(fields: readonly Field[]): void {
    this.#fields = fields;
  }

  /** The bridges over the fords, whose decks are walked on (bridge.ts). */
  useBridges(bridges: () => readonly Bridge[]): void {
    this.#bridges = bridges;
  }

  /** Where each building's worker stands at work (postSpot.ts). */
  usePosts(posts: Posts): void {
    this.#posts = posts;
  }

  /** Where those at a watchtower's bows stand (lookouts.ts). */
  useLookouts(lookouts: Lookouts): void {
    this.#lookouts = lookouts;
  }

  /** The buildings' piles, and how high each good is in tiles, so that a
   * load is taken from where it lies and set down where it will; and how
   * many times longer than the sim's that takes (`MatchViewInit.unhurried`). */
  usePiles(
    piles: Piles,
    height: (good: GoodId) => number,
    unhurried = 1,
  ): void {
    const ground = (x: number, z: number) => heightAt(this.#map, x, z);
    this.#handover = new Handover(piles, height, ground, unhurried);
    this.#carryOut =
      'setDown' in piles
        ? new CarryOut(piles as Piles & HaulPile, height, ground)
        : null;
  }

  /** What each loaded boat has aboard and each pack horse on its back, and
   * who leads which horse or is coming to. */
  carrying(loads: readonly Cargo[]): void {
    this.#cargo = new Map(loads.map(b => [b.id, b.goods]));
    this.#partner.clear();
    this.#leads.clear();
    for (const {id, leader, coming} of loads) {
      const man = leader ?? coming;
      if (man === undefined) continue;
      this.#partner.set(id, man);
      this.#partner.set(man, id);
      if (leader !== undefined) this.#leads.set(leader, id);
    }
  }

  /** Whether what a soldier at (x, z) strikes at, `far` tiles off the way
   * `look`, is a building: the sim has it strike at the middle of one, from
   * outside. */
  #atWall(x: number, z: number, look: number, far: number): boolean {
    const {size, buildingAt} = this.#map;
    const on = (px: number, pz: number): number => {
      const tx = Math.floor(px);
      const tz = Math.floor(pz);
      return inBounds(tx, tz, size) ? buildingAt[tz * size + tx]! : -1;
    };
    const struck = on(x + Math.sin(look) * far, z + Math.cos(look) * far);
    return struck >= 0 && struck !== on(x, z);
  }

  select(ids: readonly EntityId[]): void {
    this.#selected = new Set(ids);
  }

  #tint(owner: Owner): THREE.Color {
    return (this.#tints[owner] ??= new THREE.Color(
      SEAT_COLOURS[owner] ?? WALL,
    ));
  }

  frame(
    units: SabReader,
    now: number,
    frustum: THREE.Frustum,
    goods: GoodsLayer,
    pace = 1,
    clock = now,
  ): void {
    units.poll(now);
    const {prev, latest} = units;
    const t = this.#steady.at(now, latest.publishSeq, units.latestObservedAt);
    // Everything below is animated in game time: nothing moves while paused,
    // and at twice the speed everything does twice as fast. (`now` is wall
    // time and only places a unit between two snapshots.)
    const dt = Math.min(0.1, Math.max(0, (now - this.#lastNow) / 1000)) * pace;
    this.#lastNow = now;
    const inGame = pace > 0 ? 1 / pace : 0;
    this.#tick++;
    this.drawn.length = 0;

    const matrix = new THREE.Matrix4();
    const sphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
    this.#rings.begin();
    this.#bars.begin();
    this.#art.begin();
    this.prints.begin(clock);
    this.#handover?.begin();
    this.#carryOut?.begin();
    let people = 0;
    this.#afoot.clear();
    for (const m of this.#motion.values()) {
      if (!m.afoot || m.seen !== this.#tick - 1) continue;
      const tile = Math.floor(m.drawnZ) * this.#map.size + Math.floor(m.drawnX);
      const there = this.#afoot.get(tile);
      if (there) there.push(m);
      else this.#afoot.set(tile, [m]);
    }

    // Up on a tower, each has a place of its own on the deck, in turn.
    this.#aloft.clear();
    for (let i = 0; i < latest.count; i++) {
      if ((latest.aux[i * AUX_STRIDE + flagsAt]! & FLAG_ALOFT) === 0) continue;
      const deck = deckKey(latest.xs[i]!, latest.ys[i]!);
      const there = this.#aloft.get(deck);
      if (there) there.push(latest.ids[i]!);
      else this.#aloft.set(deck, [latest.ids[i]!]);
    }
    for (const ids of this.#aloft.values()) ids.sort((a, b) => a - b);
    for (const id of this.#climbs.keys()) {
      if (!latest.index.has(id)) this.#climbs.delete(id);
    }
    for (const id of this.#died.keys()) {
      if (!latest.index.has(id)) this.#died.delete(id);
    }
    // The sim's tick as drawn, for the bows' beat and the dead's time. With
    // only one publish seen (a match just started or loaded), there is
    // nothing before it to be between.
    const simTick =
      prev.publishSeq < 0
        ? latest.tick
        : prev.tick + (latest.tick - prev.tick) * t;

    // The pack horses first, and then everybody else: whoever leads a horse
    // or stands by one goes by where it is drawn, in this frame as in any.
    this.#horses.length = 0;
    for (let n = 0; n < latest.count * 2; n++) {
      const i = n % latest.count;
      const row = i * AUX_STRIDE;
      const kind = latest.aux[row + kindAt]! as Kind;
      const packHorse = kind === UnitTypeId.packHorse;
      if (packHorse === n >= latest.count) continue;
      const id = latest.ids[i]!;
      const owner = latest.aux[row + ownerAt]!;
      const action = latest.aux[row + actionAt]!;
      // When it died is kept whether or not it is in sight: a body found in
      // the fog has been sinking all along.
      let died = this.#died.get(id);
      if (action === UnitAction.dead && died === undefined) {
        this.#died.set(id, (died = simTick));
      }
      let x = latest.xs[i]!;
      let z = latest.ys[i]!;
      const before = prev.index.get(id);
      let dx = 0;
      let dz = 0;
      // Down from a tower's deck, it was published at the tower's middle:
      // not a place it went from.
      if (
        before !== undefined &&
        (prev.aux[before * AUX_STRIDE + flagsAt]! & FLAG_ALOFT) === 0
      ) {
        dx = x - prev.xs[before]!;
        dz = z - prev.ys[before]!;
        x = prev.xs[before]! + dx * t;
        z = prev.ys[before]! + dz * t;
      }
      if (owner !== this.#viewer && !this.#fog.canSee(x, z)) continue;
      if ((latest.aux[row + flagsAt]! & FLAG_ALOFT) !== 0) {
        this.#upTheTower(
          latest,
          i,
          simTick,
          dt,
          frustum,
          sphere,
          matrix,
          goods,
        );
        continue;
      }
      // Back on the ground, done with any climb.
      this.#climbs.delete(id);
      // A jump is a unit that came out of a building, not a step.
      const per = PUBLISH_INTERVAL_MS / 1000;
      const raw = Math.hypot(dx, dz) / per;
      // Walking, by the sim: a soldier nudged aside by its neighbours is not.
      const walking = raw > 0.05 && raw < 20 && action === UnitAction.walk;
      // Tiles per second of game time.
      const simSpeed = walking ? raw * inGame : 0;
      let m = this.#motion.get(id);
      const dead = action === UnitAction.dead;
      const simX = x;
      const simZ = z;
      // Drawn along the sim's path with its corners rounded, and how far
      // along it this frame. The dead fall where they were drawn.
      let wentX = 0;
      let wentZ = 0;
      if (m) {
        const fromX = m.path.x;
        const fromZ = m.path.z;
        if (!dead) follow(m.path, x, z, dt);
        x = m.path.x;
        z = m.path.z;
        wentX = x - fromX;
        wentZ = z - fromZ;
      }
      const trail = Math.hypot(wentX, wentZ);
      const profession = latest.aux[row + professionAt]! as ProfessionId;
      const look =
        latest.aux[row + targetAt]! > 0
          ? (latest.aux[row + facingAt]! / 256) * Math.PI * 2
          : null;
      const good = latest.aux[row + goodAt]! as GoodId | typeof NO_GOOD;
      const count = latest.aux[row + countAt]!;
      const flags = latest.aux[row + flagsAt]!;
      const pile = pileOf(flags) as PileId;
      // Whoever has a load to take up or set down, or is about to.
      const was = before === undefined ? -1 : before * AUX_STRIDE;
      let hands =
        this.#handover?.see(
          id,
          owner,
          profession,
          action,
          pile,
          good,
          count,
          latest.xs[i]!,
          latest.ys[i]!,
          simX,
          simZ,
          m?.drawnX ?? simX,
          m?.drawnZ ?? simZ,
          look,
          latest.aux[row + targetAt]! / 8,
          // The first rows that had it so.
          was >= 0 &&
            prev.aux[was + actionAt] === action &&
            prev.aux[was + countAt] === count
            ? prev.tick
            : latest.tick,
          dt,
          count + latest.aux[row + secondCountAt]!,
        ) ?? null;
      // What it won lies where it worked: it takes it up there.
      const taking = action === UnitAction.pickUp && pile === Pile.ground;
      const atWork = action === UnitAction.work || taking;
      // A fisher at work is walked on to the water's edge, or out along its
      // jetty, and back.
      let spot: FishingSpot | null = null;
      let boards: Deck | null = null;
      if (profession === Job.fisher && atWork) {
        boards = deckFor(this.#decks(), owner, {x, y: z});
        spot = boards
          ? castingSpot(boards.jetty)
          : fishingSpot(this.#map, x, z, look ?? 0);
      }
      // A boat at its berth lies beside the pier.
      if (kind === UnitTypeId.boat && !walking) {
        spot = pierAt(this.#piers(), x, z)?.moor ?? null;
      }
      // One who fells, quarries, digs or plants is walked up to the trunk,
      // the rock, the sand or the hole.
      if (!spot && look !== null && atWork) {
        const far = latest.aux[row + targetAt]! / 8;
        spot = gatherSpot(this.#map, profession, x, z, look, far);
      }
      // A farmer at work is walked out into the paddy, and works along it.
      let field: FieldSpot | null = null;
      if (
        profession === Job.farmer &&
        action === UnitAction.work &&
        this.#fields.length > 0
      ) {
        const paddy = fieldAt(this.#fields, x, z);
        if (paddy) field = fieldSpot(paddy, id, clock / 1000);
      }
      // Anyone else at the door of the building they work in is walked in to
      // the place its design marks: the kiln's mouth, the anvil, the steps.
      let post: PostSpot | null = null;
      // A burner bringing a burn's goods out to the pile (carryOut.ts).
      let hauling = false;
      if (
        !spot &&
        !field &&
        !hands &&
        !walking &&
        this.#posts.size > 0 &&
        (action === UnitAction.work || action === UnitAction.idle)
      ) {
        const at = postAt(this.#posts, x, z, profession);
        if (at) {
          post = postSpot(
            at,
            clock / 1000,
            action === UnitAction.work,
            latest.tick,
          );
          const haul =
            at.burn && m && this.#carryOut
              ? this.#carryOut.step(
                  id,
                  at.burn,
                  post,
                  latest.tick,
                  x,
                  z,
                  m.drawnX,
                  m.drawnZ,
                  dt,
                )
              : null;
          if (haul) {
            hands = haul;
            hauling = true;
          }
          // A harbour master hails a boat from out on the pier.
          const pier =
            profession === Job.harbourMaster && post.work === HAILING
              ? pierOf(this.#piers(), at)
              : null;
          if (pier) {
            boards = pierDeck(pier, at, owner);
            spot = hailingSpot(pier);
            post = null;
          }
        }
      }
      // Somebody walking keeps to the middle of a trail as it is painted,
      // and steps aside for those it meets.
      const afoot =
        walking &&
        !spot &&
        !field &&
        !post &&
        kind !== UnitTypeId.boat &&
        !unitDef(kind).soldier;
      let way: {x: number; y: number} | null = null;
      if (afoot) {
        way = trailSpot(this.#map, x, z, wentX, wentZ, this.#lines);
        // A horse and its leader walk as one: neither makes way for the
        // other.
        const aside = m
          ? stepAside(m, this.#near(m.drawnX, m.drawnZ), this.#partner.get(id))
          : 0;
        // Square to the way it goes, which stepping aside does not turn: so
        // it neither falls behind as it makes room nor hurries after.
        if (aside !== 0 && trail > 0) {
          way = {
            x: (way?.x ?? x) + (wentZ / trail) * aside,
            y: (way?.y ?? z) - (wentX / trail) * aside,
          };
        }
      }
      // The jetty it is on, or making for.
      let deck = boards ?? m?.deck ?? null;
      // On the trail and aside for others, or as the sim has it: come to at
      // a share of its own pace, whatever else it is drawn doing.
      let wayX = (way?.x ?? x) - x;
      let wayZ = (way?.y ?? z) - z;
      // A pack horse with someone at its head.
      const led = packHorse && this.#leads.has(this.#partner.get(id)!);
      // Whoever leads a horse, or is on his way to take its rope.
      const leads = this.#leads.has(id);
      const fetching = !leads && !packHorse && this.#partner.has(id);
      // Tiles it may step off its way this frame. One who leads a horse is
      // never drawn going faster than a horse is led on open ground with the
      // step of one standing on top: when the sim stops him he is still
      // drawn coming to his place, and that step waits on it.
      let aside = (walking ? simSpeed * SHORE_CATCH_UP : SHORE_PACE) * dt;
      if (leads) {
        const most = (WALK_SPEED * LED_SPEED + SHORE_PACE) * dt - trail;
        aside = Math.min(aside, Math.max(0, most));
      }
      if (m) {
        const gapX = wayX - m.wayX;
        const gapZ = wayZ - m.wayZ;
        const gap = Math.hypot(gapX, gapZ);
        const share = gap > aside ? aside / gap : 1;
        wayX = m.wayX + gapX * share;
        wayZ = m.wayZ + gapZ * share;
      }
      const on = {x: x + wayX, y: z + wayZ};
      // Whoever leads a horse walks at its shoulder with it on his left,
      // and the horse keeps the trail; one on his way to take its rope
      // comes up beside it, and nobody stands in one, nor walks through one:
      // not even its last leader, whom the sim walks off through it. All by
      // the horse as it is drawn, and by nothing of his own but his place:
      // his heading follows his feet.
      const horse =
        leads || fetching
          ? this.#motion.get(this.#partner.get(id)!)
          : packHorse || kind === UnitTypeId.boat
            ? undefined
            : this.#horses.find(
                h => Math.hypot(h.drawnX - on.x, h.drawnZ - on.y) < HORSE_LONG,
              );
      if (horse) {
        // Where he is drawn now, and the horse, from where he would be.
        const from = m ? {x: m.offX - m.wayX, z: m.offZ - m.wayZ} : null;
        const at = {x: horse.drawnX - on.x, z: horse.drawnZ - on.y};
        if (leads) {
          // By the way it is going: turning round, it does not yet face it.
          const going =
            horse.moving && Math.hypot(horse.goX, horse.goZ) > STOP_MOVING
              ? Math.atan2(horse.goX, horse.goZ)
              : horse.heading;
          const step = atShoulder(
            from,
            {...at, heading: going},
            aside,
            horse.heading,
          );
          for (const it of from ? [at, from] : [at]) {
            it.x -= step.x;
            it.z -= step.z;
          }
          on.x += step.x;
          on.y += step.z;
        }
        const out = clearOf(from, {...at, heading: horse.heading});
        on.x += out.x;
        on.y += out.z;
      }
      let goal: {x: number; y: number} =
        spot ??
        field ??
        (hauling ? null : post) ??
        (hands
          ? {
              // At a pile, off the sim's way: its rounded corners too, and
              // the trail's middle.
              x: on.x + (simX - on.x) * hands.near + hands.offX,
              y: on.y + (simZ - on.y) * hands.near + hands.offZ,
            }
          : on);
      if (deck && m) {
        const from = {x: x + m.offX, y: z + m.offZ};
        goal = nextStep(deck.jetty, from, goal);
      }
      // One first seen at work is on its planks already.
      let offX = goal.x - x;
      let offZ = goal.y - z;
      // One first seen is where it belongs already. The dead fall where they
      // were drawn.
      let stepping = false;
      if (m && dead) {
        offX = m.offX;
        offZ = m.offZ;
      } else if (m) {
        // What is held to a pace: the step off the sim's way, and for
        // whoever comes to a pile or goes from one, or comes up to a horse,
        // the whole step it is drawn taking, the sim's own with it. That
        // one may stand still while the sim walks it, and is never drawn
        // hurrying after.
        const whole = hands !== null || fetching;
        const ownX = whole ? wentX : 0;
        const ownZ = whole ? wentZ : 0;
        const stepX = offX - m.offX + ownX;
        const stepZ = offZ - m.offZ + ownZ;
        const step = Math.hypot(stepX, stepZ);
        const most = Math.max(
          walking || !hands ? aside : (hauling ? HAUL_PACE : PILE_PACE) * dt,
          whole ? trail * (1 + SHORE_CATCH_UP) : 0,
        );
        const share = step > most ? most / step : 1;
        offX = m.offX + stepX * share - ownX;
        offZ = m.offZ + stepZ * share - ownZ;
        stepping = offX !== m.offX || offZ !== m.offZ;
      }
      x += offX;
      z += offZ;
      // How far it is drawn going this frame, the sim's walk and the step
      // to the water or the post as one: what its feet are to cover.
      let speed = m?.speed ?? 0;
      let moving = m?.moving ?? false;
      if (m && dt > 0) {
        let stepX = x - m.drawnX;
        let stepZ = z - m.drawnZ;
        if (Math.hypot(stepX, stepZ) > JUMP) stepX = stepZ = 0;
        speed = Math.hypot(stepX, stepZ) / dt;
        const steady = 1 - Math.exp(-dt / STEADY);
        m.goX += (stepX / dt - m.goX) * steady;
        m.goZ += (stepZ / dt - m.goZ) * steady;
        // Still catching up with where the sim has stopped it counts too.
        const arriving =
          m.moving &&
          action !== UnitAction.fight &&
          Math.hypot(simX - m.path.x, simZ - m.path.z) > 0.02;
        moving =
          !dead &&
          (walking || stepping || arriving) &&
          speed > (m.moving ? STOP_MOVING : START_MOVING);
      }
      const out = deck !== null && onDeck(deck.jetty, {x, y: z});
      // Done with a jetty once it is off it with no call to go back.
      if (!boards && !out && Math.hypot(offX, offZ) < 0.02) deck = null;
      const def = unitDef(kind);

      if (!m) {
        // Out of step with the others from the start.
        m = {
          id,
          afoot,
          heading: ((id * 2.399) % (Math.PI * 2)) - Math.PI,
          turning: 0,
          path: {x: x - offX, z: z - offZ},
          drawnX: x,
          drawnZ: z,
          goX: 0,
          goZ: 0,
          moving: false,
          speed: 0,
          seen: 0,
          wayX,
          wayZ,
          offX,
          offZ,
          deck,
        };
        this.#motion.set(id, m);
      }
      m.seen = this.#tick;
      m.drawnX = x;
      m.drawnZ = z;
      m.moving = moving;
      m.afoot = afoot;
      m.speed = speed;
      m.wayX = wayX;
      m.wayZ = wayZ;
      m.offX = offX;
      m.offZ = offZ;
      m.deck = deck;
      if (packHorse && !dead) this.#horses.push(m);

      // The way it is going, or what it works at or fights.
      const aim =
        typeof hands?.heading === 'number'
          ? hands.heading
          : moving
            ? Math.hypot(m.goX, m.goZ) > STOP_MOVING
              ? Math.atan2(m.goX, m.goZ)
              : null
            : (spot?.heading ?? field?.heading ?? post?.heading ?? look);
      turnToward(m, dead ? null : aim, dt);

      // Feet and hooves on the ground, not boats, nor the fallen: marked
      // once drawn, at the drawn feet's footfalls.
      const shod = kind !== UnitTypeId.boat;
      const marching = shod && moving && !dead;
      if (shod && !marching) this.prints.stand(id, x, z);

      // In the paddy, in the mud under its water; out on a jetty, on its
      // planks; a boat afloat, or aground where the bed stands out of the
      // water; else on the ground.
      const ground = heightAt(this.#map, x, z);
      const floor =
        kind === UnitTypeId.boat
          ? Math.max(WATER_SURFACE, ground)
          : deck && out
            ? deck.jetty.level
            : field && Math.hypot(field.x - x, field.y - z) < 0.6
              ? ground + field.rise
              : post &&
                  Math.hypot(post.x - x, post.y - z) < (hauling ? 0.15 : 0.6)
                ? post.floor
                : floorOn(this.#bridges(), x, z, ground);
      if (hands && !hauling) this.#handover!.lay(hands, x, floor, z, m.heading);
      sphere.center.set(x, floor + 0.5, z);
      if (!frustum.intersectsSphere(sphere)) {
        if (marching) this.prints.walk(id, x, z, owner === this.#viewer);
        continue;
      }
      const heights = this.#art.heights(kind);
      if (!dead) {
        const hp = latest.aux[row + healthAt]!;
        if (hp < 255) {
          this.#bar(x, floor + heights.bar, z, hp / 255, matrix);
        }
        this.drawn.push({id, x, y: floor + heights.middle, z});
        if (this.#selected.has(id)) {
          this.#ring(x, floor, z, def.mounted, matrix);
        }
      }
      this.#art.add(
        {
          id,
          kind,
          profession,
          tint: this.#tint(owner),
          x,
          floor,
          z,
          heading: m.heading,
          moving,
          speed,
          // Bringing goods out is not its trade's work.
          action: hauling ? UnitAction.idle : action,
          work: post?.work ?? field?.work ?? spot?.work ?? 0,
          ability: (flags & FLAG_ABILITY) !== 0,
          cooling: (flags & FLAG_COOLING) !== 0,
          attacking: latest.aux[row + orderAt] === Order.attack,
          health: latest.aux[row + healthAt]!,
          // Its look is for what it handles until it is done with it.
          // What he brings out is his own load all the way to the pile.
          good: hands && (hands.busy || hauling) ? hands.good : good,
          count: hands ? hands.count : count,
          second: latest.aux[row + secondAt]! as GoodId | typeof NO_GOOD,
          secondCount: latest.aux[row + secondCountAt]!,
          hands,
          cargo: this.#cargo.get(id),
          leads: this.#leads.get(id),
          led,
          deadTicks: died === undefined ? undefined : simTick - died,
          atWall:
            action === UnitAction.fight &&
            look !== null &&
            this.#atWall(simX, simZ, look, latest.aux[row + targetAt]! / 8),
        },
        dt,
        goods,
      );
      if (marching) {
        const horse = kind === UnitTypeId.packHorse || def.mounted;
        const [soft, hard] = horse ? HOOF_FORCE : FOOT_FORCE;
        this.#force = lerp(soft, hard, Math.min(1, speed / HARD_PACE));
        this.prints.walk(
          id,
          x,
          z,
          owner === this.#viewer,
          this.#art.footing(id, horse, m.heading),
          // Not off a bridge's planks.
          (horse || def.soldier) && floor === ground ? this.#kick : null,
        );
      }
      people++;
    }

    this.#rings.end();
    this.#bars.end();
    this.#art.end(latest.count);
    this.prints.end();
    this.#handover?.end();
    this.count = people;

    // Forget those who are gone.
    if (this.#motion.size > latest.count + 256) {
      for (const [id, m] of this.#motion) {
        if (this.#tick - m.seen > 120) this.#motion.delete(id);
      }
    }
  }

  /**
   * One at a tower's bows, at its place on the deck: facing out, or drawing
   * on whoever it shoots at, in time with the sim's beat, and its arrow in
   * the air from the loose to the strike.
   */
  /** The ring under one selected, swelling with the look's pulse. */
  #ring(
    x: number,
    floor: number,
    z: number,
    mounted: boolean,
    matrix: THREE.Matrix4,
  ): void {
    const scale =
      (mounted ? 0.9 : 0.7) * (1 + RING_SWELL * LOOK_CLOCK.pulse.value);
    // A true circle: turning it would show nothing.
    matrix.compose(
      this.#ringAt.set(x, floor + 0.06, z),
      this.#ringTurn,
      this.#ringScale.setScalar(scale),
    );
    this.#rings.add(matrix);
  }

  #upTheTower(
    latest: SabReader['latest'],
    i: number,
    simTick: number,
    dt: number,
    frustum: THREE.Frustum,
    sphere: THREE.Sphere,
    matrix: THREE.Matrix4,
    goods: GoodsLayer,
  ): void {
    const row = i * AUX_STRIDE;
    const id = latest.ids[i]!;
    const middleX = latest.xs[i]!;
    const middleZ = latest.ys[i]!;
    // Out of step with whatever it was doing on the ground, but for having
    // been there: it climbs up.
    const fromGround = this.#motion.get(id)?.seen === this.#tick - 1;
    this.#motion.delete(id);
    const order = this.#aloft.get(deckKey(middleX, middleZ)) ?? [id];
    const n = order.indexOf(id);
    const deck = lookoutsAt(this.#lookouts, middleX, middleZ);
    const places = deck?.places;
    const place = places?.[n % places.length];
    // More than the deck has places, or a tower not drawn yet: by the rail
    // of the middle.
    const spare = place ? Math.floor(n / places!.length) * 0.12 : 0;
    const x = (place?.x ?? middleX) + spare;
    const z = (place?.y ?? middleZ) + spare;
    const floor = place?.floor ?? heightAt(this.#map, middleX, middleZ);
    const action = latest.aux[row + actionAt]!;
    const far = latest.aux[row + targetAt]! / 8;
    const look = (latest.aux[row + facingAt]! / 256) * Math.PI * 2;
    const target =
      far > 0
        ? {x: middleX + Math.sin(look) * far, z: middleZ + Math.cos(look) * far}
        : null;
    const heading = target
      ? Math.atan2(target.x - x, target.z - z)
      : (place?.heading ?? 0);
    const kind = bowmanKind(latest.aux[row + kindAt]! as Kind, true);
    const hp = latest.aux[row + healthAt]!;
    const flags = latest.aux[row + flagsAt]!;
    const seen = {
      id,
      kind,
      profession: latest.aux[row + professionAt]! as ProfessionId,
      tint: this.#tint(latest.aux[row + ownerAt]!),
      ability: (flags & FLAG_ABILITY) !== 0,
      cooling: (flags & FLAG_COOLING) !== 0,
      attacking: false,
      health: hp,
      good: NO_GOOD,
      count: 0,
    } as const;
    const ladder = deck?.ladder;
    if (fromGround && ladder) {
      this.#climbs.set(id, 0);
    }
    const went = this.#climbs.get(id);
    if (went !== undefined) {
      const pose =
        ladder && place && action !== UnitAction.dead
          ? climbAt(ladder, {x, y: z, floor, heading}, went + dt)
          : null;
      if (pose) {
        this.#climbs.set(id, went + dt);
        sphere.center.set(pose.x, pose.floor + 0.5, pose.y);
        if (!frustum.intersectsSphere(sphere)) return;
        const heights = this.#art.heights(kind);
        if (hp < 255) {
          this.#bar(pose.x, pose.floor + heights.bar, pose.y, hp / 255, matrix);
        }
        if (this.#selected.has(id)) {
          this.#ring(pose.x, pose.floor, pose.y, false, matrix);
        }
        this.drawn.push({
          id,
          x: pose.x,
          y: pose.floor + heights.middle,
          z: pose.y,
        });
        this.#art.add(
          {
            ...seen,
            x: pose.x,
            floor: pose.floor,
            z: pose.y,
            heading: pose.heading,
            moving: !pose.onLadder,
            speed: pose.speed,
            action: UnitAction.idle,
            ...(pose.onLadder && {
              climbing: true,
              moment: (pose.risen / CLIMB_RISE) % 1,
            }),
          },
          dt,
          goods,
        );
        return;
      }
      this.#climbs.delete(id);
    }
    // A musketeer up there keeps his gun: its shot and loading are drawn by
    // its cooling, as anywhere.
    const shooting =
      action === UnitAction.fight &&
      target !== null &&
      kind !== UnitTypeId.musketeer;
    const beat =
      (((simTick + id) % TOWER_ARROW_TICKS) + TOWER_ARROW_TICKS) %
      TOWER_ARROW_TICKS;
    const moment = beat / TOWER_ARROW_TICKS;
    if (shooting) {
      const heights = this.#art.heights(kind);
      this.#art.arrow(
        {x, y: floor + heights.middle * 1.25, z},
        {
          x: target.x,
          y: heightAt(this.#map, target.x, target.z) + heights.middle,
          z: target.z,
        },
        moment,
      );
    }
    sphere.center.set(x, floor + 0.5, z);
    if (!frustum.intersectsSphere(sphere)) return;
    const heights = this.#art.heights(kind);
    if (hp < 255) this.#bar(x, floor + heights.bar, z, hp / 255, matrix);
    if (this.#selected.has(id)) this.#ring(x, floor, z, false, matrix);
    this.drawn.push({id, x, y: floor + heights.middle, z});
    this.#art.add(
      {
        ...seen,
        x,
        floor,
        z,
        heading,
        moving: false,
        speed: 0,
        action: shooting ? UnitAction.fight : UnitAction.idle,
        aloft: true,
        ...(shooting && {moment}),
      },
      dt,
      goods,
    );
  }

  dispose(): void {
    this.#art.dispose();
    this.prints.dispose();
    this.#rings.dispose();
    this.#bars.dispose();
  }
}
