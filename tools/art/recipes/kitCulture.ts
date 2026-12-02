/**
 * Helpers shared by the temple, tea house, scribe house and castle town:
 * walls without the kit's code roof, and the pack's paper sliding doors.
 * Every helper returns plain parts.
 */
import {house, piece} from './kit.ts';
import type {HouseSpec} from './kit.ts';
import type {Part, Vec3} from './types.ts';

/** A storey's walls and posts, without the code roof the kit would add. */
export function walls(spec: Omit<HouseSpec, 'rise' | 'roof'>): Part[] {
  return house({...spec, rise: 1}).filter(part => !('roof' in part));
}

/** How wide each of the pack's sliding-door frames is; all are 3 m high. */
const FRAME_WIDTH = {
  SM_Bld_Sliding_Door_01: 3.75,
  SM_Bld_Sliding_Door_02: 7.5,
  SM_Bld_Sliding_Door_03: 3.75,
  SM_Bld_Sliding_Door_04: 2.5,
} as const;

export type ShojiFrame = keyof typeof FRAME_WIDTH;

/** The leaves that slide in each frame, and how far across each starts:
 * a leaf's pivot is its own left edge (`_Door_R`'s is its right). */
const LEAVES: Record<ShojiFrame, readonly (readonly [string, number])[]> = {
  SM_Bld_Sliding_Door_01: [['Door_01', 0.25]],
  SM_Bld_Sliding_Door_02: [
    ['Door_L', 0.28],
    ['Door_R', 0.72],
  ],
  SM_Bld_Sliding_Door_03: [['Door_01', 0.25]],
  SM_Bld_Sliding_Door_04: [['Door_01', 0.3]],
};

/**
 * A wall of paper doors: the pack's frame, its fixed paper, and its leaves
 * slid open. `at` is the frame's bottom left seen from outside, the frame
 * faces south before the turn and is stretched to `width` by `height`.
 * `open` moves each leaf that far along, out of the way.
 */
export function shoji(
  frame: ShojiFrame,
  at: Vec3,
  width: number,
  height: number,
  turn = 0,
  open = 0,
): Part[] {
  const scale: Vec3 = [width / FRAME_WIDTH[frame], height / 3, 1];
  const r = (turn * Math.PI) / 180;
  const along = (d: number, out: number): Vec3 => [
    at[0] + Math.cos(r) * d + Math.sin(r) * out,
    at[1],
    at[2] - Math.sin(r) * d + Math.cos(r) * out,
  ];
  const parts: Part[] = [piece(frame, at, turn, scale)];
  // The third frame is all leaf: it has no fixed paper of its own.
  if (frame !== 'SM_Bld_Sliding_Door_03')
    parts.push(piece(`${frame}_Glass`, at, turn, scale));
  for (const [leaf, share] of LEAVES[frame]) {
    const slide = leaf === 'Door_L' ? -open : open;
    const leafAt = along(width * share + slide, -0.08);
    parts.push(
      piece(`${frame}_${leaf}`, leafAt, turn, scale),
      piece(`${frame}_${leaf}_Glass`, leafAt, turn, scale),
    );
  }
  return parts;
}
