import {inBounds, tileIdx, tileX, tileY} from '../../shared/grid.ts';
import {hash2} from '../../shared/math.ts';
import {unitDef} from '../defs/units.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import {findPath} from '../path.ts';
import {isDead, type Unit, type World} from '../world.ts';
import {strideOf} from './movement.ts';
import {orderState, peekOrders} from './ordersState.ts';
import {atPeace} from './peace.ts';

/**
 * Soldiers take up room; civilians do not.
 *
 * An army cannot stand on one tile. Every soldier on the map holds every
 * other off at arm's length, so a squad that converges on one target fans
 * out into a ring around it instead of piling onto the first point within
 * reach. Civilians are exempt both ways: a carrier walks through a parade
 * and a parade walks through a carrier, because the economy's errands must
 * never jam behind a crowd.
 *
 * It is a soft push rather than a hard block. Tiles are not claimed: two
 * soldiers closer than SEPARATION are moved the shortfall apart. Who moves
 * follows the Warcraft rule: a soldier standing its ground is not budged by
 * one walking into it; the walker is held back and turned aside, so it goes
 * round (see deflect). Two walkers, or two standers, split the difference.
 *
 * The one hard edge is the enemy's line. Against a standing ENEMY the hold
 * is absolute: a walker is put back outside arm's length however far its
 * stride carried it in (see holdOff), so a rank standing its ground is a
 * wall the soldiers behind it are actually behind. A lord and its vassal
 * count as one side here (peace.ts). Within a side the push
 * stays soft and capped, so allies always squeeze past each other in the end
 * and an army can never wedge itself in its own doorway. Hard occupancy on a
 * tile grid is the classic way to deadlock a column, and it needs the
 * pathfinder to know where everyone stands this tick. Pushing needs neither.
 *
 * It runs after walking and before fighting (the start of the combat step,
 * on where the last tick's walk left everybody), so combat reads the
 * positions everybody will be seen at. Pushes are computed from one set of
 * positions and applied together, so the result does not depend on who was
 * looked at first; the pair order is fixed, by x then id, so the arithmetic
 * is bit-identical run to run. Carried over from the old game, where it was
 * tuned.
 *
 * Two riders keep a horse's width apart (MOUNTED_SEPARATION), for or against,
 * and no push leaves a soldier's middle nearer the water than half a body
 * (see nudge).
 *
 * Returns who was held off by a standing enemy: the walker's id to the id of
 * the enemy it is pressed against, for combat to turn it on that one.
 */
export function separate(world: World): Map<number, number> {
  const bodies: Unit[] = [];
  for (const u of world.units.values()) {
    if (!isDead(u) && !u.inside && unitDef(u.kind).soldier) bodies.push(u);
  }
  const heldBy = new Map<number, number>();
  const n = bodies.length;
  if (n < 2) {
    if (n === 1) forget(world, bodies[0]!);
    return heldBy;
  }
  // Sort-and-sweep along x: a pair further apart in x alone than
  // SEPARATION cannot be within it, so the inner loop stops at the first
  // such neighbor. Ties broken by id so the order is a function of the
  // world, never of Map insertion history.
  bodies.sort((a, b) => a.x - b.x || a.id - b.id);
  if (pushX.length < n) {
    pushX = new Float64Array(n * 2);
    pushY = new Float64Array(n * 2);
    headX = new Float64Array(n * 2);
    headY = new Float64Array(n * 2);
    moving = new Uint8Array(n * 2);
  } else {
    pushX.fill(0, 0, n);
    pushY.fill(0, 0, n);
  }
  const size = world.map.size;
  gridSize = size;
  for (let i = 0; i < n; i++) {
    const u = bodies[i]!;
    headX[i] = 0;
    headY[i] = 0;
    moving[i] = 0;
    if (u.pathIdx >= u.path.length) continue;
    moving[i] = 1;
    const wp = u.path[u.pathIdx]!;
    const dx = tileX(wp, size) + 0.5 - u.x;
    const dy = tileY(wp, size) + 0.5 - u.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0) {
      headX[i] = dx / d;
      headY[i] = dy / d;
    }
  }

  for (let i = 0; i < n; i++) {
    const a = bodies[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = bodies[j]!;
      const dx = b.x - a.x;
      if (dx >= MOUNTED_SEPARATION) break;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const room = roomBetween(a, b);
      if (d2 >= room * room) continue;
      // The line from a to b, and how far short of SEPARATION they stand.
      let nx: number;
      let ny: number;
      let short: number;
      if (d2 === 0) {
        // Exactly stacked — fresh recruits at the same door, or a stack an
        // earlier build saved. There is no line between them to push along,
        // so pick one from the pair's ids (a is the lower id, by the sort):
        // stable across ticks, so the two keep parting the same way
        // instead of dithering.
        const k = ((hash2(a.id, b.id) * STACK_DIRS.length) | 0) & ~1;
        nx = STACK_DIRS[k]!;
        ny = STACK_DIRS[k + 1]!;
        short = room;
      } else {
        const d = Math.sqrt(d2); // IEEE-exact, unlike hypot (see math.ts)
        nx = dx / d;
        ny = dy / d;
        short = room - d;
      }
      // Who gives way. A man standing his ground is not moved by a man
      // walking into him — the walker goes round, the way a column parts
      // around a sentry rather than carrying him off with it. Two walkers,
      // or two standers, split the difference.
      const aMoving = moving[i]!;
      const bMoving = moving[j]!;
      // A walker against a standing enemy is holdOff's, below: no soft
      // push at all, so the two cannot add up to a shove past the line.
      if (aMoving !== bMoving && !atPeace(world, a.owner, b.owner)) continue;
      const wa = aMoving === bMoving ? 0.5 : aMoving ? 1 : 0;
      const wb = 1 - wa;
      if (wa > 0) {
        deflect(-nx, -ny, i, a.id, b.id);
        pushX[i] = pushX[i]! + defX * short * wa;
        pushY[i] = pushY[i]! + defY * short * wa;
      }
      if (wb > 0) {
        deflect(nx, ny, j, b.id, a.id);
        pushX[j] = pushX[j]! + defX * short * wb;
        pushY[j] = pushY[j]! + defY * short * wb;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    let px = pushX[i]!;
    let py = pushY[i]!;
    const u = bodies[i]!;
    // A man in a crowd is pushed by everyone around him. Uncapped, the
    // middle of a mob would be flung clear of it in a tick; capped, the
    // crowd squeezes outward at a walk, which is what a crowd does. A
    // walker's cap is also less than the step it takes: in rough ground, or
    // held to a slow squad's pace, a push as long as its step would hold it
    // short of its next waypoint for good.
    const cap = moving[i]!
      ? Math.min(MAX_PUSH, strideOf(world, u) * PUSH_OF_STRIDE)
      : MAX_PUSH;
    const m2 = px * px + py * py;
    if (m2 > cap * cap) {
      const s = cap / Math.sqrt(m2);
      px *= s;
      py *= s;
    }
    if (moving[i]!) holdOff(world, heldBy, bodies, i, px, py);
    else {
      holdX = px;
      holdY = py;
    }
    if (heldBy.has(u.id)) {
      const state = orderState(world, u);
      state.heldTicks++;
      if (state.heldTicks >= DETOUR_AFTER) {
        detour(world, u, bodies);
        state.heldTicks = 0; // the count starts over on the new route
      }
    } else forget(world, u);
    if (holdX === 0 && holdY === 0) continue;
    nudge(world, u, holdX, holdY);
  }
  return heldBy;
}

/** The count of ticks held is of ticks in a row. */
function forget(world: World, unit: Unit): void {
  const state = peekOrders(world, unit);
  if (state) state.heldTicks = 0;
}

/**
 * Round the wall, not through it. A walker the enemy's rank has held for
 * DETOUR_AFTER ticks running is not going to slide his way past — a rank
 * standing a tile apart wedges him in a gap he cannot fit through, his
 * stride and the hold cancelling exactly, for as long as the rank stands.
 * That is the deadlock this whole design exists to avoid, so he re-plans:
 * the same route to the same goal, with every standing enemy soldier's
 * tile taken as ground he cannot walk, which is what Warcraft's pathfinder
 * knows about everyone all the time. A rank a tile apart has no gap tile,
 * so the route goes round its end; a goal under an enemy, or a walker
 * boxed in, finds no route and keeps pressing — combat's fightTheWall has
 * him fight the man in front of him meanwhile.
 *
 * The tiles are marked on the shared blocked grid for the one search and
 * unmarked after, rather than teaching the pathfinder an occupancy layer:
 * this runs once per pinned walker per half second, not per step.
 */
function detour(world: World, u: Unit, bodies: readonly Unit[]): void {
  const {path} = u;
  if (u.pathIdx >= path.length) return;
  const goal = path[path.length - 1]!;
  const map = world.map;
  const size = map.size;
  const blocked = map.blocked;
  const marked: number[] = [];
  const unmark = (): void => {
    for (const t of marked) blocked[t] = 0;
  };
  for (let j = 0; j < bodies.length; j++) {
    const s = bodies[j]!;
    if (moving[j]! || atPeace(world, u.owner, s.owner)) continue;
    const tx = Math.floor(s.x);
    const ty = Math.floor(s.y);
    if (!inBounds(tx, ty, size)) continue;
    const t = tileIdx(tx, ty, size);
    if (!blocked[t]) {
      blocked[t] = 1;
      marked.push(t);
    }
  }
  // Search from the nearest tile nobody stands on. A wedged man is often
  // inside the wall's own tile column — a body of 0.6 reaches 0.1 past a
  // tile edge from the far side of the tile it stands on, and the corner of
  // a gap sits inside that — and a search that starts on a stander's tile
  // is already through the wall as far as the grid can see: it planned
  // straight on through the line, and he walked into it again.
  let sx = Math.floor(u.x);
  let sy = Math.floor(u.y);
  if (blocked[tileIdx(sx, sy, size)]) {
    let best = Infinity;
    const cx = sx;
    const cy = sy;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!inBounds(nx, ny, size) || blocked[tileIdx(nx, ny, size)]) {
          continue;
        }
        const ox = nx + 0.5 - u.x;
        const oy = ny + 0.5 - u.y;
        const d2 = ox * ox + oy * oy;
        if (d2 < best) {
          best = d2;
          sx = nx;
          sy = ny;
        }
      }
    }
    if (best === Infinity) {
      unmark();
      return; // boxed in on every side: keep pressing, and fighting
    }
  }
  const p = blocked[goal]
    ? null
    : findPath(map, sx, sy, tileX(goal, size), tileY(goal, size));
  unmark();
  if (p && p.length > 0) {
    u.path = p;
    u.pathIdx = 0;
  }
}

/**
 * The enemy's line, held. Starting from where the soft pushes leave walker
 * `i` (his position plus `px, py`), put him back outside SEPARATION of
 * every standing enemy near him, and write the total move to holdX/holdY.
 *
 * Not a push but a projection, and not capped: a stride of 0.08 into the
 * line is undone in full, every tick, so the line is a wall rather than
 * something a man grinds through at the speed difference. Several passes,
 * because being put outside one man can put you inside his neighbour — a
 * rank standing a tile apart leaves gaps of 0.4 between bodies of 0.6, and
 * a man in such a gap is inside both circles; the later passes settle him
 * back out in front, to within a hair (alternating projections converge
 * rather than land). The first pass also slides him along the line (the
 * same turn-aside as deflect, by his own lean, the ids deciding a dead-on
 * charge) so he works toward the end of it instead of standing pinned.
 *
 * Standers are read where they are now: the soft pass has not moved
 * anyone yet, and a stander is at most MAX_PUSH from where he will be
 * once it does, which the soft cap makes far too little to open a gap.
 * The sweep runs both ways from `i`, bounded by where the projection has
 * carried him so far rather than by where he started, with a body's margin.
 *
 * Every walker held is noted in heldBy, with the man he ends up against,
 * for combat, which runs next: a man walking at something behind the wall
 * fights the wall instead — that man in particular.
 * The result is written to holdX/holdY (a pair of numbers per soldier
 * per tick is an allocation).
 */
function holdOff(
  world: World,
  heldBy: Map<number, number>,
  bodies: readonly Unit[],
  i: number,
  px: number,
  py: number,
): void {
  const a = bodies[i]!;
  projX = a.x + px;
  projY = a.y + py;
  const n = bodies.length;
  const reach = MOUNTED_SEPARATION * 2;
  let holder = -1;
  for (let pass = 0; pass < HOLD_PASSES; pass++) {
    // Bounded by where the projection has carried him SO FAR, not where he
    // started: each pass can move him most of a body, and a sweep measured
    // from his old spot could stop short of a man he has since been pushed
    // up against. The array is sorted by x, so the distance grows
    // monotonically in each direction and the break stays sound.
    for (let j = i - 1; j >= 0 && projX - bodies[j]!.x < reach; j--)
      if (project(world, bodies, i, j, pass === 0)) holder = j;
    for (let j = i + 1; j < n && bodies[j]!.x - projX < reach; j++)
      if (project(world, bodies, i, j, pass === 0)) holder = j;
  }
  // The man he ends up against: the last one to put him back is the one
  // he is standing at when the passes settle.
  if (holder >= 0) heldBy.set(a.id, bodies[holder]!.id);
  holdX = projX - a.x;
  holdY = projY - a.y;
}

/**
 * One step of holdOff: if the running position projX/projY is inside
 * SEPARATION of man `other` and he is a standing enemy of `self`, move
 * it back out to the circle's edge. True when it was.
 */
function project(
  world: World,
  units: readonly Unit[],
  self: number,
  other: number,
  slide: boolean,
): boolean {
  const b = units[other]!;
  if (moving[other]! || atPeace(world, units[self]!.owner, b.owner)) {
    return false;
  }
  const dx = projX - b.x;
  const dy = projY - b.y;
  const d2 = dx * dx + dy * dy;
  const room = roomBetween(units[self]!, b);
  if (d2 >= room * room) return false;
  const selfId = units[self]!.id;
  let nx: number;
  let ny: number;
  let d: number;
  if (d2 === 0) {
    const k = ((hash2(selfId, b.id) * STACK_DIRS.length) | 0) & ~1;
    nx = STACK_DIRS[k]!;
    ny = STACK_DIRS[k + 1]!;
    d = 0;
  } else {
    d = Math.sqrt(d2);
    nx = dx / d;
    ny = dy / d;
  }
  projX = b.x + nx * room;
  projY = b.y + ny * room;
  if (slide) {
    // A waypoint under the man holding him off can never be consumed —
    // movement wants him within a stride of its center, and he is kept a
    // body away from it — so he aims past it at the one beyond. A route
    // whose END is under an enemy ends here: movement sees the cursor
    // past the last waypoint and finishes the walk where he stands, which
    // is beside the man he was sent at. Without this a knight ordered
    // through a lone bandit circled him for as long as he had blood to.
    const u = units[self]!;
    if (u.pathIdx < u.path.length) {
      const wp = u.path[u.pathIdx]!;
      const wx = tileX(wp, gridSize) + 0.5 - b.x;
      const wy = tileY(wp, gridSize) + 0.5 - b.y;
      if (wx * wx + wy * wy < room * room) u.pathIdx++;
    }
    // Slide along the line by as much as he was put back, on the side he
    // leans to — see deflect for why a walker needs somewhere to go.
    const hx = headX[self]!;
    const hy = headY[self]!;
    if (hx * nx + hy * ny < 0) {
      let tx = -ny;
      let ty = nx;
      const lean = tx * hx + ty * hy;
      if (lean < 0 || (lean === 0 && hash2(selfId, b.id) < 0.5)) {
        tx = -tx;
        ty = -ty;
      }
      projX += tx * (room - d);
      projY += ty * (room - d);
    }
  }
  return true;
}
let holdX = 0;
let holdY = 0;
let projX = 0;
let projY = 0;
/** The map's grid side, for reading a waypoint's tile back to a center. */
let gridSize = 0;

/** How long a walker is held at an enemy's rank before he goes round it
 * (see detour): half a second, long enough that a lone man in the road is
 * simply slid past (that takes a second and never pins) and short enough
 * that a wedged man reads as re-thinking rather than stuck. */
const DETOUR_AFTER = 10;

/** Projection rounds per held walker (see holdOff). The first pass's slides
 * can carry a man in a gap a tenth of a tile into both neighbours at once,
 * and each pass after settles him back out by about a fifth of what is left:
 * eight leave him within a millionth of a tile of both edges, for the price
 * of a few multiplies on the handful of men pinned at a wall. */
const HOLD_PASSES = 8;

/**
 * The direction man `i` is pushed, given `ax, ay` — the unit vector
 * away from the man he is too close to. Written to defX/defY rather than
 * returned: this runs per pair, and a pair of numbers is an allocation.
 *
 * A walker heading into someone is turned aside as well as held back. A
 * push straight back along his own stride only cancels part of it — he
 * would grind forward through the other man a fraction of a tile a tick,
 * and a column that bunched up on a trail (where everyone is on exactly one
 * line, so nothing ever pushes anyone sideways) would arrive as the stack
 * it left as. Bending the push halfway to the side gives the stride
 * somewhere to go: he slips past on the side he was already leaning to,
 * and a squad closing on one enemy down one trail fans out round it.
 * Straight on, with no lean at all, the side comes from the pair's ids.
 */
function deflect(
  ax: number,
  ay: number,
  i: number,
  selfId: number,
  otherId: number,
): void {
  const hx = headX[i]!;
  const hy = headY[i]!;
  if (hx * ax + hy * ay >= 0) {
    // Standing, or already walking away from him: pushed straight off.
    defX = ax;
    defY = ay;
    return;
  }
  let tx = -ay;
  let ty = ax;
  const lean = tx * hx + ty * hy;
  if (lean < 0 || (lean === 0 && hash2(selfId, otherId) < 0.5)) {
    tx = -tx;
    ty = -ty;
  }
  defX = (ax + tx) * Math.SQRT1_2;
  defY = (ay + ty) * Math.SQRT1_2;
}
let defX = 0;
let defY = 0;

/**
 * Move a man by a push, but never onto ground he could not walk to. A
 * push that would land in a wall, a building or the water is tried along
 * each axis alone — sliding along the obstacle rather than into it — and
 * dropped when neither is open. Pathing already keeps every unit off
 * blocked tiles; this keeps a shove from undoing that.
 *
 * Ground he could walk to has room for the man: a push never leaves his
 * middle closer to the water than HALF_BODY, since then part of him stands
 * over it. Walking keeps to the middles of tiles, so only a shove can put
 * him there — a crowd leaning on a man at the shore. One who is already
 * that close (a walk's line cuts a corner) may still be moved, as long as
 * the shove does not take him closer.
 */
function nudge(world: World, unit: Unit, px: number, py: number): void {
  const map = world.map;
  const x = unit.x;
  const y = unit.y;
  const gap = shoreGap(map, x, y);
  if (footing(map, x + px, y + py, gap)) {
    unit.x = x + px;
    unit.y = y + py;
  } else if (px !== 0 && footing(map, x + px, y, gap)) {
    unit.x = x + px;
  } else if (py !== 0 && footing(map, x, y + py, gap)) {
    unit.y = y + py;
  }
}

/** Whether a shove may land at (x, y): on open ground, and no nearer the
 * water than the man stands now (`gap`) unless that leaves him clear. */
function footing(
  map: World['map'],
  x: number,
  y: number,
  gap: number,
): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const size = map.size;
  if (!inBounds(tx, ty, size) || map.blocked[tileIdx(tx, ty, size)]) {
    return false;
  }
  const here = shoreGap(map, x, y);
  return here >= HALF_BODY || here >= gap;
}

/** How far (x, y) is from the nearest water tile, in tiles; Infinity when
 * no water is within the tiles around it. */
function shoreGap(map: World['map'], x: number, y: number): number {
  const size = map.size;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  let best = Infinity;
  for (let ny = ty - 1; ny <= ty + 1; ny++) {
    for (let nx = tx - 1; nx <= tx + 1; nx++) {
      if (!inBounds(nx, ny, size)) continue;
      if (map.terrain[tileIdx(nx, ny, size)] !== Terrain.water) continue;
      // The nearest point of that tile to him, and how far off it is.
      const cx = Math.max(nx, Math.min(x, nx + 1));
      const cy = Math.max(ny, Math.min(y, ny + 1));
      const d = Math.sqrt((cx - x) * (cx - x) + (cy - y) * (cy - y));
      if (d < best) best = d;
    }
  }
  return best;
}

/** Half a body, in tiles: a man stands no nearer the water than this, or
 * he stands partly over it. */
export const HALF_BODY = 0.15;

/**
 * How close two men in this pass may stand, center to center, in tiles. A
 * body is
 * about a third of a tile wide (the renderer's TARGET_HEIGHT scaled to a
 * shoulder), so this is a body and a gap: soldiers stand shoulder to
 * shoulder rather than inside one another, and a melee ring of a dozen
 * still fits inside a knight's 1.3-tile reach. Under 1, so the tiles a
 * formation order deals out — never closer than a tile apart — are left
 * exactly as dealt.
 */
export const SEPARATION = 0.6;

/** Two riders keep further apart: a horse is drawn over a tile long, and at
 * a man's spacing horses stand in one another. Whoever they ride for: a
 * horse is as wide against an enemy's as against its own, and riders strike
 * each other from RIDERS_REACH, which is more than this. A rider and a man
 * on foot keep to SEPARATION. */
export const MOUNTED_SEPARATION = 0.9;

function roomBetween(a: Unit, b: Unit): number {
  return unitDef(a.kind).mounted && unitDef(b.kind).mounted
    ? MOUNTED_SEPARATION
    : SEPARATION;
}

/**
 * The most a man is shoved per tick, in tiles, so that two men on one spot
 * take a few ticks to part rather than springing away from each other.
 */
const MAX_PUSH = 0.06;
/** And the most a walker is shoved, as a share of its own step: whatever the
 * ground, it gains on its next waypoint every tick. */
const PUSH_OF_STRIDE = 0.75;

/**
 * Eight unit directions for parting an exactly stacked pair, as x,y pairs
 * (so an index into it is rounded down to even before use). A table
 * because the sim may not call Math.sin/cos (see determinism.lint.test.ts):
 * those are engine-approximated, and these are the same bits everywhere.
 */
const STACK_DIRS: readonly number[] = [
  1,
  0,
  Math.SQRT1_2,
  Math.SQRT1_2,
  0,
  1,
  -Math.SQRT1_2,
  Math.SQRT1_2,
  -1,
  0,
  -Math.SQRT1_2,
  -Math.SQRT1_2,
  0,
  -1,
  Math.SQRT1_2,
  -Math.SQRT1_2,
];

/** Per-tick scratch, in sweep order: the push each body has coming,
 * whether he is walking, and which way. Grown on demand, never shrunk; the
 * sim ticks one world at a time (the same contract path.ts states for its
 * A* scratch). */
let pushX = new Float64Array(64);
let pushY = new Float64Array(64);
let headX = new Float64Array(64);
let headY = new Float64Array(64);
let moving = new Uint8Array(64);
