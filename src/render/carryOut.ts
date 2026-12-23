/**
 * A charcoal burner bringing out what a burn gives, and fetching the wood
 * it takes. The sim puts a burn's charcoal and ash on the kiln's pile in the
 * tick it ends, and takes its logs off the input pile in the tick it begins,
 * with nobody carrying either. The view has the burner rake the mouth out as
 * the burn draws to its end, and take each good up from the heap the rake
 * leaves at his feet and carry it to the pile: the first a little ahead of
 * the sim, the last held over its place on the pile until the sim has it
 * there. When the next burn begins its logs stay on the input pile until he
 * takes each up and carries it to the wood stacked where he works, which
 * his feeding takes from. The sim never hears of it.
 */
import {FIRE_WORK} from '../../tools/art/recipes/fireWork.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {ease} from '../shared/math.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {goodEntries} from '../sim/defs/goods.ts';
import {handlingOf, isHeavy} from '../sim/defs/handling.ts';
import {professionDef} from '../sim/defs/professions.ts';
import {TICK_MS} from '../sim/defs/time.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import type {
  BuildingTypeId as TypeId,
  EntityId,
  GoodId,
  PileId,
} from '../sim/ids/types.ts';
import {hoistFor, stoopFor} from './art/carryClips.ts';
import {hoistAt, type Hands} from './handover.ts';
import {emptySlot, REACH, type PileSlot} from './pileSlot.ts';
import type {PostSpot} from './postSpot.ts';

type Spot = readonly [number, number, number];

/** How the worker of a building brings its goods out and its inputs in. */
interface Haul {
  /** Whether it rakes its work out as a cycle draws to its end: the kiln's
   * mouth, which the burner clears before anything is brought out. */
  rakes: boolean;
  /** Where what it takes in is set down, from where it works (FIRE_WORK):
   * the wood stacked beside the burner, the heap that feeds the furnace.
   * Without one, at the heap at its feet. */
  feed: Spot | null;
}

/** The buildings whose worker brings what a cycle gives out to the pile, and
 * fetches what it takes in from the pile. */
const CARRIED_OUT: ReadonlyMap<TypeId, Haul> = new Map<TypeId, Haul>([
  [BuildingTypeId.charcoalKiln, {rakes: true, feed: FIRE_WORK.kilnWood}],
  [BuildingTypeId.tatara, {rakes: false, feed: FIRE_WORK.furnaceHeap}],
  [BuildingTypeId.sakeBrewery, {rakes: false, feed: null}],
  [BuildingTypeId.swordsmith, {rakes: false, feed: null}],
  [BuildingTypeId.powderMill, {rakes: false, feed: null}],
  [BuildingTypeId.smithy, {rakes: false, feed: null}],
  [BuildingTypeId.stable, {rakes: false, feed: null}],
  [BuildingTypeId.teaHouse, {rakes: false, feed: null}],
  [BuildingTypeId.teaPlantation, {rakes: false, feed: null}],
]);

export function carriesOut(type: TypeId): boolean {
  return CARRIED_OUT.has(type);
}

/** The way a building's worker hauls, for the burn that follows it. */
export function haulOf(type: TypeId): Haul {
  return CARRIED_OUT.get(type)!;
}

/** Whether a trade, by its design's key, is the worker of such a building:
 * it brings those few steps in its arms. */
export function cradles(key: string): boolean {
  for (const type of CARRIED_OUT.keys()) {
    if (professionDef(buildingDef(type).worker).key === key) return true;
  }
  return false;
}

/** What a cycle of the building's recipe `index` gives, one by one, in the
 * order it is brought out: its main good last, to be on the pile as the sim
 * has it. A horse is no load to carry: it is led off, or stands at the door. */
export function givesOf(type: TypeId, index = 0): GoodId[] {
  const gives: GoodId[] = [];
  const def = buildingDef(type);
  const recipe = def.recipes[index];
  // A plantation has no recipe: each load of its crop is one good.
  const outputs = recipe
    ? recipe.outputs
    : Object.fromEntries((def.crops ?? []).map(good => [good, 1]));
  for (const [good, n] of goodEntries(outputs)) {
    if (good === Good.horse) continue;
    for (let i = 0; i < n; i++) gives.unshift(good);
  }
  return gives;
}

/** What a cycle of the building's recipe `index` takes, one by one. */
export function takesOf(type: TypeId, index = 0): GoodId[] {
  const takes: GoodId[] = [];
  const recipe = buildingDef(type).recipes[index];
  for (const [good, n] of goodEntries(recipe?.inputs ?? {})) {
    for (let i = 0; i < n; i++) takes.push(good);
  }
  return takes;
}

const TICKS_PER_SECOND = 1000 / TICK_MS;
/** Ticks before a burn ends at which its worker sets to raking the mouth
 * out, and at which he begins to bring out what it gives. */
export const RAKE_LEAD = 11 * TICKS_PER_SECOND;
export const CARRY_LEAD = 6 * TICKS_PER_SECOND;

/** Ticks after which a burn's goods are on the pile as the sim has them,
 * whether or not anybody was seen to bring them out; and its logs off the
 * input pile, whether or not anybody was seen to take them up. */
export const HAUL_MOST = 20 * TICKS_PER_SECOND;

/** A burn as the view follows it, for its worker to bring out what it gives. */
export interface Burn {
  /** The recipe `gives` and `takes` are of, for a building that has several
   * (a smithy's cycle is the tool it forges). */
  recipe: number;
  /** Whether its worker rakes the work out before bringing anything out, and
   * where he sets what he takes in (null: at his feet). */
  rakes: boolean;
  feed: Spot | null;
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
  /** What it takes, in the order fetched. */
  takes: readonly GoodId[];
  /** Whether the sim has taken them off the input pile, and at which tick;
   * how many of them its worker has taken up from there since. */
  drawn: boolean;
  drawnAt: number;
  fed: number;
  /** How many times its logs left the input pile without him. */
  feeds: number;
}

/** How many more of `good` are drawn on a pile of a burn's building than
 * the sim has there. On the goods' pile: those set down ahead of it, less
 * those it has that are still to be brought out. On the input pile: the
 * logs it has taken that are still to be taken up. */
export function burnAdjust(burn: Burn, pile: PileId, good: GoodId): number {
  let n = 0;
  if (pile === Pile.outputs) {
    burn.gives.forEach((g, i) => {
      if (g !== good) return;
      if (!burn.landed && i < burn.down) n++;
      if (burn.landed && i >= burn.down) n--;
    });
  } else if (pile === Pile.inputs && burn.drawn) {
    burn.takes.forEach((g, i) => {
      if (g === good && i >= burn.fed) n++;
    });
  }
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

/** The sim has taken a burn's logs off the input pile: there they stay
 * until its worker takes each up. */
export function draw(burn: Burn, tick: number): void {
  if (burn.drawn) settleFeed(burn);
  burn.drawn = true;
  burn.drawnAt = tick;
  burn.fed = 0;
}

/** Takes a burn's logs off the input pile as the sim has them, nobody seen
 * to take them up: any trip under way for them is over. */
export function settleFeed(burn: Burn): void {
  burn.drawn = false;
  burn.fed = 0;
  burn.feeds++;
}

/** One more of a burn's logs is taken up off the input pile. */
export function takeUp(burn: Burn): void {
  burn.fed++;
  if (burn.fed >= burn.takes.length) {
    burn.drawn = false;
    burn.fed = 0;
  }
}

/** Whether a burn's worker has logs to fetch. */
export function fetching(burn: Burn): boolean {
  return burn.drawn && burn.fed < burn.takes.length;
}

/** Whether a burn's worker is due to bring out what it gives at `tick`. */
export function bringingOut(burn: Burn, tick: number): boolean {
  return (
    burn.down < burn.gives.length &&
    (burn.landed || tick >= burn.endsAt - CARRY_LEAD)
  );
}

/** What the piles are to their burner: where a good lies or will, that one
 * is set down on the goods' pile, and that one is taken up off the input
 * pile. */
export interface HaulPile {
  /** Where a good lies in the pile before the door on that tile (`index`
   * -1 the last of it there), or will (0 the next set down), its handler
   * coming from (`fromX`, `fromZ`): false if it has no place there to be
   * drawn, or the building is not in sight. */
  onPile(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    index: number,
    fromX: number,
    fromZ: number,
    out: PileSlot,
  ): boolean;
  setDown(burn: Burn): void;
  takeUp(burn: Burn): void;
}

/** Going to the load, bent to it, up with it, carrying it, bent to set it
 * down, coming up empty-handed. */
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

/** Bringing a burn's goods out, or fetching its wood in. */
const OUT = 0;
const IN = 1;

interface Trip extends Hands {
  slots: PileSlot[];
  burn: Burn;
  kind: typeof OUT | typeof IN;
  /** Which of its gives it brings, or of its takes it fetches. */
  nth: number;
  /** The burn's settles, or feeds, when it began. */
  round: number;
  /** Over: the next is chosen afresh. */
  done: boolean;
  phase: number;
  /** Seconds of game time until the phase is due to end. */
  left: number;
  /** How far down it is, 0..1. */
  down: number;
  /** The heap at its feet, where its load lies or will on a pile, and the
   * wood stack. */
  heap: PileSlot;
  onPile: PileSlot;
  wood: PileSlot;
  /** Whether the input pile has the log it fetches, as last asked. */
  from: boolean;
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
    if (t && (t.done || t.burn !== burn || stale(t))) t = undefined;
    if (!t) {
      const kind = bringingOut(burn, tick) ? OUT : fetching(burn) ? IN : null;
      if (kind === null) {
        this.#trips.delete(id);
        return null;
      }
      t = fresh(burn, kind);
      this.#trips.set(id, t);
    }
    t.seen = this.#frame;
    const out = t.kind === OUT;
    t.good = out ? burn.gives[t.nth]! : burn.takes[t.nth]!;
    // The heap the rake leaves at his feet, before the mouth.
    const heap = t.heap;
    heap.x = at.x + Math.sin(at.heading) * REACH;
    heap.z = at.y + Math.cos(at.heading) * REACH;
    heap.y = at.floor;
    heap.turn = at.heading;
    heap.standX = at.x;
    heap.standZ = at.y;
    heap.heading = at.heading;
    // The wood stacked at his side, from where he works.
    const wood = t.wood;
    const feed = burn.feed;
    if (feed) {
      const c = Math.cos(at.heading);
      const n = Math.sin(at.heading);
      wood.x = at.x + (feed[0] * c + feed[2] * n) / METRES_PER_TILE;
      wood.z = at.y + (feed[2] * c - feed[0] * n) / METRES_PER_TILE;
      wood.y = at.floor + feed[1] / METRES_PER_TILE;
      wood.turn = at.heading + Math.PI / 2;
      wood.standX = at.x;
      wood.standZ = at.y;
      wood.heading = Math.atan2(wood.x - at.x, wood.z - at.y);
    } else {
      Object.assign(wood, heap);
    }
    let slot: PileSlot;
    let found: boolean;
    if (out) {
      // From the heap to where it will lie on the pile, until it lies there.
      found =
        t.phase < CARRYING ||
        t.phase === RISING ||
        this.#pile.onPile(
          burn.doorX,
          burn.doorY,
          Pile.outputs,
          t.good,
          0,
          at.x,
          at.y,
          t.onPile,
        );
      slot = t.phase < CARRYING || !found ? heap : t.onPile;
    } else {
      // From the top of the input pile, where it lies until he has it, to
      // the wood stack.
      if (t.phase === TO_HEAP) {
        t.from = this.#pile.onPile(
          burn.doorX,
          burn.doorY,
          Pile.inputs,
          t.good,
          -1,
          at.x,
          at.y,
          t.onPile,
        );
      }
      found = t.phase >= CARRYING || t.from;
      slot = t.phase >= CARRYING ? wood : t.from ? t.onPile : heap;
    }
    t.offX = slot.standX - simX;
    t.offZ = slot.standZ - simZ;
    const there =
      Math.hypot(drawnX - slot.standX, drawnZ - slot.standZ) <= AT_STAND;
    const times = handlingOf(t.good, true);
    t.left = Math.max(0, t.left - dt);
    // The last of its goods is held over its place until the sim has it
    // there.
    const last = out && t.nth === burn.gives.length - 1;
    const many = out ? burn.gives.length : burn.takes.length;

    // On to the next phase when this one is done.
    if (t.phase === TO_HEAP && there && found) {
      t.phase = REACHING;
      t.left = times.reach * TICK;
      // His hands are on it: it is no longer the input pile's.
      if (!out) this.#pile.takeUp(burn);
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
      // His hands leave it: it is the pile's, or the stack's.
      if (out) this.#pile.setDown(burn);
      t.phase = RISING;
      t.left = RISE;
    } else if (t.phase === RISING && t.left === 0) {
      if (t.nth + 1 >= many) {
        t.done = true;
      } else {
        t.nth++;
        t.good = out ? burn.gives[t.nth]! : burn.takes[t.nth]!;
        t.phase = TO_HEAP;
      }
    }

    // Down to the load, or up from it, to be there as the phase ends.
    const to = t.phase === REACHING || t.phase === LOWERING ? 1 : 0;
    if (t.left <= dt) t.down = to;
    else t.down += ((to - t.down) * dt) / t.left;

    const held = t.phase >= LIFTING && t.phase <= LOWERING;
    const feet =
      slot.standX === at.x && slot.standZ === at.y
        ? at.floor
        : this.#ground(slot.standX, slot.standZ);
    const up = (slot.y - feet + this.#height(t.good)) * METRES_PER_TILE;
    const body = isHeavy(t.good) ? BODY_HEAVY : BODY;
    t.lift = ease(t.down);
    t.stoop = held ? 0 : stoopFor(up) * t.lift;
    t.hoist = held ? hoistAt(hoistFor(up), t.down, body) : 0;
    if (t.phase === REACHING) t.taken = 0;
    else if (t.phase === LOWERING) t.taken = Math.min(t.taken, t.left / TAKE);
    else if (held) t.taken = Math.min(1, t.taken + dt / TAKE);
    t.count = (held || t.phase === REACHING) && !t.done ? 1 : 0;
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

/** Whether its goods, or logs, went to their pile some other way since it
 * began, or the one it handles is no longer to be handled. */
function stale(t: Trip): boolean {
  const {burn} = t;
  if (t.kind === OUT) {
    const set = t.phase === RISING ? 1 : 0;
    return t.round !== burn.settles || t.nth + set < burn.down;
  }
  return t.round !== burn.feeds;
}

function fresh(burn: Burn, kind: typeof OUT | typeof IN): Trip {
  const nth = kind === OUT ? burn.down : burn.fed;
  return {
    good: kind === OUT ? burn.gives[nth]! : burn.takes[nth]!,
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
    empty: false,
    slots: [emptySlot()],
    arms: true,
    burn,
    kind,
    nth,
    round: kind === OUT ? burn.settles : burn.feeds,
    done: false,
    phase: TO_HEAP,
    left: 0,
    down: 0,
    heap: emptySlot(),
    onPile: emptySlot(),
    wood: emptySlot(),
    from: false,
    seen: 0,
  };
}
