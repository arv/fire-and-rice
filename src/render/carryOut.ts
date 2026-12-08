/**
 * A charcoal burner bringing out what a burn gives. The sim puts a burn's
 * charcoal and ash on the kiln's pile in the tick it ends, with nobody
 * carrying them. The view has the burner rake the mouth out as the burn
 * draws to its end, and take each good up from the heap the rake leaves at
 * his feet and carry it to the pile: the first a little ahead of the sim,
 * the last held over its place on the pile until the sim has it there. The
 * sim never hears of it.
 */
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {goodEntries} from '../sim/defs/goods.ts';
import {handlingOf, isHeavy} from '../sim/defs/handling.ts';
import {TICK_MS} from '../sim/defs/time.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import type {
  BuildingTypeId as TypeId,
  EntityId,
  GoodId,
} from '../sim/ids/types.ts';
import {hoistFor, stoopFor} from './art/carryClips.ts';
import {hoistAt, smooth, type Hands} from './handover.ts';
import {emptySlot, REACH, type PileSlot} from './pileSlot.ts';
import type {PostSpot} from './postSpot.ts';

/** The buildings whose worker brings a burn's goods out to the pile. */
const CARRIED_OUT: ReadonlySet<TypeId> = new Set([BuildingTypeId.charcoalKiln]);

export function carriesOut(type: TypeId): boolean {
  return CARRIED_OUT.has(type);
}

/** What a burn of the building gives, one by one, in the order it is
 * brought out: its main good last, to be on the pile as the sim has it. */
export function givesOf(type: TypeId): GoodId[] {
  const gives: GoodId[] = [];
  const recipe = buildingDef(type).recipes[0];
  for (const [good, n] of goodEntries(recipe?.outputs ?? {})) {
    for (let i = 0; i < n; i++) gives.unshift(good);
  }
  return gives;
}

const TICKS_PER_SECOND = 1000 / TICK_MS;
/** Ticks before a burn ends at which its worker sets to raking the mouth
 * out, and at which he begins to bring out what it gives. */
export const RAKE_LEAD = 11 * TICKS_PER_SECOND;
export const CARRY_LEAD = 6 * TICKS_PER_SECOND;

/** Ticks after which a burn's goods are on the pile as the sim has them,
 * whether or not anybody was seen to bring them out. */
export const HAUL_MOST = 20 * TICKS_PER_SECOND;

/** A burn as the view follows it, for its worker to bring out what it gives. */
export interface Burn {
  /** The tile of the building's door. */
  doorX: number;
  doorY: number;
  /** What it gives, in the order brought out. */
  gives: readonly GoodId[];
  /** How far it is, 0..1, as last told, and the tick at which it is
   * reckoned to end (Infinity while that is not known). */
  progress01: number;
  endsAt: number;
  /** How many of `gives` its worker has set down on the pile. */
  down: number;
  /** Whether the sim has put them there, and since which tick. */
  landed: boolean;
  since: number;
  /** How many times its goods were put on the pile without him: a trip
   * begun before the last of them is over. */
  settles: number;
}

/** How many more of `good` are drawn on the pile of a burn's goods than
 * the sim has there: those set down ahead of it, less those it has that are
 * still to be brought out. */
export function burnAdjust(burn: Burn, good: GoodId): number {
  let n = 0;
  burn.gives.forEach((g, i) => {
    if (g !== good) return;
    if (!burn.landed && i < burn.down) n++;
    if (burn.landed && i >= burn.down) n--;
  });
  return n;
}

/** Puts a burn's goods on the pile as the sim has them, nobody seen to
 * bring them out: any trip under way for it is over, and no end is reckoned
 * until its pace is measured again. */
export function settle(burn: Burn, tick: number): void {
  burn.endsAt = Infinity;
  burn.down = 0;
  burn.landed = false;
  burn.since = tick;
  burn.settles++;
}

/** One more of a burn's goods is on the pile. True once all are, and the
 * sim has them there: then it waits for the next burn, with no end reckoned
 * until that one's pace is measured. */
export function putDown(burn: Burn): boolean {
  burn.down++;
  if (!burn.landed || burn.down < burn.gives.length) return false;
  burn.down = 0;
  burn.landed = false;
  burn.endsAt = Infinity;
  return true;
}

/** Whether a burn's worker is due to bring out what it gives at `tick`. */
export function bringingOut(burn: Burn, tick: number): boolean {
  return (
    burn.down < burn.gives.length &&
    (burn.landed || tick >= burn.endsAt - CARRY_LEAD)
  );
}

/** What the pile is to its burner: where a good will lie, and that one is
 * set down there. */
export interface HaulPile {
  /** Where a good will lie on the pile before the door on that tile, its
   * handler coming from (`fromX`, `fromZ`): false if it has no place there
   * to be drawn, or the building is not in sight. */
  onPile(
    doorX: number,
    doorY: number,
    pile: typeof Pile.outputs,
    good: GoodId,
    fromX: number,
    fromZ: number,
    out: PileSlot,
  ): boolean;
  /** The next of a burn's goods is on the pile now. */
  setDown(burn: Burn): void;
}

/** Going to the heap, bent to a load, up with it, carrying it, bent to set
 * it down, coming up empty-handed. */
const TO_HEAP = 0;
const REACHING = 1;
const LIFTING = 2;
const CARRYING = 3;
const LOWERING = 4;
const RISING = 5;

/** Tiles from where it is to stand within which it stands there. */
const AT_STAND = 0.03;
/** Seconds of game time to straighten up with empty hands. */
const RISE = 0.3;
/** Seconds in which a load goes between the hand and where it lies. */
const TAKE = 0.06;
const BODY = 0.45;
const BODY_HEAVY = 0.55;
const TICK = TICK_MS / 1000;

interface Trip extends Hands {
  slots: PileSlot[];
  burn: Burn;
  /** Which of its gives it brings. */
  nth: number;
  /** The burn's settles when it began. */
  settles: number;
  phase: number;
  /** Seconds of game time until the phase is due to end. */
  left: number;
  /** How far down it is, 0..1. */
  down: number;
  /** The heap at its feet, and where its load will lie on the pile. */
  heap: PileSlot;
  onPile: PileSlot;
  seen: number;
}

/** The burners bringing goods out, by unit. */
export class CarryOut {
  #pile: HaulPile;
  #height: (good: GoodId) => number;
  #ground: (x: number, z: number) => number;
  #trips = new Map<EntityId, Trip>();
  #frame = 0;

  constructor(
    pile: HaulPile,
    height: (good: GoodId) => number,
    ground: (x: number, z: number) => number,
  ) {
    this.#pile = pile;
    this.#height = height;
    this.#ground = ground;
  }

  begin(): void {
    this.#frame++;
    if (this.#frame % 64 !== 0) return;
    for (const [id, t] of this.#trips) {
      if (this.#frame - t.seen > 120) this.#trips.delete(id);
    }
  }

  /**
   * The burner `id` at the post of `burn`, which marks `at` (where he
   * rakes, and the way the mouth is), at `tick`; drawn at
   * (`drawnX`, `drawnZ`) a frame ago and by the sim at (`simX`, `simZ`).
   * What his hands do, and where he is to be (`offX`, `offZ` from the
   * sim's place): null while he has nothing to bring out.
   */
  step(
    id: EntityId,
    burn: Burn,
    at: PostSpot,
    tick: number,
    simX: number,
    simZ: number,
    drawnX: number,
    drawnZ: number,
    dt: number,
  ): Hands | null {
    let t = this.#trips.get(id);
    // A new burn, or this one's goods on the pile some other way.
    const set = t && t.phase === RISING ? 1 : 0;
    if (
      t &&
      (t.burn !== burn || t.settles !== burn.settles || t.nth + set < burn.down)
    ) {
      t = undefined;
    }
    if (!t) {
      if (!bringingOut(burn, tick)) {
        this.#trips.delete(id);
        return null;
      }
      t = fresh(burn);
      this.#trips.set(id, t);
    }
    t.seen = this.#frame;
    t.good = burn.gives[t.nth]!;
    // The heap the rake leaves at his feet, before the mouth.
    const heap = t.heap;
    heap.x = at.x + Math.sin(at.heading) * REACH;
    heap.z = at.y + Math.cos(at.heading) * REACH;
    heap.y = at.floor;
    heap.turn = at.heading;
    heap.standX = at.x;
    heap.standZ = at.y;
    heap.heading = at.heading;
    // Where it will lie on the pile, until it lies there.
    const found =
      t.phase < CARRYING ||
      t.phase === RISING ||
      this.#pile.onPile(
        burn.doorX,
        burn.doorY,
        Pile.outputs,
        t.good,
        at.x,
        at.y,
        t.onPile,
      );
    const slot = t.phase < CARRYING || !found ? heap : t.onPile;
    t.offX = slot.standX - simX;
    t.offZ = slot.standZ - simZ;
    const there =
      Math.hypot(drawnX - slot.standX, drawnZ - slot.standZ) <= AT_STAND;
    const times = handlingOf(t.good, true);
    t.left = Math.max(0, t.left - dt);
    // The last of them is held over its place until the sim has it there.
    const last = t.nth === burn.gives.length - 1;

    // On to the next phase when this one is done.
    if (t.phase === TO_HEAP && there) {
      t.phase = REACHING;
      t.left = times.reach * TICK;
    } else if (t.phase === REACHING && t.left === 0) {
      t.phase = LIFTING;
      t.left = times.lift * TICK;
    } else if (t.phase === LIFTING && t.left === 0) {
      t.phase = CARRYING;
    } else if (t.phase === CARRYING && there && found) {
      t.phase = LOWERING;
      t.left = times.lower * TICK;
    } else if (
      t.phase === LOWERING &&
      t.left === 0 &&
      found &&
      (!last || burn.landed)
    ) {
      // His hands leave it: it is the pile's.
      this.#pile.setDown(burn);
      t.phase = RISING;
      t.left = RISE;
    } else if (t.phase === RISING && t.left === 0) {
      if (t.nth + 1 >= burn.gives.length) {
        this.#trips.delete(id);
        return null;
      }
      t.nth++;
      t.good = burn.gives[t.nth]!;
      t.phase = TO_HEAP;
    }

    // Down to the load, or up from it, to be there as the phase ends.
    const to = t.phase === REACHING || t.phase === LOWERING ? 1 : 0;
    if (t.left <= dt) t.down = to;
    else t.down += ((to - t.down) * dt) / t.left;

    const held = t.phase >= LIFTING && t.phase <= LOWERING;
    const feet =
      slot === heap ? at.floor : this.#ground(slot.standX, slot.standZ);
    const up = (slot.y - feet + this.#height(t.good)) * METRES_PER_TILE;
    const body = isHeavy(t.good) ? BODY_HEAVY : BODY;
    t.lift = smooth(t.down);
    t.stoop = held ? 0 : stoopFor(up) * t.lift;
    t.hoist = held ? hoistAt(hoistFor(up), t.down, body) : 0;
    if (t.phase === REACHING) t.taken = 0;
    else if (t.phase === LOWERING) t.taken = Math.min(t.taken, t.left / TAKE);
    else if (held) t.taken = Math.min(1, t.taken + dt / TAKE);
    t.count = held || t.phase === REACHING ? 1 : 0;
    t.slots[0] = slot;
    t.busy = t.phase !== TO_HEAP && t.phase !== CARRYING;
    // Faced to the load once there.
    t.heading =
      there && t.phase !== CARRYING && t.phase !== TO_HEAP
        ? slot.heading
        : null;
    return t;
  }
}

function fresh(burn: Burn): Trip {
  return {
    good: burn.gives[burn.down]!,
    offX: 0,
    offZ: 0,
    near: 1,
    heading: null,
    busy: false,
    lift: 0,
    stoop: 0,
    hoist: 0,
    count: 0,
    taken: 0,
    slots: [emptySlot()],
    burn,
    nth: burn.down,
    settles: burn.settles,
    phase: TO_HEAP,
    left: 0,
    down: 0,
    heap: emptySlot(),
    onPile: emptySlot(),
    seen: 0,
  };
}
