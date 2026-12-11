/**
 * Wild animals that wander the map for company: deer in loose groups, now
 * and then with a stag, and foxes alone. Pure logic, no drawing, and the sim
 * never hears of them: they block nobody and nobody can order against them.
 * (wildlifeLayer.ts draws what this says.)
 *
 * They live on open ground, off trails, away from buildings and water. They
 * graze, stand and amble from place to place, and bolt at a gallop when a
 * person comes within a few tiles, the whole group together, then settle
 * once the person is well away.
 *
 * Everything moves by the seconds it is given and never by a frame, so how
 * often it is stepped changes nothing but how finely: no jump, ever, however
 * long a frame took. A step is broken into pieces of at most STEP seconds.
 */
import {Rng} from '../../shared/rng.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {inPlayArea, type MapView} from '../../sim/map.ts';
import {clipRate, gaitSpeed, KIND, type Pose, type WildKind} from './kinds.ts';

/** The parts of the map they look at, as it is kept on the main thread. */
export type WildMap = Pick<
  MapView,
  'size' | 'play' | 'terrain' | 'node' | 'blocked' | 'buildingAt' | 'pathLevel'
>;

/** Everyone who may frighten them: a count and each one's place in tiles. */
export interface Walkers {
  count: number;
  x(i: number): number;
  z(i: number): number;
}

/** At most this many, however big the map. */
export const MOST = 24;
/** One for this many open tiles. */
const TILES_EACH = 170;
/** Tiles of room (a square's half side) round where a group is put. */
const ROOM = 1;
/** Groups are put at least this far apart, in tiles. */
const APART = 9;
/** Longest piece of time moved in one go, in seconds. */
const STEP = 1 / 30;
/** The most time one step takes in: a page that was hidden does not make
 * them run for a minute. */
const MOST_DT = 0.25;
/** Seconds over which one pose is blended into the next. */
const BLEND = 0.25;
/** Tiles past `startle` a person must be, for a bolting animal to settle. */
const SETTLED = 4.5;
/** The least time it runs for, in seconds. */
const MIN_RUN = 2.2;
/** Tiles a second squared. */
const ACCEL = {walk: 1.2, run: 7, brake: 3.5};
/** Radians a second it turns at. */
const TURN = {walk: 3.2, run: 6.5};
/** How far a herd lets a member stray from its leader, and how near it comes
 * back, in tiles. */
const STRAY = 3.4;
const ROUND = 1.8;

export interface Wild {
  readonly kind: WildKind;
  /** In tiles: x, and z (the map's y). */
  x: number;
  z: number;
  /** Radians about up: it faces (sin yaw, cos yaw). */
  yaw: number;
  /** Tiles a second it is going now. */
  speed: number;
  /** What it does, and for how many seconds of clip it has done it
   * (`poseTime`, which runs as fast as its legs do). */
  pose: Pose;
  poseTime: number;
  /** The pose it came from, and how much of that is still blended in, 1 to
   * 0, for a smooth change. */
  before: Pose;
  beforeTime: number;
  fade: number;
  /** Whether it is bolting. */
  bolting: boolean;
}

interface Inner extends Wild {
  herd: number;
  /** Where it is going, if anywhere. */
  goalX: number;
  goalZ: number;
  going: boolean;
  /** Seconds left of what it is doing, if it is not going anywhere. */
  rest: number;
  /** Seconds till it takes fright, from another's alarm; -1 for none. */
  alarm: number;
  /** Seconds it has been bolting, and the way it goes (away). */
  run: number;
  awayX: number;
  awayZ: number;
  /** The way it means to face. */
  wantYaw: number;
  /** The nearest person, this step. */
  nearest: number;
  nearX: number;
  nearZ: number;
  /** Cornered while bolting, with nowhere to run. */
  stuck: boolean;
  lost: boolean;
}

/** Ground they may stand on. */
function ground(map: WildMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.size || y >= map.size) return false;
  const i = y * map.size + x;
  const t = map.terrain[i];
  return t === Terrain.flat || t === Terrain.hillside || t === Terrain.forest;
}

/** Whether a tile is one they may walk on. */
export function walkable(map: WildMap, x: number, y: number): boolean {
  if (!ground(map, x, y) || !inPlayArea(map, x, y)) return false;
  const i = y * map.size + x;
  return !map.blocked[i] && map.buildingAt[i]! < 0;
}

/** Whether a tile is one they stay on: open, walkable, off trails, and with no
 * water, building or trail beside it. */
export function open(map: WildMap, x: number, y: number): boolean {
  const here = y * map.size + x;
  if (!walkable(map, x, y) || map.node[here] !== Node.none) return false;
  if (map.pathLevel[here]) return false;
  for (let ny = y - 1; ny <= y + 1; ny++) {
    for (let nx = x - 1; nx <= x + 1; nx++) {
      if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) return false;
      const i = ny * map.size + nx;
      if (map.terrain[i] === Terrain.water || map.buildingAt[i]! >= 0) {
        return false;
      }
      if (map.pathLevel[i]) return false;
    }
  }
  return true;
}

/** Tiles with room all round, where a group may be put. */
function roomy(map: WildMap): number[] {
  const found: number[] = [];
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      let all = true;
      for (let dy = -ROOM; dy <= ROOM && all; dy++) {
        for (let dx = -ROOM; dx <= ROOM && all; dx++) {
          all = open(map, x + dx, y + dy);
        }
      }
      if (all) found.push(y * map.size + x);
    }
  }
  return found;
}

/** How many a map holds. */
export function countFor(roomyTiles: number): number {
  return Math.min(MOST, Math.floor(roomyTiles / TILES_EACH));
}

/** A seed from the shape of a map, so that a map has the same wildlife each
 * time it is shown. */
export function seedOf(map: WildMap): number {
  let h = map.size | 0;
  for (let i = 0; i < map.terrain.length; i += 7) {
    h = Math.imul(h ^ map.terrain[i]!, 16777619) ^ (map.node[i]! + i);
  }
  return h >>> 0;
}

export class Wildlife {
  readonly animals: readonly Wild[];
  readonly #all: Inner[] = [];
  readonly #map: WildMap;
  readonly #rng: Rng;
  /** Each group's members: the leader first. */
  readonly #herds: Inner[][] = [];

  constructor(map: WildMap, seed = seedOf(map)) {
    this.#map = map;
    this.#rng = new Rng(seed);
    this.animals = this.#all;
    this.#place();
  }

  #place(): void {
    const rng = this.#rng;
    const map = this.#map;
    const tiles = roomy(map);
    let left = countFor(tiles.length);
    const anchors: [number, number][] = [];
    let foxes = 0;
    for (let tries = 0; left > 0 && tries < 60 && tiles.length > 0; tries++) {
      const i = tiles[rng.int(tiles.length)]!;
      const x = (i % map.size) + 0.5;
      const z = Math.floor(i / map.size) + 0.5;
      if (anchors.some(([ax, az]) => Math.hypot(ax - x, az - z) < APART)) {
        continue;
      }
      let kinds: WildKind[];
      if (foxes < Math.ceil(countFor(tiles.length) / 5) && rng.next() < 0.3) {
        kinds = ['fox'];
        foxes++;
      } else {
        const n = Math.min(left, rng.int(3) + 2);
        kinds = Array.from({length: n}, () => 'deer' as const);
        if (n >= 3 && rng.next() < 0.45) kinds[0] = 'stag';
      }
      anchors.push([x, z]);
      const herd: Inner[] = [];
      for (const kind of kinds) {
        // Beside the leader, on open ground.
        for (let k = 0; k < 12; k++) {
          const turn = rng.range(0, Math.PI * 2);
          const out = herd.length === 0 ? 0 : rng.range(0.8, ROUND);
          const px = x + Math.sin(turn) * out;
          const pz = z + Math.cos(turn) * out;
          if (!open(map, Math.floor(px), Math.floor(pz))) continue;
          herd.push(this.#make(kind, px, pz, this.#herds.length));
          break;
        }
      }
      if (herd.length === 0) continue;
      this.#herds.push(herd);
      this.#all.push(...herd);
      left -= herd.length;
    }
  }

  #make(kind: WildKind, x: number, z: number, herd: number): Inner {
    const rng = this.#rng;
    const pose: Pose = rng.next() < 0.5 ? 'graze' : 'stand';
    const yaw = rng.range(-Math.PI, Math.PI);
    return {
      kind,
      x,
      z,
      yaw,
      speed: 0,
      pose,
      poseTime: rng.range(0, 12),
      before: pose,
      beforeTime: 0,
      fade: 0,
      bolting: false,
      herd,
      goalX: x,
      goalZ: z,
      going: false,
      rest: rng.range(0.5, 6),
      alarm: -1,
      run: 0,
      awayX: 0,
      awayZ: 1,
      wantYaw: yaw,
      nearest: Infinity,
      nearX: 0,
      nearZ: 0,
      stuck: false,
      lost: false,
    };
  }

  /** The next `dt` seconds, with `walkers` about. */
  step(dt: number, walkers: Walkers): void {
    const span = Math.min(MOST_DT, Math.max(0, dt));
    if (span === 0 || this.#all.length === 0) return;
    this.#watch(walkers);
    const pieces = Math.ceil(span / STEP);
    const h = span / pieces;
    for (let p = 0; p < pieces; p++) {
      for (const a of this.#all) this.#live(a, h);
    }
  }

  /** The nearest person to each animal, and a bolt for those too near. */
  #watch(walkers: Walkers): void {
    for (const a of this.#all) {
      let best = Infinity;
      for (let i = 0; i < walkers.count; i++) {
        const dx = walkers.x(i) - a.x;
        const dz = walkers.z(i) - a.z;
        const d = dx * dx + dz * dz;
        if (d < best) {
          best = d;
          a.nearX = dx;
          a.nearZ = dz;
        }
      }
      a.nearest = Math.sqrt(best);
    }
    for (const a of this.#all) {
      if (a.nearest >= KIND[a.kind].startle || a.bolting || a.alarm >= 0) {
        continue;
      }
      this.#frighten(a, this.#rng.range(0, 0.15));
      // The rest of the group, who saw it go, a moment after.
      for (const other of this.#herds[a.herd]!) {
        if (other === a || other.bolting || other.alarm >= 0) continue;
        if (Math.hypot(other.x - a.x, other.z - a.z) > 10) continue;
        this.#frighten(other, this.#rng.range(0.1, 0.5));
      }
    }
  }

  #frighten(a: Inner, after: number): void {
    a.alarm = after;
    if (a.nearest < Infinity) {
      const d = a.nearest || 1;
      a.awayX = -a.nearX / d;
      a.awayZ = -a.nearZ / d;
    }
  }

  #live(a: Inner, h: number): void {
    if (a.lost) return;
    const map = this.#map;
    if (!walkable(map, Math.floor(a.x), Math.floor(a.z))) {
      this.#displaced(a);
      if (a.lost) return;
    }
    if (a.alarm >= 0) {
      a.alarm -= h;
      if (a.alarm < 0) {
        a.bolting = true;
        a.run = 0;
        a.going = false;
      }
    }
    if (a.bolting) this.#bolt(a, h);
    else this.#amble(a, h);
    this.#move(a, h);
    this.#animate(a, h);
  }

  /** What it does when it has been left alone. */
  #amble(a: Inner, h: number): void {
    const rng = this.#rng;
    const leader = this.#herds[a.herd]![0]!;
    if (a.going) {
      const left = Math.hypot(a.goalX - a.x, a.goalZ - a.z);
      if (left < 0.12) this.#stop(a);
      else a.wantYaw = Math.atan2(a.goalX - a.x, a.goalZ - a.z);
      return;
    }
    a.rest -= h;
    if (a.rest > 0) return;
    // A follower that has been left behind catches up first.
    if (
      a !== leader &&
      Math.hypot(leader.x - a.x, leader.z - a.z) > STRAY &&
      this.#goNear(a, leader.x, leader.z, ROUND)
    ) {
      return;
    }
    const r = rng.next();
    const walkOdds = a === leader ? 0.2 : 0.08;
    if (r < walkOdds) {
      const near = a === leader ? 7 : 2;
      const turn = rng.range(0, Math.PI * 2);
      const far = rng.range(near * 0.4, near);
      if (
        this.#goNear(
          a,
          leader.x + Math.sin(turn) * far,
          leader.z + Math.cos(turn) * far,
          0.5,
        )
      ) {
        return;
      }
    }
    a.rest = rng.range(4, 12);
    this.#pose(a, r < 0.75 ? 'graze' : 'stand');
  }

  /** Sets off for a point, if there is a clear way to it. */
  #goNear(a: Inner, x: number, z: number, scatter: number): boolean {
    const rng = this.#rng;
    for (let k = 0; k < 6; k++) {
      const turn = rng.range(0, Math.PI * 2);
      const gx = x + Math.sin(turn) * scatter * rng.next();
      const gz = z + Math.cos(turn) * scatter * rng.next();
      if (!open(this.#map, Math.floor(gx), Math.floor(gz))) continue;
      if (!this.#clear(a.x, a.z, gx, gz, true)) continue;
      a.goalX = gx;
      a.goalZ = gz;
      a.going = true;
      a.wantYaw = Math.atan2(gx - a.x, gz - a.z);
      return true;
    }
    return false;
  }

  #stop(a: Inner): void {
    a.going = false;
    a.rest = this.#rng.range(4, 12);
    this.#pose(a, this.#rng.next() < 0.7 ? 'graze' : 'stand');
  }

  /** Running from a person, away from where they came. */
  #bolt(a: Inner, h: number): void {
    a.run += h;
    if (a.nearest < Infinity && a.nearest < KIND[a.kind].startle + SETTLED) {
      const d = a.nearest || 1;
      a.awayX = -a.nearX / d;
      a.awayZ = -a.nearZ / d;
    } else if (a.run >= MIN_RUN) {
      // Well away. Settles, at a walk and then a stand.
      a.bolting = false;
      a.going = false;
      a.rest = this.#rng.range(1.5, 4);
      this.#pose(a, 'stand');
      return;
    }
    // The nearest way to go from straight away, over ground it can run on.
    const away = Math.atan2(a.awayX, a.awayZ);
    // Built over: out by the way that is shortest, over whatever is there.
    if (!this.#runnable(a.x, a.z)) {
      a.stuck = false;
      a.wantYaw = away;
      return;
    }
    let best: number | null = null;
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1]) {
      const yaw = away + turn;
      const sx = Math.sin(yaw);
      const sz = Math.cos(yaw);
      if (
        this.#runnable(a.x + sx * 0.7, a.z + sz * 0.7) &&
        this.#runnable(a.x + sx * 1.5, a.z + sz * 1.5)
      ) {
        best = yaw;
        break;
      }
    }
    // Cornered: stands where it is.
    a.stuck = best === null;
    if (best !== null) a.wantYaw = best;
  }

  #runnable(x: number, z: number): boolean {
    return walkable(this.#map, Math.floor(x), Math.floor(z));
  }

  /** Turns, speeds up or slows, and goes. */
  #move(a: Inner, h: number): void {
    const moving = (a.bolting && !a.stuck) || a.going;
    const gait = a.bolting ? 'run' : 'walk';
    let turn = a.wantYaw - a.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const rate = TURN[gait] * h;
    a.yaw += Math.max(-rate, Math.min(rate, turn));
    // Not off at a pace until it faces about the right way.
    const facing = Math.abs(turn) < 0.9;
    const top = moving && facing ? gaitSpeed(a.kind, gait) : 0;
    if (a.speed < top) {
      a.speed = Math.min(top, a.speed + ACCEL[gait] * h);
    } else {
      a.speed = Math.max(top, a.speed - ACCEL.brake * h);
    }
    if (a.speed > 0) {
      const nx = a.x + Math.sin(a.yaw) * a.speed * h;
      const nz = a.z + Math.cos(a.yaw) * a.speed * h;
      const here = a.bolting
        ? this.#runnable(nx, nz)
        : open(this.#map, Math.floor(nx), Math.floor(nz));
      if (here || !this.#runnable(a.x, a.z)) {
        a.x = nx;
        a.z = nz;
      } else {
        // Into something: stops here.
        a.speed = 0;
        if (!a.bolting) this.#stop(a);
      }
    }
    if (moving && a.speed > 0.2 * gaitSpeed(a.kind, gait)) {
      this.#pose(a, gait);
    } else if (a.speed < 0.02 && (a.pose === 'walk' || a.pose === 'run')) {
      this.#pose(a, 'stand');
    }
  }

  #pose(a: Inner, pose: Pose): void {
    if (a.pose === pose) return;
    a.before = a.pose;
    a.beforeTime = a.poseTime;
    a.fade = 1;
    a.pose = pose;
    a.poseTime = pose === 'walk' || pose === 'run' ? 0 : this.#rng.range(0, 12);
  }

  /** Time in the clip runs as fast as the legs go: no sliding. */
  #animate(a: Inner, h: number): void {
    const gait = a.pose === 'walk' || a.pose === 'run';
    const ratio = gait
      ? Math.min(1.2, a.speed / gaitSpeed(a.kind, a.pose as 'walk' | 'run'))
      : 1;
    a.poseTime += h * clipRate(a.kind, a.pose) * ratio;
    if (a.fade > 0) {
      a.beforeTime += h * clipRate(a.kind, a.before);
      a.fade = Math.max(0, a.fade - h / BLEND);
    }
  }

  /** Whether every tile on a straight line is one it may use. */
  #clear(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    calm: boolean,
  ): boolean {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(length / 0.5);
    for (let k = 1; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n;
      const z = z0 + ((z1 - z0) * k) / n;
      const ok = calm
        ? open(this.#map, Math.floor(x), Math.floor(z))
        : this.#runnable(x, z);
      if (!ok) return false;
    }
    return true;
  }

  /** What it stands on has been built over: off to the nearest free ground,
   * or gone if there is none near. */
  #displaced(a: Inner): void {
    const map = this.#map;
    const tx = Math.floor(a.x);
    const tz = Math.floor(a.z);
    for (let r = 1; r <= 8; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (!walkable(map, tx + dx, tz + dz)) continue;
          a.going = false;
          a.bolting = true;
          a.run = 0;
          a.awayX = dx;
          a.awayZ = dz;
          a.alarm = -1;
          a.wantYaw = Math.atan2(dx, dz);
          return;
        }
      }
    }
    a.lost = true;
  }
}
