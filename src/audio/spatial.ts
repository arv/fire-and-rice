/**
 * Where a sound is heard from. The listener is the middle of the view: what
 * is to its right sounds from the right, what is further off sounds softer,
 * what is well out of view is not heard, and from far up all of the work on
 * the ground is softer. Worked out from the view's four ground corners, so
 * the camera need tell nothing more, not even which way it looks.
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
  /** The screen's right on the ground, one tile long: east for a camera
   * that looks north. Its down is this turned a quarter clockwise. */
  right: Point;
}

/** How far `d` goes across the screen (to the right) and along it (down,
 * toward the camera), for a listener's `right`. */
export function onScreen(right: Point, d: Point): Point {
  return {
    x: d.x * right.x + d.y * right.y,
    y: d.y * right.x - d.x * right.y,
  };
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
  // Along the far and near edges, as the camera is turned.
  const top = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const bottom = Math.hypot(br.x - bl.x, br.y - bl.y);
  const along = {x: tr.x - tl.x + br.x - bl.x, y: tr.y - tl.y + br.y - bl.y};
  const long = Math.hypot(along.x, along.y);
  const right = {x: along.x / long, y: along.y / long};
  const deep = (a: Point, b: Point): number =>
    Math.abs(onScreen(right, {x: b.x - a.x, y: b.y - a.y}).y);
  return {
    x,
    y,
    halfWidth: (top + bottom) / 4,
    halfDepth: (deep(tl, bl) + deep(tr, br)) / 4,
    right,
  };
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
  const d = onScreen(listener.right, {
    x: at.x - listener.x,
    y: at.y - listener.y,
  });
  // 1 at the view's edge, along either axis.
  const across = Math.abs(d.x) / (listener.halfWidth + CARRY);
  const along = Math.abs(d.y) / (listener.halfDepth + CARRY);
  const far = Math.hypot(across, along);
  if (far >= 1) return null;
  return {
    gain: (1 - far * far) * heightGain(listener),
    pan: clamp(d.x / Math.max(1, listener.halfWidth), -1, 1) * MOST_PAN,
  };
}

/** For news from anywhere on the map: never silent, and leaning the way it
 * came from. */
export function lean(listener: Listener, at: Point): number {
  const across = onScreen(listener.right, {
    x: at.x - listener.x,
    y: at.y - listener.y,
  }).x;
  return clamp(across / (listener.halfWidth * 2 + 1), -1, 1) * 0.5;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
