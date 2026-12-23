/**
 * Euclidean distance via sqrt (correctly rounded per IEEE-754, unlike
 * Math.hypot) — lockstep clients on different JS engines must agree, and the
 * renderer must judge "in reach" by exactly the rule combat strikes by.
 */
export function exactDist(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** `t` in 0..1, eased at both ends. */
export function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 0 at `from` and before, 1 at `to` and past it, and eased between; `from`
 * may be the greater. */
export function smoothstep(from: number, to: number, x: number): number {
  return ease(Math.min(1, Math.max(0, (x - from) / (to - from))));
}

/** Smooth noise at a point: the values `at` gives the whole numbers round
 * it, blended. */
export function latticeNoise(
  x: number,
  y: number,
  at: (x: number, y: number) => number,
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const sx = ease(x - x0);
  const sy = ease(y - y0);
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * Deterministic 2D hash to a float in [0, 1). For stable *visual* jitter
 * (vertex tint, scatter placement) — not part of sim randomness.
 */
export function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
