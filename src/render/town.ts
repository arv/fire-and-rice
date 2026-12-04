/**
 * A made-up world: a town on the generated map, with trails, carriers walking
 * them with goods, workers, soldiers and pack horses. For the village behind
 * the menu (menuVillage.ts) and the dev pages (dev/fakeTown.ts), which say
 * what stands in it. Nothing here is the game's rules.
 */
import type {BuildingSnap, Cargo} from '../protocol/messages.ts';
import type {UnitRow} from '../protocol/sabLayout.ts';
import {previewBuilding} from '../protocol/snapshot.ts';
import {tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {addGoods, GOOD_IDS, NO_GOOD} from '../sim/defs/goods.ts';
import {LEAD_ROPE} from '../sim/defs/logistics.ts';
import {unitDef} from '../sim/defs/units.ts';
import {
  doorTile,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
} from '../sim/footprint.ts';
import * as State from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {BuildingTypeId, GoodId, UnitTypeId} from '../sim/ids/types.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {recomputeTileBlocked, type GameMap} from '../sim/map.ts';
import {generateMap} from '../sim/mapGen.ts';
import {findPath} from '../sim/path.ts';

export interface TownPlan {
  type: BuildingTypeId;
  /** Where to try first, in tiles from the headquarters. */
  dx: number;
  dy: number;
  owner?: number;
  with?: Partial<BuildingSnap>;
  /** What is carried between it and the middle of the town; any good if
   * left out. */
  good?: GoodId;
  /** The good is brought here, not taken from here. */
  brought?: boolean;
}

interface Route {
  /** Tile centres from one door to the other. */
  xs: number[];
  ys: number[];
  /** The distance along the route at each point. */
  at: number[];
  length: number;
  good: GoodId;
  /** Which way somebody at each end faces, its door: 0 to 255, as the sim's
   * `facing`. */
  faces: [number, number];
}

export interface FakeUnit {
  id: number;
  kind: UnitTypeId;
  owner: number;
  role: 'carrier' | 'worker' | 'idler' | 'soldier';
  route: Route | null;
  /** Along the route and back, in tiles. */
  s: number;
  speed: number;
  /** Seconds it has still to stand at a door. */
  wait: number;
  /** How far to the side of its way it stops, in tiles: on the side it came
   * along. */
  aside: number;
  x: number;
  y: number;
  /** Sideways off the route, so that two-way traffic passes. */
  lane: number;
  good: GoodId | typeof NO_GOOD;
  count: number;
  /** A worker's trade, its building's. */
  profession?: number;
  /** What a worker out on the land works at: the middle of its tile. */
  look?: {x: number; y: number};
  /** A pack horse's leader, who walks the route with the rope in his hand
   * and nothing on his back; `good` and `count` are the horse's load. */
  leading?: boolean;
  /** Whether a leader's horse is loaded just now. */
  laden?: boolean;
  /** A pack horse: who leads it. It has no route of its own. */
  ledBy?: FakeUnit;
}

/** How far from its door a worker goes for a tree, a rock or sand. */
const AFIELD = 7;

/** What each trade that works out on the land goes to: a forester to bare
 * ground. */
const GATHERS: Readonly<Record<number, number>> = {
  [Job.woodcutter]: Node.tree,
  [Job.quarryWorker]: Node.rock,
  [Job.digger]: Node.ironSand,
  [Job.forester]: Node.none,
};

/**
 * Where a worker of this trade stands out on the land, as the sim would have
 * it: in the middle of an open tile beside the nearest thing of its kind to
 * the door, looking at it, with no tree to the south to hide it from the
 * camera. Rock or sand is laid on open ground if none is near. Undefined for
 * a trade that works at home, or with nowhere to go.
 */
function afield(
  map: GameMap,
  door: {x: number; y: number},
  profession: number,
): Pick<FakeUnit, 'x' | 'y' | 'look'> | undefined {
  const wanted = GATHERS[profession];
  if (wanted === undefined) return undefined;
  const at = (x: number, y: number): number | null =>
    x < 0 || y < 0 || x >= map.size || y >= map.size
      ? null
      : tileIdx(x, y, map.size);
  const open = (x: number, y: number): boolean => {
    const i = at(x, y);
    return (
      i !== null &&
      map.blocked[i] === 0 &&
      map.node[i] === Node.none &&
      map.pathLevel[i] === PathLevel.none
    );
  };
  // Nothing tall just south of it, between it and the camera.
  const seen = (x: number, y: number): boolean => {
    for (let oy = 1; oy <= 4; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const i = at(x + ox, y + oy);
        if (i === null) return false;
        if (map.buildingAt[i] !== -1) return false;
        if (oy <= 2 && map.node[i] === Node.tree) return false;
      }
    }
    return true;
  };
  /** Open ground with open ground all round it. */
  const bare = (x: number, y: number): boolean =>
    [-1, 0, 1].every(oy => [-1, 0, 1].every(ox => open(x + ox, y + oy)));
  let best: {far: number; at: Pick<FakeUnit, 'x' | 'y' | 'look'>} | undefined;
  let empty: {far: number; x: number; y: number} | undefined;
  for (let y = door.y - AFIELD; y <= door.y + AFIELD; y++) {
    for (let x = door.x - AFIELD; x <= door.x + AFIELD; x++) {
      const i = at(x, y);
      if (i === null) continue;
      const away = Math.hypot(x - door.x, y - door.y);
      if (
        away >= 3 &&
        bare(x, y) &&
        seen(x, y) &&
        !(empty && empty.far <= away)
      ) {
        empty = {far: away, x, y};
      }
      if (map.node[i] !== wanted || map.buildingAt[i] !== -1) continue;
      // Bare ground to plant has nothing else near it.
      if (wanted === Node.none && !bare(x, y)) continue;
      for (const [ox, oy] of [
        [0, 1],
        [-1, 0],
        [1, 0],
        [0, -1],
      ] as const) {
        if (!open(x + ox, y + oy) || !seen(x + ox, y + oy)) continue;
        const far = Math.hypot(x + ox - door.x, y + oy - door.y);
        if (far < 2 || (best && best.far <= far)) continue;
        best = {
          far,
          at: {
            x: x + ox + 0.5,
            y: y + oy + 0.5,
            look: {x: x + 0.5, y: y + 0.5},
          },
        };
      }
    }
  }
  if (best || !empty || wanted === Node.tree || wanted === Node.none) {
    return best?.at;
  }
  const i = tileIdx(empty.x, empty.y, map.size);
  map.node[i] = wanted;
  map.nodeAmt[i] = 40;
  recomputeTileBlocked(map, i);
  return {
    x: empty.x + 0.5,
    y: empty.y + 1.5,
    look: {x: empty.x + 0.5, y: empty.y + 0.5},
  };
}

/** Seconds somebody stands at a door, loading or setting down. */
const AT_DOOR = 2.6;
/** Tiles over which it slows down to a stop there, and gets up speed again
 * once it has turned round. */
const SLOWING = 0.5;
/** How near to a wall, in tiles, a way ends: clear of what is stacked at the
 * door. Between its ends it runs through the middles of the tiles, as the
 * game's do, and so along the trail drawn there. */
const STOPPING = 0.85;

export interface TownOptions {
  /** Tiles a second, the slowest; the fastest are half as quick again. */
  pace?: number;
  /** Everybody carries what its way is for. Else every good is carried by
   * somebody, so that each can be looked at. */
  sensible?: boolean;
  /** The ground is made even under each building and round it. */
  level?: boolean;
}

export interface Town {
  map: GameMap;
  buildings: Map<number, BuildingSnap>;
  units: FakeUnit[];
  /** The middle of the town, in tiles. */
  centre: {x: number; y: number};
  /** The map's first start, which the plans are laid out from. */
  start: {x: number; y: number};
}

function place(
  map: GameMap,
  buildings: Map<number, BuildingSnap>,
  id: number,
  plan: TownPlan,
  centre: {x: number; y: number},
): BuildingSnap | null {
  const view = {map, buildings: buildings.values()};
  const side = buildingDef(plan.type).size;
  const owner = plan.owner ?? 0;
  // Outward in rings from the wanted spot to the first free ground. Siting
  // rules (rock, water) are not this scene's concern, only room.
  for (let r = 0; r < 14; r++) {
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
        const x = centre.x + plan.dx + ox;
        const y = centre.y + plan.dy + oy;
        const problem = placementProblem(
          {...view, buildings: buildings.values()},
          owner,
          plan.type,
          x,
          y,
        );
        if (
          problem === 'occupied' ||
          problem === 'outOfBounds' ||
          problem === 'doorBlocked' ||
          problem === 'coversDoor' ||
          problem === 'badGround' ||
          problem === 'onMountain' ||
          problem === 'inForest' ||
          problem === 'tooSteep'
        ) {
          continue;
        }
        // A tile of room all round.
        let crowded = false;
        for (let ty = y - 1; ty <= y + side; ty++) {
          for (let tx = x - 1; tx <= x + side; tx++) {
            if (map.buildingAt[tileIdx(tx, ty, map.size)] !== -1)
              crowded = true;
          }
        }
        if (crowded) continue;
        const snap = {
          ...previewBuilding(id, plan.type, owner, x, y),
          ...plan.with,
        };
        buildings.set(id, snap);
        forEachFootprintTile({x, y, side}, (tx, ty) => {
          const i = tileIdx(tx, ty, map.size);
          map.buildingAt[i] = id;
          recomputeTileBlocked(map, i);
        });
        return snap;
      }
    }
  }
  return null;
}

/** Evens the ground under a building, and eases it out over the tiles round
 * it. */
function levelUnder(
  map: GameMap,
  f: ReturnType<typeof footprintOf>,
  ease: number,
): void {
  const {x, y, side} = f;
  let sum = 0;
  forEachFootprintTile(f, (tx, ty) => {
    sum += map.height[tileIdx(tx, ty, map.size)]!;
  });
  const even = sum / side ** 2;
  for (let ty = y - ease; ty < y + side + ease; ty++) {
    for (let tx = x - ease; tx < x + side + ease; tx++) {
      if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) continue;
      const off = Math.max(
        x - tx,
        tx - x - side + 1,
        y - ty,
        ty - y - side + 1,
      );
      const i = tileIdx(tx, ty, map.size);
      const keep = Math.max(0, Math.min(1, (off - 1) / ease));
      map.height[i] = even + (map.height[i]! - even) * keep;
    }
  }
}

/** Moves a place off the walls near it, `clear` tiles from each. */
function offWalls(
  at: {x: number; y: number},
  buildings: Iterable<BuildingSnap>,
  clear: number,
): void {
  for (const b of buildings) {
    const {x, y, side} = footprintOf(b);
    const dx = at.x - Math.max(x, Math.min(x + side, at.x));
    const dy = at.y - Math.max(y, Math.min(y + side, at.y));
    const d = Math.hypot(dx, dy);
    if (d === 0 || d >= clear) continue;
    at.x += (dx / d) * (clear - d);
    at.y += (dy / d) * (clear - d);
  }
}

function routeBetween(
  map: GameMap,
  buildings: ReadonlyMap<number, BuildingSnap>,
  a: BuildingSnap,
  b: BuildingSnap,
  good: GoodId,
): Route | null {
  const from = doorTile(footprintOf(a), a.facing);
  const to = doorTile(footprintOf(b), b.facing);
  const path = findPath(map, from.x, from.y, to.x, to.y);
  if (!path) return null;
  const tiles = [tileIdx(from.x, from.y, map.size), ...path];
  const places = tiles.map((i, n) => {
    const at = {x: (i % map.size) + 0.5, y: Math.floor(i / map.size) + 0.5};
    const end = n === 0 || n === tiles.length - 1;
    if (end) offWalls(at, buildings.values(), STOPPING);
    return at;
  });
  const xs = places.map(p => p.x);
  const ys = places.map(p => p.y);
  /** From where somebody stops, straight at the wall. */
  const face = (b: BuildingSnap, x: number, y: number): number => {
    const f = footprintOf(b);
    const dx = Math.max(f.x, Math.min(f.x + f.side, x)) - x;
    const dy = Math.max(f.y, Math.min(f.y + f.side, y)) - y;
    return Math.round((Math.atan2(dx, dy) / (Math.PI * 2)) * 256 + 256) % 256;
  };
  const at = [0];
  for (let i = 1; i < tiles.length; i++) {
    at.push(at[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!));
  }
  const last = xs.length - 1;
  return {
    xs,
    ys,
    at,
    length: at[last]!,
    good,
    faces: [face(a, xs[0]!, ys[0]!), face(b, xs[last]!, ys[last]!)],
  };
}

/** A town of `plans`, the first of which is its middle, where every trail
 * leads. */
export function makeTown(
  plans: readonly TownPlan[],
  walkers: number,
  play = 112,
  seed = 7,
  {pace = 1.25, sensible = false, level = false}: TownOptions = {},
): Town {
  const rng = new Rng(seed);
  const {map, starts} = generateMap(rng, play, 2);
  const centre = {x: starts[0]!.x, y: starts[0]!.y};
  const buildings = new Map<number, BuildingSnap>();
  const placed: BuildingSnap[] = [];
  const planOf = new Map<BuildingSnap, TownPlan>();
  plans.forEach((plan, n) => {
    const b = place(map, buildings, 10_000 + n, plan, centre);
    if (!b) return;
    placed.push(b);
    planOf.set(b, plan);
    if (level) levelUnder(map, footprintOf(b), 4);
  });
  // Once more close in, for where one was eased out over another.
  if (level) for (const b of placed) levelUnder(map, footprintOf(b), 1);
  const mine = placed.filter(b => b.owner === 0);
  const hq = mine[0]!;

  // Every building has a worn trail home.
  const routes: Route[] = [];
  const cargo: GoodId[] = [
    Good.log,
    Good.log,
    Good.charcoal,
    Good.rice,
    Good.stone,
    Good.log,
    Good.ironSand,
    Good.pigIron,
    Good.spear,
    Good.sake,
    Good.fish,
    Good.straw,
  ];
  mine.slice(1).forEach((b, n) => {
    const plan = planOf.get(b)!;
    const good = plan.good ?? cargo[n % cargo.length]!;
    const route = plan.brought
      ? routeBetween(map, buildings, hq, b, good)
      : routeBetween(map, buildings, b, hq, good);
    if (!route) return;
    routes.push(route);
    route.xs.forEach((x, i) => {
      const t = tileIdx(Math.floor(x), Math.floor(route.ys[i]!), map.size);
      map.pathLevel[t] = PathLevel.trail;
    });
  });
  // Every good goes round at least once, so each can be looked at.
  const everyGood = GOOD_IDS.slice();

  const units: FakeUnit[] = [];
  let id = 1;
  const add = (u: Partial<FakeUnit>): void => {
    units.push({
      id: id++,
      kind: U.settler,
      owner: 0,
      role: 'carrier',
      route: null,
      s: 0,
      speed: 1.5,
      wait: 0,
      aside: 0.1 + (id % 3) * 0.14,
      x: 0,
      y: 0,
      lane: 0.08,
      good: NO_GOOD,
      count: 0,
      ...u,
    });
  };
  const idlers = Math.round(walkers * 0.06);
  const soldiers = Math.min(24, Math.round(walkers * 0.05));
  const crew = Math.max(0, walkers - idlers - soldiers - mine.length);
  for (let n = 0; n < crew; n++) {
    const route = routes[n % routes.length]!;
    const horse = n % 23 === 5;
    const special = !sensible && n < everyGood.length;
    const loaded = rng.next();
    add({
      route,
      s: rng.next() * route.length * 2,
      speed: pace * (1 + rng.next() * 0.4),
      lane: 0.05 + rng.next() * 0.06,
      good: special ? everyGood[n]! : route.good,
      count: horse
        ? unitDef(U.packHorse).carry
        : loaded < 0.75
          ? 1
          : loaded < 0.92
            ? 2
            : 3,
      leading: horse,
    });
    // A pack horse is led: it comes behind whoever walks the route.
    if (horse) add({kind: U.packHorse, ledBy: units.at(-1)!});
  }
  for (const b of mine) {
    if (b.state !== State.built || b.status !== Status.ok) continue;
    const door = doorTile(footprintOf(b), b.facing);
    const profession = buildingDef(b.type).worker;
    add({
      kind: U.worker,
      role: 'worker',
      profession,
      // On its door's tile, from where the view walks it in to its post.
      x: door.x + 0.5,
      y: door.y + 0.5,
      // One who works out on the land is at it there.
      ...afield(map, door, profession),
    });
  }
  for (let n = 0; n < idlers; n++) {
    add({
      role: 'idler',
      x: hq.x - 1 + rng.next() * 5,
      y: hq.y + 4.6 + rng.next() * 1.6,
    });
  }
  const kinds = [U.ashigaru, U.ashigaru, U.musketeer, U.samurai];
  for (let n = 0; n < soldiers; n++) {
    add({
      kind: kinds[n % kinds.length]!,
      role: 'soldier',
      x: hq.x + 6 + (n % 8) * 0.9,
      y: hq.y - 2.5 + Math.floor(n / 8) * 0.9,
    });
  }
  // The rival's men, and one of the viewer's to look at them.
  const rival = placed.find(b => b.owner === 1);
  if (rival) {
    for (let n = 0; n < 8; n++) {
      add({
        kind: U.ashigaru,
        owner: 1,
        role: 'soldier',
        x: rival.x - 1 + n * 0.8,
        y: rival.y + 4.5,
      });
    }
  }
  return {
    map,
    buildings,
    units,
    centre: {x: hq.x + 1.5, y: hq.y + 1.5},
    start: {x: centre.x, y: centre.y},
  };
}

/** Walk the town on by `dt` seconds and describe it as the sim would. */
export function stepTown(town: Town, dt: number): UnitRow[] {
  return town.units.map(u => {
    let action: number = Action.idle;
    let good = u.good;
    let count = u.count;
    let facing = 0;
    let targetDist = 0;
    const route = u.route;
    if (route && u.wait > 0) {
      u.wait -= dt;
      // At the far end it sets down what it brought.
      const home = u.s < 1;
      facing = route.faces[home ? 0 : 1];
      targetDist = 8;
      if (!home && u.wait < AT_DOOR / 2) {
        good = NO_GOOD;
        count = 0;
      }
      if (home && u.wait > AT_DOOR / 2) {
        good = NO_GOOD;
        count = 0;
      }
    } else if (route) {
      const before = u.s;
      const toEnd = Math.min(
        u.s % route.length,
        route.length - (u.s % route.length),
      );
      u.s += u.speed * Math.min(1, 0.2 + toEnd / SLOWING) * dt;
      const ends = before < route.length ? route.length : route.length * 2;
      if (u.s >= ends) {
        u.s = ends % (route.length * 2);
        u.wait = AT_DOOR;
      }
      const back = u.s >= route.length;
      const s = back ? route.length * 2 - u.s : u.s;
      let i = 1;
      while (i < route.at.length - 1 && route.at[i]! < s) i++;
      const a = route.at[i - 1]!;
      const f = (s - a) / Math.max(1e-6, route.at[i]! - a);
      const x0 = route.xs[i - 1]!;
      const y0 = route.ys[i - 1]!;
      const dx = route.xs[i]! - x0;
      const dy = route.ys[i]! - y0;
      const d = Math.hypot(dx, dy) || 1;
      // Out on one side and home on the other; at the ends, each stops at a
      // place of its own.
      const out = Math.min(1, Math.min(s, route.length - s) / 1.2);
      // It stops on the side it came along, so that it does not cross over
      // on the way in; it crosses as it turns round to leave.
      const side = back ? -1 : 1;
      const arriving = s > route.length / 2 !== back;
      const off =
        side * (u.lane * out + (arriving ? 1 : -1) * u.aside * (1 - out));
      u.x = x0 + dx * f - (dy / d) * off;
      u.y = y0 + dy * f + (dx / d) * off;
      action = Action.walk;
      // Out loaded, home empty-handed.
      if (back) {
        good = NO_GOOD;
        count = 0;
      }
    } else if (u.ledBy) {
      // On the rope: straight after its leader, at the rope's length.
      const dx = u.ledBy.x - u.x;
      const dy = u.ledBy.y - u.y;
      const apart = Math.hypot(dx, dy);
      // First seen, or its leader has been put somewhere else.
      const slack = apart > 3 ? apart - 1e-3 : apart - LEAD_ROPE;
      if (slack > 1e-6) {
        u.x += (dx / apart) * slack;
        u.y += (dy / apart) * slack;
        action = Action.walk;
      }
    } else if (u.role === 'worker') {
      action = Action.work;
      // Facing north, at the wall.
      facing = 128;
      targetDist = 8;
      if (u.look) {
        // As the sim tells it (protocol/snapshot.ts).
        const dx = u.look.x - u.x;
        const dy = u.look.y - u.y;
        facing = Math.round((Math.atan2(dx, dy) / (2 * Math.PI)) * 256) & 255;
        targetDist = Math.round(Math.hypot(dx, dy) * 8);
      }
    }
    if (u.leading) {
      u.laden = count > 0;
      good = NO_GOOD;
      count = 0;
    }
    return {
      id: u.id,
      x: u.x,
      y: u.y,
      maxHp: 40,
      kind: u.kind,
      owner: u.owner,
      hpPct: 255,
      action,
      order: 0,
      profession: u.profession ?? 0,
      carryGood: good,
      carryCount: count,
      rank: 0,
      ammo: 0,
      facing,
      targetDist,
      flags: 0,
    };
  });
}

/** What the town's pack horses have on their backs and who leads each, as
 * the sim would tell it: goods of more than one kind together. */
export function townCargo(town: Town): Cargo[] {
  const out: Cargo[] = [];
  for (const u of town.units) {
    const leader = u.ledBy;
    if (!leader) continue;
    const goods: Cargo['goods'] = {};
    if (leader.laden && leader.good !== NO_GOOD) {
      addGoods(goods, leader.good, leader.count - 4);
      addGoods(goods, Good.rice, 2);
      addGoods(goods, Good.log, 1);
      addGoods(goods, Good.pigIron, 1);
    }
    out.push({id: u.id, goods, leader: leader.id});
  }
  return out;
}
