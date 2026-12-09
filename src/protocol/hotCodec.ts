/**
 * The 20 Hz unit frame on the wire, delta-coded.
 *
 * Most units in a frame either stand still or walk in a straight line, and
 * neither needs saying again. Encoder and decoder keep the same state per
 * unit — position and velocity as integers — and both move every unit on by
 * its velocity for the ticks since the last frame (dead reckoning). A record
 * is sent only when that prediction has drifted more than DRIFT from the
 * truth, or something about the unit changed. Both sides do the same integer
 * arithmetic, so they can never disagree.
 *
 * The delta is against the last frame *encoded*, so the caller must send
 * every frame it encodes (the socket is ordered and reliable) and must not
 * encode one it means to drop. A new HotEncoder starts with a keyframe,
 * which clears the decoder.
 *
 * Frame: tag, tick (u32), flags (1 = clear first), then the removed ids and
 * the records, each a count and ascending ids as gaps. A record is a mask
 * and the parts it names. Integers are LEB128 varints; signed ones are
 * zigzagged first.
 */
import {AUX_FIELDS, type UnitRow} from './sabLayout.ts';

export const STATE_HOT = 0x11;

/** Position steps per tile. */
const SCALE = 1024;
/** How far (in steps) a prediction may be off before it is corrected: a
 * thirty-second of a tile, about a pixel at close zoom. */
const DRIFT = 32;

const CLEAR = 1;

/** Record mask bits. NEW says every part follows. */
const NEW = 1;
const MOVE = 2;
const HP = 4;
const ACT = 8;
const LOOK = 16;
const LOAD = 32;
const WHO = 64;

type AuxField = (typeof AUX_FIELDS)[number];

/** Which bytes each mask bit carries. maxHp rides with WHO. */
const GROUPS: readonly [number, readonly AuxField[]][] = [
  [HP, ['hpPct']],
  [ACT, ['action', 'order', 'flags']],
  [LOOK, ['facing', 'targetDist']],
  [LOAD, ['carryGood', 'carryCount', 'secondGood', 'secondCount', 'ammo']],
  [WHO, ['kind', 'owner', 'profession', 'rank']],
];

// A byte column nobody listed would silently never be sent.
const covered = GROUPS.flatMap(([, fields]) => fields);
if (covered.length !== AUX_FIELDS.length) {
  throw new Error('hotCodec: every unit row byte needs a group');
}

/** What both ends hold per unit. */
interface Tracked {
  /** The row as last described; x and y in it are stale, see px/py. */
  row: UnitRow;
  /** Predicted position and velocity per tick, in steps. */
  px: number;
  py: number;
  vx: number;
  vy: number;
}

interface Mirrored extends Tracked {
  /** Encoder only: where the unit truly was at the last frame, in steps. */
  tx: number;
  ty: number;
}

class Writer {
  #buf = new Uint8Array(4096);
  #len = 0;

  byte(v: number): void {
    if (this.#len === this.#buf.length) {
      const next = new Uint8Array(this.#buf.length * 2);
      next.set(this.#buf);
      this.#buf = next;
    }
    this.#buf[this.#len++] = v;
  }

  /** An unsigned varint. */
  uint(v: number): void {
    while (v >= 0x80) {
      this.byte((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    this.byte(v);
  }

  int(v: number): void {
    this.uint(v >= 0 ? v * 2 : -v * 2 - 1);
  }

  bytes(): Uint8Array<ArrayBuffer> {
    return this.#buf.slice(0, this.#len);
  }
}

class Reader {
  #data: Uint8Array;
  off: number;

  constructor(data: Uint8Array, off: number) {
    this.#data = data;
    this.off = off;
  }

  byte(): number {
    if (this.off >= this.#data.length) throw new Error('truncated hot frame');
    return this.#data[this.off++]!;
  }

  uint(): number {
    let v = 0;
    let mul = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.byte();
      v += (b & 0x7f) * mul;
      if (b < 0x80) return v;
      mul *= 0x80;
    }
    throw new Error('corrupt hot frame: varint');
  }

  int(): number {
    const v = this.uint();
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }
}

/** Move every unit on by `dt` ticks of its velocity. */
function reckon(units: Iterable<Tracked>, dt: number): void {
  for (const u of units) {
    u.px += u.vx * dt;
    u.py += u.vy * dt;
  }
}

/** One per receiving seat. */
export class HotEncoder {
  #units = new Map<number, Mirrored>();
  #tick = -1;

  encode(tick: number, rows: Iterable<UnitRow>): Uint8Array<ArrayBuffer> {
    const clear = this.#tick < 0;
    const dt = clear ? 0 : tick - this.#tick;
    this.#tick = tick;
    reckon(this.#units.values(), dt);

    const sorted = [...rows].sort((a, b) => a.id - b.id);
    const present = new Set<number>();
    for (const r of sorted) present.add(r.id);
    const removed: number[] = [];
    for (const id of this.#units.keys()) {
      if (!present.has(id)) removed.push(id);
    }
    removed.sort((a, b) => a - b);
    for (const id of removed) this.#units.delete(id);

    const records = new Writer();
    let count = 0;
    let lastId = 0;
    for (const row of sorted) {
      const tx = Math.round(row.x * SCALE);
      const ty = Math.round(row.y * SCALE);
      const known = this.#units.get(row.id);
      let mask = 0;
      let vx = 0;
      let vy = 0;
      if (!known) {
        mask = NEW;
      } else {
        if (dt > 0) {
          vx = Math.round((tx - known.tx) / dt);
          vy = Math.round((ty - known.ty) / dt);
        }
        const offX = tx - known.px;
        const offY = ty - known.py;
        const stopped = tx === known.tx && ty === known.ty;
        if (
          Math.abs(offX) > DRIFT ||
          Math.abs(offY) > DRIFT ||
          // A unit that stops is put exactly where it stands, at once.
          (stopped && (known.vx !== 0 || known.vy !== 0))
        ) {
          mask |= MOVE;
        }
        for (const [bit, fields] of GROUPS) {
          if (fields.some(f => known.row[f] !== row[f])) mask |= bit;
        }
        if (known.row.maxHp !== row.maxHp) mask |= WHO;
        known.tx = tx;
        known.ty = ty;
      }
      if (mask === 0) continue;

      records.uint(row.id - lastId);
      lastId = row.id;
      records.byte(mask);
      count++;
      if (!known) {
        records.int(tx);
        records.int(ty);
        records.uint(row.maxHp);
        for (const [, fields] of GROUPS) {
          for (const f of fields) records.byte(row[f]);
        }
        this.#units.set(row.id, {
          row: {...row},
          px: tx,
          py: ty,
          vx: 0,
          vy: 0,
          tx,
          ty,
        });
        continue;
      }
      if (mask & MOVE) {
        records.int(tx - known.px);
        records.int(ty - known.py);
        records.int(vx);
        records.int(vy);
        known.px = tx;
        known.py = ty;
        known.vx = vx;
        known.vy = vy;
      }
      for (const [bit, fields] of GROUPS) {
        if (!(mask & bit)) continue;
        if (bit === WHO) records.uint(row.maxHp);
        for (const f of fields) records.byte(row[f]);
      }
      known.row = {...row};
    }

    const head = new Writer();
    head.byte(STATE_HOT);
    for (let i = 0; i < 4; i++) head.byte((tick >>> (8 * i)) & 0xff);
    head.byte(clear ? CLEAR : 0);
    head.uint(removed.length);
    let previous = 0;
    for (const id of removed) {
      head.uint(id - previous);
      previous = id;
    }
    head.uint(count);
    const a = head.bytes();
    const b = records.bytes();
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  }
}

export interface HotUnits {
  tick: number;
  /** Fresh objects, in ascending id order of first sight: the caller may
   * change them. */
  units: UnitRow[];
}

export class HotDecoder {
  #units = new Map<number, Tracked>();
  #tick = -1;

  /** Forget everything: the next frame must be a keyframe. */
  reset(): void {
    this.#units.clear();
    this.#tick = -1;
  }

  /** Null for a frame that cannot be applied — corrupt, or a delta with
   * nothing to apply it to. The decoder then waits for a keyframe. */
  decode(data: Uint8Array): HotUnits | null {
    try {
      return this.#apply(data);
    } catch {
      this.reset();
      return null;
    }
  }

  #apply(data: Uint8Array): HotUnits | null {
    const r = new Reader(data, 1);
    let tick = 0;
    for (let i = 0; i < 4; i++) tick += r.byte() * 2 ** (8 * i);
    const flags = r.byte();
    if (flags & CLEAR) this.reset();
    else if (this.#tick < 0) return null;
    const dt = this.#tick < 0 ? 0 : tick - this.#tick;
    this.#tick = tick;
    reckon(this.#units.values(), dt);

    let id = 0;
    for (let n = r.uint(); n > 0; n--) {
      id += r.uint();
      this.#units.delete(id);
    }

    id = 0;
    for (let n = r.uint(); n > 0; n--) {
      id += r.uint();
      const mask = r.byte();
      if (mask & NEW) {
        const px = r.int();
        const py = r.int();
        const row = {id, x: 0, y: 0, maxHp: r.uint()} as UnitRow;
        for (const [, fields] of GROUPS) {
          for (const f of fields) row[f] = r.byte();
        }
        this.#units.set(id, {row, px, py, vx: 0, vy: 0});
        continue;
      }
      const u = this.#units.get(id);
      if (!u) throw new Error(`hot frame names unknown unit ${id}`);
      if (mask & MOVE) {
        u.px += r.int();
        u.py += r.int();
        u.vx = r.int();
        u.vy = r.int();
      }
      for (const [bit, fields] of GROUPS) {
        if (!(mask & bit)) continue;
        if (bit === WHO) u.row.maxHp = r.uint();
        for (const f of fields) u.row[f] = r.byte();
      }
    }
    if (r.off !== data.length) throw new Error('corrupt hot frame: trailing');

    const units: UnitRow[] = [];
    for (const u of this.#units.values()) {
      units.push({...u.row, x: u.px / SCALE, y: u.py / SCALE});
    }
    return {tick, units};
  }
}
