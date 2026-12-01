/**
 * Where a sound is heard from. The listener is the middle of the view: what
 * is to its right sounds from the right, what is further off sounds softer,
 * what is well out of view is not heard, and from far up all of the work on
 * the ground is softer. Worked out from the view's four ground corners, so
 * the camera need tell nothing more.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Listener extends Point {
  /** Half the width of the ground in view, in tiles. */
  halfWidth: number;
  /** Half its depth, near edge to far. */
  halfDepth: number;
}

/** How far past the view's edge a sound still carries, in tiles. */
const CARRY = 5;
/** The most a sound leans to one side. */
const MOST_PAN = 0.75;

/** `corners` are viewApi.ts's: top left, top right, bottom right, bottom
 * left. Null if they do not make a view. */
export function listenerFrom(corners: readonly Point[]): Listener | null {
  const [tl, tr, br, bl] = corners;
  if (!tl || !tr || !br || !bl) return null;
  // Where the diagonals cross is the ground under the middle of the screen.
  const ax = br.x - tl.x;
  const ay = br.y - tl.y;
  const bx = bl.x - tr.x;
  const by = bl.y - tr.y;
  const cross = ax * by - ay * bx;
  if (Math.abs(cross) < 1e-6) return null;
  const t = ((tr.x - tl.x) * by - (tr.y - tl.y) * bx) / cross;
  const x = tl.x + ax * t;
  const y = tl.y + ay * t;
  const halfWidth = (Math.abs(tr.x - tl.x) + Math.abs(br.x - bl.x)) / 4;
  const halfDepth = (Math.abs(bl.y - tl.y) + Math.abs(br.y - tr.y)) / 4;
  return {x, y, halfWidth, halfDepth};
}

export interface Placed {
  /** 0 to 1. */
  gain: number;
  /** -1 left to 1 right. */
  pan: number;
}

/** How loud the ground is from this height: full close in, less far off. */
export function heightGain(listener: Listener): number {
  return clamp(1.2 - listener.halfWidth / 50, 0.5, 1);
}

/** How a sound at a spot is heard, or null if it is not. */
export function place(listener: Listener, at: Point): Placed | null {
  const dx = at.x - listener.x;
  const dy = at.y - listener.y;
  // 1 at the view's edge, along either axis.
  const across = Math.abs(dx) / (listener.halfWidth + CARRY);
  const along = Math.abs(dy) / (listener.halfDepth + CARRY);
  const far = Math.hypot(across, along);
  if (far >= 1) return null;
  return {
    gain: (1 - far * far) * heightGain(listener),
    pan: clamp(dx / Math.max(1, listener.halfWidth), -1, 1) * MOST_PAN,
  };
}

/** For news from anywhere on the map: never silent, and leaning the way it
 * came from. */
export function lean(listener: Listener, at: Point): number {
  return clamp((at.x - listener.x) / (listener.halfWidth * 2 + 1), -1, 1) * 0.5;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
