/**
 * Whole-map edits: copying one seat's share of the ground onto the others,
 * changing the number of seats, and shaping heights as the generator does.
 * Each changes the live arrays in place and returns the tiles it changed.
 */
import {recomputeTileBlocked, type StartSpot} from '../sim/map.ts';
import {shapeHeights} from '../sim/mapGen.ts';
import {defaultStarts, type EditorMapState} from './editorMap.ts';
import {foldBasis, moveStart, rotatePoint, rotateStart} from './symmetry.ts';

const GRIDS = ['terrain', 'sea', 'node', 'nodeAmt', 'height'] as const;

function snapshot(state: EditorMapState) {
  const {map} = state;
  return {
    terrain: map.terrain.slice(),
    sea: map.sea.slice(),
    node: map.node.slice(),
    nodeAmt: map.nodeAmt.slice(),
    height: map.height.slice(),
  };
}

/** The tiles that are not as `before` had them, with walkability redone. */
function changedSince(
  state: EditorMapState,
  before: ReturnType<typeof snapshot>,
): number[] {
  const {map} = state;
  const out: number[] = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (GRIDS.some(g => map[g][i] !== before[g][i])) {
      recomputeTileBlocked(map, i);
      out.push(i);
    }
  }
  return out;
}

/**
 * Which turn of `seat`'s share a point lies in: 0 for its own. The shares
 * are the equal wedges about the map's middle, each centred on a start. A
 * point on the line between two goes to the one it is anticlockwise of,
 * which stays true after any turn.
 */
export function wedgeOf(
  x: number,
  y: number,
  size: number,
  start: StartSpot,
  folds: number,
): number {
  const mid = size / 2;
  const home = Math.atan2(start.y + 1.5 - mid, start.x + 1.5 - mid);
  const turns = (Math.atan2(y - mid, x - mid) - home) / ((2 * Math.PI) / folds);
  const k = Math.floor(turns + 0.5 + 1e-9);
  return ((k % folds) + folds) % folds;
}

/**
 * Make the map symmetric: seat `seat`'s wedge of the ground is copied, turned,
 * onto the other seats', and their starts follow. Exact for two and four
 * seats; a third of a turn does not fit the square grid, so three come close.
 */
export function copyToAllSeats(state: EditorMapState, seat: number): number[] {
  const {map, players} = state;
  const source = state.starts[seat];
  if (players < 2 || !source) return [];
  const {size} = map;
  const before = snapshot(state);
  const basis = foldBasis(players);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = wedgeOf(x + 0.5, y + 0.5, size, source, players);
      if (k === 0) continue;
      const back = basis[(players - k) % players]!;
      const from = rotatePoint(x + 0.5, y + 0.5, size, back);
      const fx = Math.floor(from.x);
      const fy = Math.floor(from.y);
      // A third of a turn takes some corners off the grid: they stay.
      if (fx < 0 || fy < 0 || fx >= size || fy >= size) continue;
      const to = y * size + x;
      const at = fy * size + fx;
      for (const g of GRIDS) map[g][to] = before[g][at]!;
    }
  }
  state.starts = moveStart(state.starts, seat, source, size, players);
  return changedSince(state, before);
}

/** The order seats take the turns in: four go corner, opposite, then the
 * other two, as on a generated map. */
const SEAT_TURNS: Readonly<Record<number, readonly number[]>> = {
  2: [0, 1],
  3: [0, 1, 2],
  4: [0, 2, 1, 3],
};

/** Change how many seats the map has. Seat 1 stays where it is and the others
 * start at its turns; where those would crowd it, all go to the usual spots. */
export function setSeats(state: EditorMapState, players: number): void {
  const n = Math.max(1, Math.min(4, players | 0));
  if (n === state.players) return;
  const first = state.starts[0]!;
  let starts = [{...first}];
  if (n > 1) {
    starts = SEAT_TURNS[n]!.map(turn =>
      rotateStart(first, state.map.size, turn, n),
    );
    const crowded = starts.some((a, i) =>
      starts.some(
        (b, j) =>
          i < j && Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 8,
      ),
    );
    if (crowded) starts = defaultStarts(state.map, n);
  }
  state.players = n;
  state.starts = starts;
}

/**
 * Heights from the painted ground, as the generator makes them but for the
 * unevenness of its hills: level lowland, gentle hills, steep mountains and
 * shelving water. It replaces whatever was sculpted.
 */
export function shapeToTerrain(state: EditorMapState): number[] {
  const before = snapshot(state);
  shapeHeights(state.map);
  return changedSince(state, before);
}
