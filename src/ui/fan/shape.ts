/**
 * The build fan's geometry: a quarter circle about a hub in the screen's
 * lower left corner. The Build seal is on the hub, the categories are a ring
 * of blades round it, the open category's buildings a second ring, and the
 * blade under the pointer grows a head past its tip for what it says.
 *
 * Lengths are the fan's own units from the hub, x to the right and y down;
 * angles are degrees from straight up, clockwise, 0 to 90. Pure: a page
 * draws what this says (draw.ts), and a test can ask it anything.
 */

/** The fan's sweep, from the screen's left edge to its bottom edge. */
export const SWEEP = 90;
/** How far in from the corner the hub is, so that more of the seal shows. */
export const HUB = 8;
export const SEAL = 60;
/** The categories' ring: at rest, chosen, and joined to a head's thread. */
export const CAT_IN = 70;
export const CAT_OUT = 166;
export const CAT_CHOSEN = 172;
export const CAT_ICON = 126;
/** The thread that joins the chosen category to the lit blade. */
export const THREAD_IN = 176;
export const THREAD_OUT = 190;
/** The buildings' ring: where a blade starts and ends, where a locked one
 * ends, and where a head starts. */
export const BLADE_IN = 188;
export const TIP = 340;
export const LOCKED_TIP = 328;
export const NECK = TIP + 6;
/** Half the gap between two neighbours, kept parallel all the way out. */
export const GAP = 3;
/** How far a lit blade's edges and the chosen category's move outward,
 * parallel to themselves: the angles stay, so nothing shifts under the
 * pointer. */
export const GROW = 9;
export const CAT_GROW = 6;
/** An edge on a screen edge stops this far from the hub's axis: 6 from the
 * screen. */
export const EDGE = 6 - HUB;
/** How far a head that has shifted along the tips reaches down beside its
 * blade's neighbours. */
export const THREAD = 14;
/** Where a head's words start, past the neck, and what they keep clear at
 * its end. */
export const HEAD_PAD = 20;
export const HEAD_END = 22;
/** No blade is wider than this, however few a category has. */
const MAX_BLADE = SWEEP / 4;
/** What a head keeps clear of the screen's top and right edges. */
const SCREEN_PAD = 8;

const DEG = 180 / Math.PI;

export const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;

/** A point `r` out at angle `a`. */
export function point(r: number, a: number): [x: number, y: number] {
  return [r * Math.sin(a / DEG), -r * Math.cos(a / DEG)];
}

const fmt = ([x, y]: [number, number]): string =>
  `${x.toFixed(1)} ${y.toFixed(1)}`;

/** The same as path data. */
export const at = (r: number, a: number): string => fmt(point(r, a));

/** A point on the line parallel to the ray at `a`, `gap` to its `side`
 * (1 clockwise, -1 the other way). */
function beside(r: number, a: number, side: 1 | -1, gap: number): string {
  return at(r, a + side * Math.asin(gap / r) * DEG);
}

const onLeft = (a: number): boolean => a <= 0.01;
const onBottom = (a: number): boolean => a >= SWEEP - 0.01;
/** The gap an edge at `a` keeps: more where it lies on a screen edge. */
export const startGap = (a: number): number => (onLeft(a) ? EDGE : GAP);
export const endGap = (a: number): number => (onBottom(a) ? EDGE : GAP);

/** A ring's piece between two angles, each side `g` in from its ray. */
export function segment(
  r0: number,
  r1: number,
  a0: number,
  a1: number,
  g0 = startGap(a0),
  g1 = endGap(a1),
): string {
  return (
    `M${beside(r0, a0, 1, g0)}L${beside(r1, a0, 1, g0)}` +
    `A${r1} ${r1} 0 0 1 ${beside(r1, a1, -1, g1)}` +
    `L${beside(r0, a1, -1, g1)}A${r0} ${r0} 0 0 0 ${beside(r0, a0, 1, g0)}Z`
  );
}

/** The seal: a whole disc on the hub, in quarters (outline.ts flattens no
 * arc past a half turn). It may reach past the fan's box into the screen's
 * unsafe margin, under a notch, and the screen's own edge cuts it off. */
export const SEAL_PATH =
  `M${at(SEAL, 0)}` +
  [90, 180, 270, 360]
    .map(a => `A${SEAL} ${SEAL} 0 0 1 ${at(SEAL, a)}`)
    .join('') +
  'Z';

/** Where the seal's ink goes: the middle of what shows of it, with `left`
 * and `below` the screen the hub has beside it and under it. In the bare
 * corner that is up and to the right of the hub; a seal with room for its
 * whole disc has it on the hub. */
export function sealInk(left: number, below: number): [x: number, y: number] {
  const cut = (room: number): number =>
    clamp((SEAL - room) / (SEAL - HUB), 0, 1);
  return [18 * cut(left), 0 - 19.5 * cut(below)];
}

export interface Slot {
  /** The angles it lies between, and their middle. */
  a0: number;
  a1: number;
  mid: number;
}

const slot = (a0: number, a1: number): Slot => ({a0, a1, mid: (a0 + a1) / 2});

/** Where category `k` of `n` is. */
export function catSlot(k: number, n: number): Slot {
  return slot((k * SWEEP) / n, ((k + 1) * SWEEP) / n);
}

/**
 * Where a category's `n` buildings are: equal blades that fill the sweep,
 * or, where there are too few to fill it, lie about `mid`, the middle of
 * their category. A blade's place never depends on the pointer.
 */
export function bladeSlots(n: number, mid: number): Slot[] {
  const w = Math.min(SWEEP / Math.max(n, 1), MAX_BLADE);
  const start = clamp(mid - (n * w) / 2, 0, SWEEP - n * w);
  return Array.from({length: n}, (_, i) =>
    slot(start + i * w, start + (i + 1) * w),
  );
}

/** The fan's units on screen: `w` and `h` are what it may reach of the
 * screen, from the hub rightward and upward. */
export interface View {
  w: number;
  h: number;
}

export interface Head {
  /** Half its width, and its middle. */
  half: number;
  mid: number;
  /** How far out it ends. */
  end: number;
  /** The angles it may lie between, so that it stays on the screen. */
  lo: number;
  hi: number;
  /** The angles the head and its blade span together. */
  a0: number;
  a1: number;
}

/**
 * The head of the blade in `s`, for words `width` long, read outward along
 * its middle, and `height` tall across it. A blade nearly as wide as its
 * head lends the head its width, so that their sides are one line. It is
 * kept on the screen, sliding along the tips if it must.
 */
export function head(s: Slot, width: number, height: number, view: View): Head {
  const need = Math.asin((height / 2 + 14) / (NECK + HEAD_PAD)) * DEG;
  const base = Math.max(12, need);
  const own = (s.a1 - s.a0) / 2;
  const half = own >= 9 && own >= need && own < base ? own : base;
  const end = Math.ceil(NECK + HEAD_PAD + width + HEAD_END);
  const top = view.h - SCREEN_PAD;
  const right = view.w - SCREEN_PAD;
  const lo = end > top ? Math.acos(top / end) * DEG : 0;
  const hi = end > right ? Math.asin(right / end) * DEG : SWEEP;
  const mid = clamp(s.mid, lo + half, Math.max(lo + half, hi - half));
  return {
    half,
    mid,
    end,
    lo,
    hi,
    a0: Math.max(Math.min(mid - half, s.a0), lo),
    a1: Math.min(Math.max(mid + half, s.a1), hi),
  };
}

/** How far a head is from where it will rest, while it glides over from a
 * neighbour's: its two edges' angles and its end. */
export type Glide = readonly [a0: number, a1: number, end: number];
export const NO_GLIDE: Glide = [0, 0, 0];

/** The gaps a lit blade's own edges keep, grown by `lit` (0 to 1). */
export function litGaps(s: Slot, lit: number): [g0: number, g1: number] {
  return [
    onLeft(s.a0) ? EDGE : lerp(GAP, GAP - GROW, lit),
    onBottom(s.a1) ? EDGE : lerp(GAP, GAP - GROW, lit),
  ];
}

/**
 * A lit blade and its head as one outline. `lit` widens the blade and
 * `grown` (0 to 1) brings the head out of its tip.
 */
export function bladeWithHead(
  s: Slot,
  h: Head,
  lit: number,
  grown: number,
  glide: Glide = NO_GLIDE,
): string {
  const [g0, g1] = litGaps(s, lit);
  const end = lerp(NECK, h.end + glide[2], grown);
  const t0 = h.a0 + glide[0];
  const t1 = h.a1 + glide[1];
  const e0 = lerp(s.a0, t0, grown);
  const e1 = lerp(s.a1, t1, grown);
  // A head's edge that is its blade's edge too takes the blade's gap, so
  // that side is one straight line. A gliding head comes to that over its
  // last degree and a half, so that nothing jumps as it arrives.
  const f0 = clamp(Math.abs(glide[0]) / 1.5, 0, 1);
  const f1 = clamp(Math.abs(glide[1]) / 1.5, 0, 1);
  const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;
  const h0 = lerp(onLeft(h.a0) ? EDGE : same(h.a0, s.a0) ? g0 : GAP, GAP, f0);
  const h1 = lerp(onBottom(h.a1) ? EDGE : same(h.a1, s.a1) ? g1 : GAP, GAP, f1);
  // A head wholly to one side of its blade is joined to it by a thread.
  const n0 = NECK + (t0 > s.a1 - 1 ? THREAD * grown : 0);
  const n1 = NECK + (t1 < s.a0 + 1 ? THREAD * grown : 0);
  return (
    `M${beside(BLADE_IN, s.a0, 1, g0)}L${beside(n0, s.a0, 1, g0)}` +
    `A${n0} ${n0} 0 0 ${e0 < s.a0 ? 0 : 1} ${beside(n0, e0, 1, h0)}` +
    `L${beside(end, e0, 1, h0)}` +
    `A${end} ${end} 0 0 1 ${beside(end, e1, -1, h1)}` +
    `L${beside(n1, e1, -1, h1)}` +
    `A${n1} ${n1} 0 0 ${e1 > s.a1 ? 0 : 1} ${beside(n1, s.a1, -1, g1)}` +
    `L${beside(BLADE_IN, s.a1, -1, g1)}` +
    `A${BLADE_IN} ${BLADE_IN} 0 0 0 ${beside(BLADE_IN, s.a0, 1, g0)}Z`
  );
}

/** What of the fan is there to be pointed at. */
export interface Layout {
  open: boolean;
  /** How many categories, and which of them can be opened. */
  cats: readonly boolean[];
  /** The open category's blades, or none while they are folded away. */
  blades: readonly Slot[];
  /** No category is chosen, so no buildings are on their way either: not
   * the moment one category's fold away for another's. */
  bare?: boolean | undefined;
  /** Which of them are locked: those end sooner. */
  locked: readonly boolean[];
  /** The lit blade and its head, if a head is out. */
  lit?: {index: number; head: Head} | undefined;
}

export type Hit =
  | {kind: 'seal'}
  | {kind: 'cat'; index: number}
  | {kind: 'blade'; index: number};

/** How far out the seal and the categories' ring are pressed. */
const SEAL_REACH = 64;
const CAT_REACH = 178;

/** How far out a category answers: to its ring while buildings lie past
 * it or are coming, and across the buildings' whole ground while no
 * category is chosen, where a finger finds a wedge more than twice as wide
 * as the ring. */
const catReach = (l: Layout): number => (l.bare ? NECK : CAT_REACH);

/** The thread that joins a head wholly to one side of its blade to it
 * (`bladeWithHead`): the angles it runs between along the tips, or null
 * where the head stands on its blade. */
function bridge(l: Layout): [a0: number, a1: number] | null {
  const s = l.lit && l.blades[l.lit.index];
  if (!s) return null;
  const {a0, a1} = l.lit!.head;
  if (a1 < s.a0 + 1) return [a1, s.a1];
  if (a0 > s.a1 - 1) return [s.a0, a0];
  return null;
}

/**
 * What is at `x`, `y` from the hub (y up). The layout at rest decides, not
 * what is drawn: a blade that has grown under the pointer takes nothing
 * from its neighbours.
 */
export function hit(x: number, y: number, l: Layout): Hit | null {
  x = Math.max(0, x);
  y = Math.max(0, y);
  const r = Math.hypot(x, y);
  const a = Math.atan2(x, y) * DEG;
  if (r < SEAL_REACH) return {kind: 'seal'};
  if (!l.open) return null;
  if (r < catReach(l)) {
    const n = l.cats.length;
    const index = clamp(Math.floor((a * n) / SWEEP), 0, n - 1);
    return l.cats[index] ? {kind: 'cat', index} : null;
  }
  if (r <= NECK) {
    const index = l.blades.findIndex(s => a >= s.a0 && a <= s.a1);
    if (index >= 0 && r <= (l.locked[index] ? LOCKED_TIP + 6 : NECK)) {
      return {kind: 'blade', index};
    }
  }
  const lit = l.lit;
  if (!lit) return null;
  const {head} = lit;
  const span = bridge(l);
  const on =
    (r >= LOCKED_TIP && r <= head.end && a >= head.a0 && a <= head.a1) ||
    (span !== null && r <= NECK + THREAD && a >= span[0] && a <= span[1]);
  return on ? {kind: 'blade', index: lit.index} : null;
}

/** A ring's piece from `r0` to `r1`, whole to both rays. */
const band = (r0: number, r1: number, a0: number, a1: number): string =>
  `M${at(r0, a0)}L${at(r1, a0)}A${r1} ${r1} 0 0 1 ${at(r1, a1)}` +
  `L${at(r0, a1)}A${r0} ${r0} 0 0 0 ${at(r0, a0)}Z`;

/** A slice from the hub out to `r`. */
const slice = (r: number, a0: number, a1: number): string =>
  `M0 0L${at(r, a0)}A${r} ${r} 0 0 1 ${at(r, a1)}Z`;

/** Everything `hit` answers to, and no more, as one path for the pointer to
 * find: the map behind the rest of the corner is still the map's. The
 * corner's margin is the seal's, and so is its whole disc. */
export function reach(l: Layout): string {
  const r = l.open ? catReach(l) : SEAL_REACH;
  // Up the margin, round the ring, down to the margin under it, and back
  // the long way round the seal's disc.
  const k = Math.round(Math.sqrt(SEAL_REACH ** 2 - HUB ** 2) * 100) / 100;
  let d =
    `M${-HUB} ${-r}H0A${r} ${r} 0 0 1 ${r} 0V${HUB}H${k}` +
    `A${SEAL_REACH} ${SEAL_REACH} 0 1 1 ${-HUB} ${-k}Z`;
  if (!l.open) return d;
  l.blades.forEach((s, i) => {
    d += slice(l.locked[i] ? LOCKED_TIP + 6 : NECK, s.a0, s.a1);
  });
  // The head from where `hit` answers for it, not from the hub: beside its
  // blade the ground under it is the map's.
  if (l.lit) {
    const {end, a0, a1} = l.lit.head;
    d += band(LOCKED_TIP, end, a0, a1);
    // And the thread to a head that has slid aside, past the tips alone.
    const span = bridge(l);
    if (span) d += band(NECK, NECK + THREAD, span[0], span[1]);
  }
  return d;
}

/** How large the fan is drawn in a window of this size: whole, or as much
 * smaller as it takes for the blades to fit. */
export function fanScale(w: number, h: number): number {
  const room = TIP + 10;
  return Math.min(h < 540 ? 0.8 : 1, (h - 10) / room, (w - 10) / room);
}

/** Opening settles into place; closing starts at once and tails off. */
export const easeOpen = (p: number): number => 1 - (1 - clamp(p, 0, 1)) ** 3;
export const easeShut = (p: number): number => clamp(p, 0, 1) ** 2;
/** Where on the other curve the same drawn size is: a change of mind
 * part way keeps what is on screen and swaps the curve. */
export const swapCurve = (p: number, toShut: boolean): number =>
  toShut ? Math.sqrt(easeOpen(p)) : 1 - Math.cbrt(1 - easeShut(p));

/**
 * `v` a step of `dt` ms nearer `to`, at a speed that falls to nothing as it
 * arrives, and arrives: a distance of 1 takes `t` ms. Nothing creeps on
 * after the motion looks done.
 */
export function near(v: number, to: number, dt: number, t: number): number {
  const d = to - v;
  const q = Math.sqrt(Math.abs(d)) - dt / t;
  return q <= 0 ? to : to - Math.sign(d) * q * q;
}
