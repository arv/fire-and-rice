/**
 * The one building kit: plaster walls, timber posts and a gabled roof, plus
 * small helpers. Every helper returns plain parts, so a recipe stays data.
 */
import type {
  BlockPart,
  FlagPart,
  Part,
  PiecePart,
  RoofKind,
  Surface,
  Vec3,
} from './types.ts';

/** The pack's wall modules: 2.5 m wide and 3 m high, pivot bottom left. */
const WALL_WIDTH = 2.5;
const WALL_HEIGHT = 3;

const WALLS = {
  plain: 'SM_Bld_Wall_01',
  door: 'SM_Bld_Wall_Doorway_02',
  window: 'SM_Bld_Wall_Window_01',
  slats: 'SM_Bld_Wall_Window_08',
  lattice: 'SM_Bld_Wall_Window_07',
} as const;

export type WallKind = keyof typeof WALLS;

const POST = 'SM_Bld_Wall_Pillar_01';

export function piece(
  name: string,
  at: Vec3,
  turn = 0,
  scale: number | Vec3 = 1,
): PiecePart {
  return {piece: name, at, turn, scale};
}

export function block(
  shape: BlockPart['block'],
  surface: Surface,
  at: Vec3,
  size: Vec3,
  turn = 0,
): BlockPart {
  return {block: shape, surface, at, size, turn};
}

/**
 * The work of a trade: its anvil, kettle, tools and what it works on. Snow
 * lies on a building's roof and what else faces the sky, but not on these, or
 * the winter would bury the very things the worker handles.
 */
export function bare<T extends Part>(parts: readonly T[]): T[] {
  return parts.map(part =>
    'piece' in part || 'block' in part || 'fish' in part
      ? {...part, bare: true as const}
      : part,
  );
}

/** A round pole from one point to another, or a square one: a `box`. */
export function pole(
  from: Vec3,
  to: Vec3,
  thick: number,
  surface: Surface,
  shape: 'drum' | 'box' = 'drum',
): BlockPart {
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(dx, dy, dz);
  const degrees = 180 / Math.PI;
  return {
    ...block(
      shape,
      surface,
      from,
      [thick, length, thick],
      Math.atan2(dx, dz) * degrees,
    ),
    tilt: [Math.acos(dy / length) * degrees, 0],
  };
}

/**
 * A block that fills a room, so that a doorway or a gap in the walls shows
 * the dark and not the grass or the sky behind. The game leaves it out while
 * the building goes up, where the cut would show its black inside.
 */
export function darkRoom(at: Vec3, size: Vec3): BlockPart {
  return {...block('box', 'charred', at, size), darkRoom: true};
}

export function flag(x: number, z: number, height = 3.6, turn = 0): FlagPart {
  return {flag: true, at: [x, 0, z], height, turn};
}

export function post(
  x: number,
  z: number,
  height: number,
  y = 0,
  thick = 0.55,
): PiecePart {
  return piece(POST, [x, y, z], 0, [thick, height / WALL_HEIGHT, thick]);
}

export interface HouseSpec {
  /** Middle of the floor. */
  at: Vec3;
  /** Wall to wall: east to west, and north to south. */
  size: readonly [number, number];
  height: number;
  /** Wall modules per side, left to right seen from outside. An empty side
   * stays open, with only the corner posts. */
  front: readonly WallKind[];
  back: readonly WallKind[];
  left: readonly WallKind[];
  right: readonly WallKind[];
  roof?: RoofKind;
  rise: number;
  /** Roof overhang past the walls: along the ridge, and at the eaves. */
  eaves?: readonly [number, number];
  /** Which way the ridge runs. */
  ridge?: 'x' | 'z';
  gable?: string;
}

/** Walls, corner posts and a gabled roof. The door side is the front. */
export function house(spec: HouseSpec): Part[] {
  const [x, y, z] = spec.at;
  const [width, depth] = spec.size;
  const parts: Part[] = [];
  const run = (
    kinds: readonly WallKind[],
    start: readonly [number, number],
    turn: number,
    length: number,
  ): void => {
    const radians = (turn * Math.PI) / 180;
    const step = length / kinds.length;
    kinds.forEach((kind, i) => {
      parts.push(
        piece(
          WALLS[kind],
          [
            x + start[0] + Math.cos(radians) * step * i,
            y,
            z + start[1] - Math.sin(radians) * step * i,
          ],
          turn,
          [step / WALL_WIDTH, spec.height / WALL_HEIGHT, 1],
        ),
      );
    });
  };
  const w = width / 2;
  const d = depth / 2;
  run(spec.front, [-w, d], 0, width);
  run(spec.back, [w, -d], 180, width);
  run(spec.right, [w, d], 90, depth);
  run(spec.left, [-w, -d], -90, depth);
  for (const sx of [-w, w]) {
    for (const sz of [-d, d]) {
      parts.push(post(x + sx, z + sz, spec.height + 0.1, y));
    }
  }
  const sides = [spec.front, spec.back, spec.left, spec.right];
  if (sides.every(side => side.length > 0)) {
    // So a doorway shows a dark room and not the grass behind it.
    parts.push(
      darkRoom([x, y + 0.02, z], [width - 0.4, spec.height - 0.3, depth - 0.4]),
    );
  }
  const [along, over] = spec.eaves ?? [0.45, 0.55];
  const turned = spec.ridge === 'z';
  const length = (turned ? depth : width) + along * 2;
  const across = (turned ? width : depth) + over * 2;
  parts.push({
    roof: spec.roof ?? 'thatch',
    // The eaves hang a little below the wall tops.
    at: [x, y + spec.height - 0.25, z],
    turn: turned ? 90 : 0,
    size: [length, across, spec.rise],
    gable: spec.gable ?? 'MI_Wall_Planks_01',
  });
  return parts;
}

/** A wall of sharpened stakes from one point to another. */
export function palisade(
  from: readonly [number, number],
  to: readonly [number, number],
  height: number,
  thick = 0.34,
): BlockPart[] {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const count = Math.max(1, Math.round(Math.hypot(dx, dz) / (thick * 0.94)));
  const stakes: BlockPart[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const at = [from[0] + dx * t, from[1] + dz * t] as const;
    const high = height + ((i * 7) % 3) * 0.07;
    const surface = i % 3 === 0 ? 'earth' : 'wood';
    stakes.push(
      block('drum', surface, [at[0], 0, at[1]], [thick, high, thick]),
      block('point', surface, [at[0], high, at[1]], [thick, 0.3, thick]),
    );
  }
  return stakes;
}

/** A neat stack of logs lying east to west. */
export function logStack(
  x: number,
  z: number,
  length: number,
  rows: number,
  thick = 0.28,
  turn = 0,
): BlockPart[] {
  const logs: BlockPart[] = [];
  const radians = (turn * Math.PI) / 180;
  for (let row = 0; row < rows; row++) {
    const count = rows - row + 1;
    for (let i = 0; i < count; i++) {
      const across = (i - (count - 1) / 2) * thick;
      // A drum stands on its base: tipping it over leaves the base at one
      // end, so start half a length to the side.
      const along = length / 2;
      logs.push({
        block: 'drum',
        surface: i % 2 === row % 2 ? 'wood' : 'earth',
        at: [
          x + Math.cos(radians) * along + Math.sin(radians) * across,
          thick / 2 + row * thick * 0.86,
          z - Math.sin(radians) * along + Math.cos(radians) * across,
        ],
        turn,
        tilt: [0, 90],
        size: [thick, length, thick],
      });
    }
  }
  return logs;
}
