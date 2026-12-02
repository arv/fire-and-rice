/**
 * Helpers for the military buildings (watchtower, fort, stable), all laid
 * from the pack's own pieces. Every helper returns plain parts.
 */
import {piece} from './kit.ts';
import type {Part, PiecePart, Vec3} from './types.ts';

/** The pack's square timber post: 0.45 m thick, 3.01 m high, pivot at the
 * middle of its foot; and its short block post, 0.32 m thick and 1.52 m high,
 * of the same dark timber. */
const TIMBER = {piece: 'SM_Bld_Wall_Pillar_01', thick: 0.454, high: 3.012};
const BLOCK = {piece: 'SM_Bld_Wall_Block_Pillar_01', thick: 0.32, high: 1.518};

const DEGREES = 180 / Math.PI;

function timber(
  kind: typeof TIMBER,
  from: Vec3,
  to: Vec3,
  thick: number,
): PiecePart {
  const x = to[0] - from[0];
  const y = to[1] - from[1];
  const z = to[2] - from[2];
  const length = Math.hypot(x, y, z);
  const across = thick / kind.thick;
  return {
    piece: kind.piece,
    at: from,
    // The post stands on its foot: lay it along its own height.
    tilt: [Math.atan2(z, y) * DEGREES, -Math.asin(x / length) * DEGREES],
    scale: [across, length / kind.high, across],
  };
}

/**
 * One of the pack's square timbers from the middle of one end to the middle
 * of the other, at any slope: a leg, a tie, a brace or a beam.
 */
export function beam(from: Vec3, to: Vec3, thick: number): PiecePart {
  return timber(TIMBER, from, to, thick);
}

/**
 * The same, from the pack's block post. Use it for timbers under a tiled
 * roof: src/render/art/roofClearance.test.ts reads every wall post as
 * standing upright, so a post laid down under the tiles would fail it.
 */
export function rail(from: Vec3, to: Vec3, thick: number): PiecePart {
  return timber(BLOCK, from, to, thick);
}

/** A tall fire basket, burning. */
export function brazier(x: number, z: number, y = 0): Part[] {
  return [
    piece('SM_Prop_Brazier_01', [x, y, z]),
    piece('SM_Prop_Brazier_01_Insert_01', [x, y, z]),
  ];
}

/** A low fire bowl on three feet, burning, for a deck. */
export function fireBowl(x: number, z: number, y = 0): Part[] {
  return [
    piece('SM_Prop_Brazier_02', [x, y, z]),
    piece('SM_Prop_Brazier_02_Insert_01', [x, y, z]),
  ];
}

/**
 * A standing wooden mantlet, the shield men shelter behind. Its face is to
 * +z at `turn` 0.
 */
export function mantlet(x: number, z: number, turn = 0, scale = 1): Part {
  return piece('SM_Prop_Shield_01', [x, 0, z], turn, scale);
}

/** A row of crossed sharpened stakes, 2.5 m long, against horse and foot. */
export function stakes(x: number, z: number, turn = 0): Part {
  return piece('SM_Prop_Wall_Topper_01', [x, 0, z], turn);
}

/** The pack's weapon rack, 1.07 m wide, with a row of spears on its pegs.
 * Its face is to +z at `turn` 0. */
export function spearRack(x: number, z: number, turn = 0): Part[] {
  return [
    piece('SM_Prop_Rack_01', [x, 0, z], turn),
    piece('SM_Prop_Rack_01_Insert_05', [x, 0, z], turn),
  ];
}

/** A short stack of split firewood. */
export function firewood(x: number, z: number, turn = 0): Part {
  return piece('SM_Prop_Wood_01', [x, 0, z], turn);
}
