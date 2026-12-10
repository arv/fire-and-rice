/**
 * The hot path from worker to main thread: per-publish unit rows in a
 * SharedArrayBuffer, in rotating slots each guarded by a seqlock.
 *
 * The worker publishes once per 50 ms interval (after 0..N ticks, depending
 * on game speed). The renderer interpolates between the two newest publishes
 * on its own clock. A reader copies a slot and then checks that its sequence
 * word did not move; with 4 slots at 20 Hz a slot is rewritten only 200 ms
 * later, so retries all but never happen.
 *
 * Row layout version 2.
 */

/** Enough for four towns of 500 and their armies, twice over. */
export const MAX_UNITS = 4096;
export const SLOT_COUNT = 4;
export const PUBLISH_INTERVAL_MS = 50;

// Header (Int32 indices).
const H_PUBLISH_SEQ = 0; // publishes so far; slot = seq % SLOT_COUNT
const H_SLOT_SEQ0 = 1; // per-slot seqlock words [1..4]
const H_TICK = 5; // the sim tick as of the latest publish
const HEADER_INTS = 8;

/**
 * The byte columns of a row, in order. Writers store them into a typed array,
 * which wraps rather than saturates: whoever builds a row (snapshot.ts)
 * keeps each one in range.
 */
export const AUX_FIELDS = [
  'kind',
  'owner',
  'hpPct',
  'action',
  'order',
  'profession',
  'carryGood',
  'carryCount',
  'secondGood',
  'secondCount',
  'rank',
  'ammo',
  'facing',
  'targetDist',
  'flags',
] as const;
type AuxField = (typeof AUX_FIELDS)[number];
export const AUX_STRIDE = AUX_FIELDS.length;

/** One unit as published. Positions are in tiles; the rest are bytes except
 * `maxHp`, which takes two. */
export interface UnitRow {
  id: number;
  x: number;
  y: number;
  /** The unit's own full hit points (rank moves it off its type's). */
  maxHp: number;
  /** UnitTypeId. */
  kind: number;
  owner: number;
  /** Health as 0..255 of `maxHp`; never 0 while alive. */
  hpPct: number;
  /** UnitAction: what to animate. */
  action: number;
  /** UnitOrder: the standing order, for the command card. */
  order: number;
  /** ProfessionId. */
  profession: number;
  /** The GoodId on its back, or that it has been sent for, 0 for none; and
   * how many of it are in its hands, 0 until it has hold of them. */
  carryGood: number;
  carryCount: number;
  /** A second good it has with it, of another errand, and how many: 0 and 0
   * for none. Already in its hands: it is the first that changes hands. */
  secondGood: number;
  secondCount: number;
  rank: number;
  /** Gunpowder carried. */
  ammo: number;
  /** Which way to turn while working or fighting, 0..255 for a full turn,
   * and how far that point is in eighths of a tile. A targetDist of 0 means
   * there is nothing to face. For somebody taking a load up off the ground it
   * is where the load lies, and for somebody walking the last steps to a
   * pile (the flags say which) it is the door that pile is at. */
  facing: number;
  targetDist: number;
  /** FLAG_* bits, and the pile (`pileOf`). */
  flags: number;
}

/** Its ability is running (spear wall set, charging). */
export const FLAG_ABILITY = 1;
/** Its ability cannot be used again yet. */
export const FLAG_COOLING = 2;
/** Up on a watchtower's deck, at its bows: published at the middle of the
 * tower, for the view to stand on the deck. */
export const FLAG_ALOFT = 32;
/** Above those, the PileId of the pile it takes a load from or sets one down
 * on, while it does (`action` is pickUp or putDown) and while it is within a
 * few steps of it on its way there; 0 otherwise. */
const PILE_SHIFT = 2;
const PILE_BITS = 7;

export function pileFlags(pile: number): number {
  return (pile & PILE_BITS) << PILE_SHIFT;
}

export function pileOf(flags: number): number {
  return (flags >> PILE_SHIFT) & PILE_BITS;
}

const SLOT_BYTES =
  4 + // count
  4 + // tick
  4 * MAX_UNITS + // ids
  4 * MAX_UNITS + // xs
  4 * MAX_UNITS + // ys
  2 * MAX_UNITS + // maxHps
  AUX_STRIDE * MAX_UNITS;
export const SAB_BYTES = HEADER_INTS * 4 + SLOT_COUNT * SLOT_BYTES;

interface Columns {
  ids: Int32Array;
  xs: Float32Array;
  ys: Float32Array;
  maxHps: Uint16Array;
  aux: Uint8Array;
}

interface SlotViews extends Columns {
  count: Int32Array;
  tick: Int32Array;
}

function slotViews(buffer: ArrayBufferLike, slot: number): SlotViews {
  let off = HEADER_INTS * 4 + slot * SLOT_BYTES;
  const count = new Int32Array(buffer, off, 1);
  off += 4;
  const tick = new Int32Array(buffer, off, 1);
  off += 4;
  const ids = new Int32Array(buffer, off, MAX_UNITS);
  off += 4 * MAX_UNITS;
  const xs = new Float32Array(buffer, off, MAX_UNITS);
  off += 4 * MAX_UNITS;
  const ys = new Float32Array(buffer, off, MAX_UNITS);
  off += 4 * MAX_UNITS;
  const maxHps = new Uint16Array(buffer, off, MAX_UNITS);
  off += 2 * MAX_UNITS;
  const aux = new Uint8Array(buffer, off, AUX_STRIDE * MAX_UNITS);
  return {count, tick, ids, xs, ys, maxHps, aux};
}

export class SabWriter {
  #header: Int32Array;
  #slots: SlotViews[] = [];

  constructor(buffer: ArrayBufferLike) {
    this.#header = new Int32Array(buffer, 0, HEADER_INTS);
    for (let s = 0; s < SLOT_COUNT; s++) this.#slots.push(slotViews(buffer, s));
  }

  /** Publish the units as the next slot, with the tick they are the state
   * of. Rows past MAX_UNITS are dropped. */
  publish(rows: Iterable<UnitRow>, tick: number): void {
    const seq = Atomics.load(this.#header, H_PUBLISH_SEQ) + 1;
    const slotIdx = seq % SLOT_COUNT;
    const slot = this.#slots[slotIdx]!;
    const lock = H_SLOT_SEQ0 + slotIdx;

    Atomics.add(this.#header, lock, 1); // odd: being written
    let n = 0;
    for (const row of rows) {
      if (n >= MAX_UNITS) break;
      slot.ids[n] = row.id;
      slot.xs[n] = row.x;
      slot.ys[n] = row.y;
      slot.maxHps[n] = row.maxHp;
      let a = n * AUX_STRIDE;
      for (const field of AUX_FIELDS) slot.aux[a++] = row[field];
      n++;
    }
    slot.count[0] = n;
    slot.tick[0] = tick;
    Atomics.add(this.#header, lock, 1); // even: stable
    Atomics.store(this.#header, H_TICK, tick);
    Atomics.store(this.#header, H_PUBLISH_SEQ, seq);
  }
}

/** A stable copy of one published slot. */
export interface SlotCopy extends Columns {
  publishSeq: number;
  /** The sim tick these rows are the state of. */
  tick: number;
  count: number;
  /** id -> row index within this copy */
  index: Map<number, number>;
}

function emptyCopy(): SlotCopy {
  return {
    publishSeq: -1,
    tick: 0,
    count: 0,
    ids: new Int32Array(MAX_UNITS),
    xs: new Float32Array(MAX_UNITS),
    ys: new Float32Array(MAX_UNITS),
    maxHps: new Uint16Array(MAX_UNITS),
    aux: new Uint8Array(AUX_STRIDE * MAX_UNITS),
    index: new Map(),
  };
}

/** One byte column of row `i`, without building the whole row. */
export function auxByte(copy: SlotCopy, i: number, field: AuxField): number {
  return copy.aux[i * AUX_STRIDE + AUX_FIELDS.indexOf(field)]!;
}

/** Row `i` of a copy as an object. For the UI's cards and for tests; a draw
 * loop reads the columns. */
export function readRow(copy: SlotCopy, i: number): UnitRow {
  const row = {
    id: copy.ids[i]!,
    x: copy.xs[i]!,
    y: copy.ys[i]!,
    maxHp: copy.maxHps[i]!,
  } as UnitRow;
  let a = i * AUX_STRIDE;
  for (const field of AUX_FIELDS) row[field] = copy.aux[a++]!;
  return row;
}

export class SabReader {
  #header: Int32Array;
  #slots: SlotViews[] = [];
  /** The two newest stable copies. */
  prev = emptyCopy();
  latest = emptyCopy();
  /** The caller's clock when `latest` was first seen. */
  latestObservedAt = 0;

  constructor(buffer: ArrayBufferLike) {
    this.#header = new Int32Array(buffer, 0, HEADER_INTS);
    for (let s = 0; s < SLOT_COUNT; s++) this.#slots.push(slotViews(buffer, s));
  }

  /** The sim tick as of the latest publish, read live: the freshest word of
   * the sim's clock the main thread has. */
  get tick(): number {
    return Atomics.load(this.#header, H_TICK);
  }

  /** Take in any new publish. True if `latest` advanced. */
  poll(now: number): boolean {
    const seq = Atomics.load(this.#header, H_PUBLISH_SEQ);
    if (seq === this.latest.publishSeq || seq === 0) return false;
    // The old latest becomes prev, unless publishes were skipped.
    if (seq === this.latest.publishSeq + 1) {
      [this.prev, this.latest] = [this.latest, this.prev];
    } else if (seq > 1) {
      this.#copySlot(seq - 1, this.prev);
    }
    if (!this.#copySlot(seq, this.latest)) return false;
    this.latestObservedAt = now;
    return true;
  }

  #copySlot(seq: number, out: SlotCopy): boolean {
    const slotIdx = seq % SLOT_COUNT;
    const slot = this.#slots[slotIdx]!;
    const lock = H_SLOT_SEQ0 + slotIdx;
    for (let attempt = 0; attempt < 8; attempt++) {
      const before = Atomics.load(this.#header, lock);
      if (before & 1) continue;
      const count = slot.count[0]!;
      const tick = slot.tick[0]!;
      // Only the live prefix: the check below proves it was stable.
      out.ids.set(slot.ids.subarray(0, count));
      out.xs.set(slot.xs.subarray(0, count));
      out.ys.set(slot.ys.subarray(0, count));
      out.maxHps.set(slot.maxHps.subarray(0, count));
      out.aux.set(slot.aux.subarray(0, count * AUX_STRIDE));
      if (before !== Atomics.load(this.#header, lock)) continue;
      out.publishSeq = seq;
      out.tick = tick;
      out.count = count;
      out.index.clear();
      for (let i = 0; i < count; i++) out.index.set(out.ids[i]!, i);
      return true;
    }
    return false;
  }
}
