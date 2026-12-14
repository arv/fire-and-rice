/**
 * A made-up world: a town on the generated map, with trails, carriers walking
 * them with goods, workers, soldiers and pack horses. For the village behind
 * the menu (menuVillage.ts) and the dev pages (dev/fakeTown.ts), which say
 * what stands in it. Nothing here is the game's rules.
 */
import type {BuildingSnap, Cargo} from '../protocol/messages.ts';
import {pileFlags, type UnitRow} from '../protocol/sabLayout.ts';
import {PILE_APPROACH, previewBuilding} from '../protocol/snapshot.ts';
import {tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {buildingDef, type RecipeDef} from '../sim/defs/buildings.ts';
import {
  addGoods,
  goodCount,
  goodEntries,
  GOOD_IDS,
  NO_GOOD,
} from '../sim/defs/goods.ts';
import {handlingOf} from '../sim/defs/handling.ts';
import {LEAD_ROPE} from '../sim/defs/logistics.ts';
import {TICK_MS} from '../sim/defs/time.ts';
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
import * as Pile from '../sim/ids/pileIdEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {
  BuildingTypeId,
  GoodId,
  PileId,
  UnitTypeId,
} from '../sim/ids/types.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {recomputeTileBlocked, type GameMap} from '../sim/map.ts';
import {generateMap} from '../sim/mapGen.ts';
import {findPath} from '../sim/path.ts';
import {lowering} from './handover.ts';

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
  /** The plan it trades with, in place of the middle of the town: its place
   * among the plans. */
  other?: number;
  /** It burns as in the game, a burn this many seconds long: its recipe's
   * inputs leave their pile as one begins and its outputs join theirs as it
   * ends, with its progress told between. What it makes is made only so. */
  burn?: number;
}

/** A building that burns (`TownPlan.burn`) and how far its burn is. */
interface Burning {
  b: BuildingSnap;
  seconds: number;
  /** Seconds into the burn, or null between burns, waiting for its inputs. */
  t: number | null;
}

/** One end of a way: the building, which of its piles the good is taken
 * from or joins, and the middle of its door's tile. */
interface End {
  b: BuildingSnap;
  pile: PileId;
  x: number;
  y: number;
}

interface Route {
  /** Tile centres from one door to the other. */
  xs: number[];
  ys: number[];
  /** A tile to the right of somebody going along the route, at each point;
   * at a bend as much longer as keeps whoever walks beside the route as far
   * off the piece it comes by as off the piece it leaves by. */
  rightXs: number[];
  rightYs: number[];
  /** The distance along the route at each point. */
  at: number[];
  length: number;
  good: GoodId;
  /** Which way somebody at each end faces, its door: 0 to 255, as the sim's
   * `facing`. */
  faces: [number, number];
  /** Where the good is taken up and where it is set down. */
  ends: [End, End];
}

/** What a carrier whose loads change hands (`Town.hands`) is doing. */
const WALKING = 0;
/** At the pile it takes from with nothing there to take. */
const WAITING = 1;
/** Bending to the load, taking it up, and setting it down. */
const REACHING = 2;
const LIFTING = 3;
const LOWERING = 4;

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
  /** Where its loads change hands: which of the above it is at. */
  doing: number;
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
  /** Everybody carries what its way is for, one load as in the game, takes
   * it up from the pile it lies in and sets it down on the pile it is for
   * (`Town.hands`). Else every good is carried by somebody, so that each can
   * be looked at, and loads come and go at the doors. */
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
  /** Loads change hands as in the game: the carriers' rows say so, and the
   * piles are one smaller or larger for it. */
  hands: boolean;
  /** What is made where it is taken from and used up where it is brought,
   * so that the piles stay about as they were laid. */
  flows: Flow[];
  /** A pile has changed since `stepTown` was last asked: the buildings are
   * to be shown afresh. */
  changed: boolean;
  burning: Burning[];
}

/** One good in one pile of a building, kept near `level`: one more every
 * `every` seconds while it is under it (`dir` 1), or one fewer while over. */
interface Flow {
  b: BuildingSnap;
  pile: PileId;
  good: GoodId;
  level: number;
  dir: 1 | -1;
  every: number;
  due: number;
}

/**
 * How many times longer than the game's a load takes to change hands in a
 * town whose people walk and do not run: the view is to be told the same
 * (`MatchViewInit.unhurried`).
 */
export const UNHURRIED = 3;
/** The tick every row of a town is published as. */
export const TOWN_TICK = 1;
const TICK = TICK_MS / 1000;

const GOODS_OF: Readonly<Record<number, 'outputs' | 'inputs' | 'stock'>> = {
  [Pile.outputs]: 'outputs',
  [Pile.inputs]: 'inputs',
  [Pile.stock]: 'stock',
};

function inPile(b: BuildingSnap, pile: PileId, good: GoodId): number {
  return goodCount(b[GOODS_OF[pile]!], good);
}

function addToPile(
  town: Town,
  b: BuildingSnap,
  pile: PileId,
  good: GoodId,
  n: number,
): void {
  const key = GOODS_OF[pile]!;
  b[key] = {...b[key], [good]: Math.max(0, inPile(b, pile, good) + n)};
  town.changed = true;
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

/** The pile a building gives a good out of, and the one a good brought to
 * it joins: a store's shelves, else the stack at its door and what it has in
 * hand to work with. */
function pileAt(b: BuildingSnap, taken: boolean): PileId {
  if (buildingDef(b.type).store !== 'none') return Pile.stock;
  return taken ? Pile.outputs : Pile.inputs;
}

/** The way from `a`, where the good is taken up, to `b`. With `exact` it
 * ends in the middle of each door's tile, as the game's ways do: whoever
 * walks it is then drawn on to the pile. */
function routeBetween(
  map: GameMap,
  buildings: ReadonlyMap<number, BuildingSnap>,
  a: BuildingSnap,
  b: BuildingSnap,
  good: GoodId,
  exact: boolean,
): Route | null {
  const from = doorTile(footprintOf(a), a.facing);
  const to = doorTile(footprintOf(b), b.facing);
  const path = findPath(map, from.x, from.y, to.x, to.y);
  if (!path) return null;
  const tiles = [tileIdx(from.x, from.y, map.size), ...path];
  const places = tiles.map((i, n) => {
    const at = {x: (i % map.size) + 0.5, y: Math.floor(i / map.size) + 0.5};
    const end = n === 0 || n === tiles.length - 1;
    if (end && !exact) offWalls(at, buildings.values(), STOPPING);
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
  // To the right of the piece that ends at point `i`, or of the nearest.
  const right = (i: number): {x: number; y: number} => {
    const j = Math.max(1, Math.min(last, i));
    const dx = xs[j]! - xs[j - 1]!;
    const dy = ys[j]! - ys[j - 1]!;
    const d = Math.hypot(dx, dy) || 1;
    return {x: -dy / d, y: dx / d};
  };
  const rights = xs.map((_, i) => {
    const a = right(i);
    const b = right(i + 1);
    // The mitre of the two; no more than twice as far out, however sharp.
    const scale = 1 / Math.max(0.5, 1 + a.x * b.x + a.y * b.y);
    return {x: (a.x + b.x) * scale, y: (a.y + b.y) * scale};
  });
  return {
    xs,
    ys,
    rightXs: rights.map(r => r.x),
    rightYs: rights.map(r => r.y),
    at,
    length: at[last]!,
    good,
    faces: [face(a, xs[0]!, ys[0]!), face(b, xs[last]!, ys[last]!)],
    ends: [
      {b: a, pile: pileAt(a, true), x: from.x + 0.5, y: from.y + 0.5},
      {b, pile: pileAt(b, false), x: to.x + 0.5, y: to.y + 0.5},
    ],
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
  const hands = sensible;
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
    const other =
      (plan.other === undefined
        ? undefined
        : buildings.get(10_000 + plan.other)) ?? hq;
    const route = plan.brought
      ? routeBetween(map, buildings, other, b, good, hands)
      : routeBetween(map, buildings, b, other, good, hands);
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
      doing: WALKING,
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
      // One load, as in the game, where they are to change hands.
      count: horse
        ? unitDef(U.packHorse).carry
        : hands || loaded < 0.75
          ? 1
          : loaded < 0.92
            ? 2
            : 3,
      leading: horse,
    });
    // A pack horse is led: it comes behind whoever walks the route.
    if (horse) add({kind: U.packHorse, ledBy: units.at(-1)!});
  }
  const burning: Burning[] = [];
  for (const b of mine) {
    const seconds = planOf.get(b)!.burn;
    if (seconds === undefined) continue;
    // As the sim's: only one built, in order and with its burner.
    if (b.state !== State.built || b.status !== Status.ok || !b.staffed) {
      continue;
    }
    // One laid at nothing begins as any other, with its inputs.
    const t = b.progress01 > 0 ? b.progress01 * seconds : null;
    burning.push({b, seconds, t});
  }
  // What a burn makes is made by it, not by a flow.
  const flows = (hands ? flowsOf(routes, units) : []).filter(
    f =>
      f.dir < 0 ||
      !burning.some(
        k =>
          k.b === f.b &&
          f.pile === Pile.outputs &&
          goodCount(recipeOf(k.b).outputs, f.good) > 0,
      ),
  );
  // And what nobody carries off it, the ash, is used up slowly where it
  // lies, so that the pile stays about as it was laid.
  for (const k of burning) {
    for (const [good] of goodEntries(recipeOf(k.b).outputs)) {
      if (routes.some(r => r.ends[0].b === k.b && r.good === good)) continue;
      const level = inPile(k.b, Pile.outputs, good);
      const every = k.seconds;
      flows.push({
        b: k.b,
        pile: Pile.outputs,
        good,
        level,
        dir: -1,
        every,
        due: every,
      });
    }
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
    hands,
    flows,
    changed: false,
    burning,
  };
}

/** Seconds a load takes at each end of a way, about, for working out how
 * often one comes. */
const HANDLING = 4;

/**
 * What keeps the piles about as they were laid: at the end of each way where
 * its good is taken up, more of it is made, a little faster than it is
 * fetched and up to what lay there (or one load, where none did); and where
 * it is brought, it is used up as fast, down to what lay there.
 */
function flowsOf(routes: readonly Route[], units: readonly FakeUnit[]): Flow[] {
  const flows: Flow[] = [];
  for (const route of routes) {
    // Not a pack horse's leader, whose hands are empty: what the horse
    // carries is not taken from these piles (townCargo).
    const crew = units.filter(u => u.route === route && !u.leading);
    if (crew.length === 0) continue;
    // Loads a second.
    const rate = crew.reduce(
      (n, u) => n + u.count / ((2 * route.length) / u.speed + 2 * HANDLING),
      0,
    );
    const most = Math.max(...crew.map(u => u.count));
    const every = 0.8 / rate;
    const [from, to] = route.ends;
    flows.push(
      {
        b: from.b,
        pile: from.pile,
        good: route.good,
        level: Math.max(most, inPile(from.b, from.pile, route.good)),
        dir: 1,
        every,
        due: every / 2,
      },
      {
        b: to.b,
        pile: to.pile,
        good: route.good,
        level: inPile(to.b, to.pile, route.good),
        dir: -1,
        every,
        due: every,
      },
    );
  }
  return flows;
}

/** Whether it has its load: out with it, and from when its hands close on
 * it until they open. */
function loaded(u: FakeUnit, route: Route): boolean {
  if (u.doing === WALKING) return u.s < route.length;
  return u.doing === LIFTING || u.doing === LOWERING;
}

/** The end of its way it is at, or bound for. */
function endOf(u: FakeUnit, route: Route): End {
  return route.ends[loaded(u, route) && u.doing !== LIFTING ? 1 : 0];
}

/** Whether anybody has its hands on a pile, or is about to: it is left as
 * it is meanwhile, so that what they bend to stays where it lies. */
function inHand(town: Town, b: BuildingSnap, pile: PileId): boolean {
  return town.units.some(u => {
    if (!u.route || u.leading || u.doing === WAITING) return false;
    const end = endOf(u, u.route);
    if (end.b !== b || end.pile !== pile) return false;
    return u.doing >= REACHING || Math.hypot(end.x - u.x, end.y - u.y) < 1;
  });
}

function flow(town: Town, dt: number): void {
  for (const f of town.flows) {
    f.due -= dt;
    if (f.due > 0) continue;
    const here = inPile(f.b, f.pile, f.good);
    if (f.dir > 0 ? here >= f.level : here <= f.level) continue;
    if (inHand(town, f.b, f.pile)) continue;
    addToPile(town, f.b, f.pile, f.good, f.dir);
    f.due = f.every;
  }
}

function recipeOf(b: BuildingSnap): RecipeDef {
  return buildingDef(b.type).recipes[0]!;
}

/** As the sim burns: the inputs taken as a burn begins, the outputs given
 * and the progress gone back to nothing in the step it ends, so that each
 * is a change of its own. */
function burn(town: Town, dt: number): void {
  for (const k of town.burning) {
    const {b} = k;
    const {inputs, outputs} = recipeOf(b);
    if (k.t === null) {
      const short = goodEntries(inputs).some(
        ([good, n]) => inPile(b, Pile.inputs, good) < n,
      );
      if (short) continue;
      for (const [good, n] of goodEntries(inputs)) {
        addToPile(town, b, Pile.inputs, good, -n);
      }
      k.t = 0;
      continue;
    }
    k.t += dt;
    if (k.t >= k.seconds) {
      for (const [good, n] of goodEntries(outputs)) {
        addToPile(town, b, Pile.outputs, good, n);
      }
      b.progress01 = 0;
      k.t = null;
      continue;
    }
    // Told in fortieths, as the snapshot tells it.
    const told = Math.floor((k.t / k.seconds) * 40) / 40;
    if (told !== b.progress01) {
      b.progress01 = told;
      town.changed = true;
    }
  }
}

/** The way to a place and how far, as a row tells it (protocol/snapshot.ts). */
function lookAt(
  u: FakeUnit,
  x: number,
  y: number,
): {facing: number; targetDist: number} {
  const dx = x - u.x;
  const dy = y - u.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return {facing: 0, targetDist: 0};
  return {
    facing: Math.round((Math.atan2(dx, dy) / (2 * Math.PI)) * 256) & 255,
    targetDist: Math.max(1, Math.min(255, Math.round(dist * 8))),
  };
}

/** Where somebody `s` along its way and back is, a little to the side of it
 * between its ends so that two-way traffic passes: round a bend on that
 * side, not across it. */
function onWay(u: FakeUnit, route: Route, aside: number): void {
  const back = u.s >= route.length;
  const s = back ? route.length * 2 - u.s : u.s;
  let i = 1;
  while (i < route.at.length - 1 && route.at[i]! < s) i++;
  const a = route.at[i - 1]!;
  const f = (s - a) / Math.max(1e-6, route.at[i]! - a);
  const between = (at: readonly number[]): number =>
    at[i - 1]! + (at[i]! - at[i - 1]!) * f;
  // Out on one side and home on the other; at the ends, each stops at a
  // place of its own.
  const out = Math.min(1, Math.min(s, route.length - s) / 1.2);
  // It stops on the side it came along, so that it does not cross over
  // on the way in; it crosses as it turns round to leave.
  const side = back ? -1 : 1;
  const arriving = s > route.length / 2 !== back;
  const off = side * (u.lane * out + (arriving ? 1 : -1) * aside * (1 - out));
  u.x = between(route.xs) + between(route.rightXs) * off;
  u.y = between(route.ys) + between(route.rightYs) * off;
}

/**
 * One whose loads change hands, `dt` seconds on: it walks to the door's
 * tile, as the game's carriers do, and what its row says of its hands and
 * of the pile is what the game's would, each a few times as long
 * (UNHURRIED). The piles are one smaller or larger as its hands close or
 * open.
 */
function haul(
  town: Town,
  u: FakeUnit,
  route: Route,
  dt: number,
): Pick<
  UnitRow,
  'action' | 'carryCount' | 'facing' | 'targetDist' | 'flags'
> & {
  carryGood: GoodId;
} {
  const [from, to] = route.ends;
  const good = route.good;
  const times = handlingOf(good);
  const slow = TICK * UNHURRIED;
  if (u.doing === WALKING) {
    const end = u.s < route.length ? route.length : route.length * 2;
    u.s += u.speed * dt;
    if (u.s >= end) {
      u.s = end % (route.length * 2);
      const there = end === route.length;
      u.doing = there ? LOWERING : WAITING;
      u.wait = there ? lowering(u.owner, false, good, TOWN_TICK) * slow : 0;
    }
    onWay(u, route, 0);
  }
  if (u.doing === WAITING) {
    // Not for what another already bends to.
    let taken = 0;
    for (const o of town.units) {
      if (o.doing !== REACHING || o.route?.good !== good) continue;
      const theirs = o.route.ends[0];
      if (theirs.b === from.b && theirs.pile === from.pile) taken += o.count;
    }
    // The last of a kind is left where others lie beside it: a column
    // fewer moves over all of them (piles.ts), as only a burn refills it.
    const pile = from.b[GOODS_OF[from.pile]!] ?? {};
    const keep = goodEntries(pile).filter(([, n]) => n > 0).length > 1 ? 1 : 0;
    if (inPile(from.b, from.pile, good) - taken - keep >= u.count) {
      u.doing = REACHING;
      u.wait = times.reach * slow;
    }
  } else if (u.doing !== WALKING) {
    u.wait -= dt;
    if (u.wait <= 0 && u.doing === REACHING) {
      addToPile(town, from.b, from.pile, good, -u.count);
      u.doing = LIFTING;
      u.wait += times.lift * slow;
    } else if (u.wait <= 0) {
      if (u.doing === LOWERING) addToPile(town, to.b, to.pile, good, u.count);
      u.doing = WALKING;
    }
  }
  const end = endOf(u, route);
  const handling = u.doing >= REACHING;
  const near =
    Math.abs(end.x - u.x) <= PILE_APPROACH &&
    Math.abs(end.y - u.y) <= PILE_APPROACH;
  const pile = handling || near ? end.pile : Pile.none;
  return {
    action:
      u.doing === WALKING
        ? Action.walk
        : u.doing === WAITING
          ? Action.idle
          : u.doing === LOWERING
            ? Action.putDown
            : Action.pickUp,
    // What it is sent for says how it carries, before it has it and while
    // it waits for it.
    carryGood: good,
    carryCount: loaded(u, route) ? u.count : 0,
    ...(pile === Pile.none
      ? {facing: 0, targetDist: 0}
      : lookAt(u, end.x, end.y)),
    flags: pileFlags(pile),
  };
}

/** Walk the town on by `dt` seconds and describe it as the sim would. */
export function stepTown(town: Town, dt: number): UnitRow[] {
  flow(town, dt);
  burn(town, dt);
  return town.units.map(u => {
    let action: number = Action.idle;
    let good = u.good;
    let count = u.count;
    let facing = 0;
    let targetDist = 0;
    let flags = 0;
    const route = u.route;
    // A pack horse's leader takes nothing up himself: he walks his round
    // and stands at its doors, as below.
    if (route && town.hands && !u.leading) {
      const row = haul(town, u, route, dt);
      action = row.action;
      good = row.carryGood;
      count = row.carryCount;
      facing = row.facing;
      targetDist = row.targetDist;
      flags = row.flags;
    } else if (route && u.wait > 0) {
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
      onWay(u, route, u.aside);
      action = Action.walk;
      // Out loaded, home empty-handed.
      if (u.s >= route.length) {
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
      secondGood: NO_GOOD,
      secondCount: 0,
      rank: 0,
      ammo: 0,
      facing,
      targetDist,
      flags,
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

/** Somebody standing about at a place in tiles, facing the camera: for a
 * picture that wants a kind of unit to look at (areas/docs/scene.ts). */
export function standAt(
  town: Town,
  kind: UnitTypeId,
  x: number,
  y: number,
): void {
  town.units.push({
    id: town.units.reduce((top, u) => Math.max(top, u.id), 0) + 1,
    kind,
    owner: 0,
    role: 'idler',
    route: null,
    s: 0,
    speed: 0,
    wait: 0,
    doing: WALKING,
    aside: 0,
    x,
    y,
    lane: 0,
    good: NO_GOOD,
    count: 0,
  });
}
