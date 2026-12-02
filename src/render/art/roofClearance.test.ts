/**
 * No wall or post may come up through the roof over it. The designs that lay
 * their roofs from the pack's tile slope (`SM_Bld_Roof_01`, tools/art/recipes/
 * roofKit.ts) are checked on the assembled recipe: every top edge of a wall
 * module and every corner of a post that lies under a slope must be below that
 * slope's surface. (Seen on the castle: thin light strips across the tiles,
 * the top of the plaster and the ends of the posts, a few centimetres through.)
 */
import {describe, expect, it} from 'vitest';
import {BUILDING_RECIPES} from '../../../tools/art/recipes/buildings.ts';
import type {PiecePart} from '../../../tools/art/recipes/types.ts';

const SLOPE = 'SM_Bld_Roof_01';
/** The eave skirt carries on past the slope's foot and drops. */
const SKIRT = 'SM_Bld_Roof_Edge_01';
const SKIRT_RUN = 2.48;
const SKIRT_DROP = 0.45;
/** The slope: 2.5 m along the eave, 2.5 m up the slope, 2.12 m up. */
const SLOPE_RUN = 2.5;
const SLOPE_RISE = 2.12;
const WALL_HEIGHT = 3.01;
const WALL = /^SM_Bld_Wall_(\d\d|Window_|Doorway_|Pillar_)/;
/** How far under the surface a point must stay, in metres. */
const CLEAR = 0.02;

type Scale = readonly [number, number, number];

function scaleOf(part: PiecePart): Scale {
  const s = part.scale ?? 1;
  return typeof s === 'number' ? [s, s, s] : s;
}

/** A point of a piece, in its own units, as it lies in the building. */
function toWorld(part: PiecePart, x: number, y: number, z: number): number[] {
  const [sx, sy, sz] = scaleOf(part);
  const r = ((part.turn ?? 0) * Math.PI) / 180;
  const [lx, lz] = [x * sx, z * sz];
  return [
    part.at[0] + lx * Math.cos(r) + lz * Math.sin(r),
    part.at[1] + y * sy,
    part.at[2] - lx * Math.sin(r) + lz * Math.cos(r),
  ];
}

/** The height of one tile slope over a spot, or null outside it. */
function surface(part: PiecePart, x: number, z: number): number | null {
  const [sx, sy, sz] = scaleOf(part);
  const r = ((part.turn ?? 0) * Math.PI) / 180;
  const dx = x - part.at[0];
  const dz = z - part.at[2];
  const lx = (dx * Math.cos(r) - dz * Math.sin(r)) / sx;
  const lz = (dx * Math.sin(r) + dz * Math.cos(r)) / sz;
  const slack = 0.03;
  if (lx < -slack || lx > SLOPE_RUN + slack) return null;
  if (lz > slack || lz < -SLOPE_RUN - slack) return null;
  return part.at[1] + (-lz / SLOPE_RUN) * SLOPE_RISE * sy;
}

/** The height of an eave skirt over a spot, or null outside it. */
function skirt(part: PiecePart, x: number, z: number): number | null {
  const [sx, , sz] = scaleOf(part);
  const r = ((part.turn ?? 0) * Math.PI) / 180;
  const dx = x - part.at[0];
  const dz = z - part.at[2];
  const lx = (dx * Math.cos(r) - dz * Math.sin(r)) / sx;
  const lz = (dx * Math.sin(r) + dz * Math.cos(r)) / sz;
  if (lx < -0.03 || lx > SLOPE_RUN + 0.03) return null;
  if (lz < -0.03 || lz > SKIRT_RUN + 0.03) return null;
  return part.at[1] + 0.1 - SKIRT_DROP * lz * sz;
}

/** The top edge of a wall module or post, as points. */
function tops(part: PiecePart): number[][] {
  const points: number[][] = [];
  if (part.piece.includes('Pillar')) {
    for (const x of [-0.22, 0.22]) {
      for (const z of [-0.22, 0.22]) {
        points.push(toWorld(part, x, WALL_HEIGHT, z));
      }
    }
    return points;
  }
  for (const x of [0, 0.5, 1.25, 2, 2.5]) {
    points.push(toWorld(part, x, WALL_HEIGHT, 0));
  }
  return points;
}

describe('roofs and the walls under them', () => {
  for (const recipe of BUILDING_RECIPES) {
    const pieces = recipe.parts.filter(
      (part): part is PiecePart => 'piece' in part,
    );
    const slopes = pieces.filter(part => part.piece === SLOPE);
    const skirts = pieces.filter(part => part.piece === SKIRT);
    if (slopes.length === 0) continue;
    it(`${recipe.key}: nothing comes up through the tiles`, () => {
      const through: string[] = [];
      let checked = 0;
      for (const wall of pieces.filter(part => WALL.test(part.piece))) {
        for (const [x, y, z] of tops(wall)) {
          let roof = -Infinity;
          for (const slope of slopes) {
            const height = surface(slope, x!, z!);
            if (height !== null) roof = Math.max(roof, height);
          }
          for (const part of skirts) {
            const height = skirt(part, x!, z!);
            if (height !== null) roof = Math.max(roof, height);
          }
          if (roof === -Infinity) continue;
          checked++;
          if (y! > roof - CLEAR) {
            through.push(
              `${wall.piece} at ${x!.toFixed(2)},${z!.toFixed(2)}: wall ${y!.toFixed(2)} over roof ${roof.toFixed(2)}`,
            );
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
      expect(through).toEqual([]);
    });
  }
});
