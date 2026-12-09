/**
 * Goods changing hands, as the view follows them in the unit rows: who is at
 * which pile, bending to which good, and when its hands close on it or leave
 * it. From that come where each stands, how far down its hands are, and how
 * far its load is on the way between the pile and its place on the carrier;
 * and the piles are told the moment a good leaves or joins one, which the
 * buildings' own news says only some ticks later (`Piles.correct`). The
 * sim's times are known (sim/defs/handling.ts), so the hands are down as the
 * row says they have hold of the load, not after.
 */
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {PILE_APPROACH} from '../protocol/snapshot.ts';
import {NO_GOOD} from '../sim/defs/goods.ts';
import {
  handlingOf,
  HOME_CARRY_TICKS,
  isHeavy,
  setDownTick,
  STEP_TO_PILE,
} from '../sim/defs/handling.ts';
import {TICK_MS} from '../sim/defs/time.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {
  EntityId,
  GoodId,
  Owner,
  PileId,
  ProfessionId,
} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import {hoistFor, HOIST_DOWN, stoopFor} from './art/carryClips.ts';
import {
  emptySlot,
  REACH,
  STAND_ROOM,
  STANDS,
  type Piles,
  type PileSlot,
} from './pileSlot.ts';

/** The most goods of one load that are drawn changing hands. Nobody on foot
 * has more than two (units.ts); a pack horse's are not handed over. */
export const MOST_HANDLED = 3;
/** Tiles from a pile's door over which somebody coming to it is drawn off
 * the sim's way to the door and on to where it will stand, and back on
 * leaving: at least so many, and more for a pile far from its door, twice as
 * far as it has to step aside, so that it need not hurry there. The rows
 * say which pile from PILE_APPROACH off. */
const APPROACH = 1.5;
const APPROACH_PER_ASIDE = 2;
/**
 * Of those, the last it is spared: it is drawn a little quicker over the
 * rest, to be standing at the pile while the sim still has this far to walk
 * to the door, and it stays there as long after the sim has set off again.
 * That is time to bend and to straighten in, which costs the sim nothing.
 * (The drawn way lags the sim's by a tenth of a tile, so a third of this is
 * only catching up.)
 */
const LEAD = 0.3;
/** Seconds of game time it has after the sim walks it off, about: for one on
 * foot at its usual pace. */
const LATE = 0.2;
/** Seconds of game time to straighten up with empty hands. */
const RISE = 0.25;
/** Seconds of game time in which a load is drawn from where it lay into the
 * hand that has closed on it, and from the hand to where it will lie:
 * the hand is on it, or as good as. */
const TAKE = 0.06;
/** Of the time it is at a pile with a load in hand, the share in which it
 * gets up under the load, or down with it; over the rest its hand has the
 * load between the pile and its place. What is heavy is slower to rise
 * under. */
const BODY = 0.45;
const BODY_HEAVY = 0.55;
/** How far down it still is, 0..1, when it turns from the pile to go. */
const TURNS_AWAY = 0.15;
/** Tiles from where it will stand at which it begins to turn to the pile:
 * over its last steps there. */
const TURNS_WITHIN = 0.35;
/** Tiles from there within which it stands there. */
const AT_STAND = 0.02;
/** Tiles from the middle of a door's tile within which the sim has somebody
 * at that door, or only just off it. */
const AT_DOOR = 1;
const TICK = TICK_MS / 1000;

/** On its way to the pile or from it, or neither. */
const AWAY = 0;
/** Bending to a load that is still the pile's. */
const REACHING = 1;
/** Straightening with it in hand. */
const LIFTING = 2;
/** Bending to set it down, still in hand. */
const LOWERING = 3;
/** Straightening, the load left on the pile. */
const RISING = 4;

/** What one unit's hands are doing with a load, for whoever draws it. */
export interface Hands {
  /** The good, which says how it is carried. */
  good: GoodId;
  /** How far from where the sim has it, in tiles, it is drawn: on to where
   * it stands at the pile; and how much of that is its own way there, not
   * the sim's, 0..1. */
  offX: number;
  offZ: number;
  near: number;
  /** The way it faces there, or null where it faces as it would anyway. */
  heading: number | null;
  /** At the pile with its hands on the load, or coming up from it. */
  busy: boolean;
  /** How far down it is, 0..1: at 1 its hands are on the load where it lies,
   * or lay, or will. */
  lift: number;
  /** The same as a share of the clip it is drawn in (art/carryClips.ts):
   * the stoop with empty hands, the hoist with the load in them. The other
   * is 0. */
  stoop: number;
  hoist: number;
  /** How many of the good are drawn with it, and how far each is out of its
   * place in the pile (0) and where its carrier has it (1): in the hand, or
   * in its place on the carrier. */
  count: number;
  taken: number;
  /** Its hands go back with nothing in them for the next load it sets
   * down: what it carries stays in its place until they are on it. */
  empty: boolean;
  /** Where each lies in the pile. */
  slots: readonly PileSlot[];
  /** Brought a few steps in the arm, not on its carrier's back
   * (carryOut.ts). */
  arms?: boolean;
}

interface Hand extends Hands {
  slots: PileSlot[];
  seen: number;
  /** The tile of the door its pile is at, or -1 for a load on the ground
   * where it was won, and for none. */
  doorX: number;
  doorY: number;
  pile: PileId;
  phase: number;
  /** Seconds of game time until the phase is due to end, and how far to the
   * load its hands have come, 0..1. */
  left: number;
  down: number;
  /** Among all who began to bend, the how-manyeth: at one pile, the first
   * to bend is the first to have its hands on the pile. */
  order: number;
  /** How many it sets down. */
  n: number;
  /** How many it had in hand a frame ago and of what, or -1 if it was not
   * seen then. */
  had: number;
  hadGood: GoodId;
  /** All it had with it a frame ago: the load in hand and any other. */
  aboard: number;
  /** Where it stands for this, less the middle of the door's tile. */
  standX: number;
  standZ: number;
  /** Which of the stands at its load it has (pileSlot.ts), from when it
   * turns to the pile until it turns to go; -1 otherwise. Whoever finds
   * somebody at the best has the next. */
  place: number;
  /** Whether a load on the ground has been given its place. */
  laid: boolean;
  /** Whether the pile is drawn, so that there is a place to bend to. */
  found: boolean;
  /** Standing at the pile ahead of the sim, and bending already. */
  early: boolean;
  /** How far the sim had it from the door a frame ago, in tiles. */
  away: number;
  /** Where it was drawn when it last was clear of the pile: the way it
   * comes to it, which says on which side of the load it stands. */
  fromX: number;
  fromZ: number;
  /** The door and pile its rows last named, whichever it is drawn at. */
  sentX: number;
  sentY: number;
  sentPile: PileId;
  /** Seconds of game time until its hands are on a load it was handed at
   * the very door it stood at: the sim has it step round to the pile first
   * (STEP_TO_PILE), which is the time it is drawn doing so in. With a load
   * in hand that it won under that roof, until it has carried it to the
   * stack and may lower it (HOME_CARRY_TICKS). */
  due: number;
}

function fresh(): Hand {
  return {
    good: 0 as GoodId,
    offX: 0,
    offZ: 0,
    near: 0,
    heading: null,
    busy: false,
    lift: 0,
    stoop: 0,
    hoist: 0,
    count: 0,
    taken: 1,
    empty: false,
    slots: Array.from({length: MOST_HANDLED}, emptySlot),
    seen: 0,
    doorX: -1,
    doorY: -1,
    pile: Pile.none,
    phase: AWAY,
    left: 0,
    down: 0,
    order: 0,
    n: 1,
    had: -1,
    hadGood: 0 as GoodId,
    aboard: 0,
    standX: 0,
    standZ: 0,
    place: -1,
    laid: false,
    found: false,
    early: false,
    away: 0,
    fromX: 0,
    fromZ: 0,
    sentX: -1,
    sentY: -1,
    sentPile: Pile.none,
    due: 0,
  };
}

export const smooth = (u: number): number => u * u * (3 - 2 * u);

/**
 * The share of the hoist (art/carryClips.ts) for one `down` of the way from
 * standing with its load to having it on the pile, where the hoist is at
 * `top`: down first, or up last, over `body` of the way, and the hand's way
 * with the load over the rest, each at its own ease, so that it is still
 * for a moment with the load on its place.
 */
export function hoistAt(top: number, down: number, body: number): number {
  return down <= body
    ? HOIST_DOWN * smooth(down / body)
    : HOIST_DOWN + (top - HOIST_DOWN) * smooth((down - body) / (1 - body));
}

/** Ticks from the rows of `tick`, the first to say that it sets the good
 * down, to those that have it out of its hands. A carrier's hands leave the
 * load on the tick its seat's carriers are next handed work. */
export function lowering(
  owner: Owner,
  own: boolean,
  good: GoodId,
  tick: number,
): number {
  return own
    ? handlingOf(good, true).lower
    : setDownTick(owner, tick - 1, good) + 1 - tick;
}

export class Handover {
  #piles: Piles;
  /** A good's height, in tiles: its hands take it by the middle. */
  #height: (good: GoodId) => number;
  /** The ground's height, in tiles. */
  #ground: (x: number, z: number) => number;
  /** How many times longer than the sim's a load takes to change hands:
   * more than 1 only behind the menu, whose people walk and do not run
   * (town.ts). */
  #slow: number;
  #hands = new Map<EntityId, Hand>();
  /** A stand being tried for somebody. */
  #stand = emptySlot();
  #frame = 0;
  #order = 0;

  constructor(
    piles: Piles,
    height: (good: GoodId) => number,
    ground: (x: number, z: number) => number,
    slow = 1,
  ) {
    this.#piles = piles;
    this.#height = height;
    this.#ground = ground;
    this.#slow = slow;
  }

  begin(): void {
    this.#frame++;
  }

  /** Forget those who are gone. */
  end(): void {
    if (this.#frame % 64 !== 0) return;
    for (const [id, h] of this.#hands) {
      if (this.#frame - h.seen > 120) this.#hands.delete(id);
    }
  }

  /**
   * One unit as its row has it now: what it does (`action`), at which pile
   * (`pile`, from its flags), with what and how many in hand, where the row
   * has it (`rx`, `rz`), where the sim has it by now (`x`, `z`) and where it
   * was drawn a frame ago (`drawnX`, `drawnZ`), the way to what it faces
   * (`look`, radians, or null) and how far (`far`, tiles). `tick` is the
   * first tick whose rows had it so, and `dt` the seconds of game time since
   * the last frame. `aboard` is all it has with it, the load in hand and a
   * second, of another errand. Null for one with no load to handle.
   */
  see(
    id: EntityId,
    owner: Owner,
    profession: ProfessionId,
    action: number,
    pile: PileId,
    good: GoodId | typeof NO_GOOD,
    count: number,
    rx: number,
    rz: number,
    x: number,
    z: number,
    drawnX: number,
    drawnZ: number,
    look: number | null,
    far: number,
    tick: number,
    dt: number,
    aboard = count,
  ): Hands | null {
    let h = this.#hands.get(id);
    if (!h) {
      if (pile === Pile.none || good === NO_GOOD) return null;
      h = fresh();
      this.#hands.set(id, h);
    }
    h.seen = this.#frame;
    const lowered = h.good;
    const dead = action === UnitAction.dead;
    const handling =
      action === UnitAction.pickUp || action === UnitAction.putDown;
    const slow = this.#slow;
    const held = count > 0 && !dead;
    const had = h.had;
    // Between two rows that are drawn a load can have changed hands with no
    // row of the hands on it: a fast game runs four ticks to each, and a
    // light load is lowered in two. The pile its rows named has it, or has
    // it no longer, all the same.
    if (
      !handling &&
      !dead &&
      (h.phase === AWAY || h.phase === RISING) &&
      h.sentPile !== Pile.none &&
      h.sentPile !== Pile.ground &&
      Math.hypot(rx - (h.sentX + 0.5), rz - (h.sentY + 0.5)) <= AT_DOOR
    ) {
      const {sentX, sentY, sentPile} = h;
      if (had > 0 && count === 0) {
        this.#piles.correct(sentX, sentY, sentPile, h.hadGood, had, tick);
      } else if (had === 0 && held && good !== NO_GOOD) {
        this.#piles.correct(sentX, sentY, sentPile, good, -count, tick);
      }
    }
    h.had = dead ? -1 : count;
    if (held && good !== NO_GOOD) h.hadGood = good;
    // Sent on to another pile while it is still coming up from this one,
    // or walking back from it to the sim's way: this one first.
    let leaving = false;
    h.due = Math.max(0, h.due - dt);
    if (pile === Pile.none || good === NO_GOOD) h.sentPile = Pile.none;
    else {
      // The pile it is at, or is coming to.
      let doorX = -1;
      let doorY = -1;
      if (pile !== Pile.ground) {
        const to = handling || look === null ? 0 : far;
        doorX = Math.floor(rx + Math.sin(look ?? 0) * to);
        doorY = Math.floor(rz + Math.cos(look ?? 0) * to);
      }
      if (doorX !== h.sentX || doorY !== h.sentY || pile !== h.sentPile) {
        h.sentX = doorX;
        h.sentY = doorY;
        h.sentPile = pile;
        // Handed it where it stands, at this very door: a load to take up,
        // which it steps round to and bends to; or the load it won under
        // this roof, which it carries to the stack before it lowers it.
        const here =
          !handling && Math.floor(rx) === doorX && Math.floor(rz) === doorY;
        h.due = !here
          ? 0
          : (count > 0
              ? HOME_CARRY_TICKS
              : STEP_TO_PILE + handlingOf(good).reach) *
            TICK *
            slow;
      }
      const other = doorX !== h.doorX || doorY !== h.doorY || pile !== h.pile;
      if (other && !handling && h.pile !== Pile.none) {
        const nearer =
          h.away < Math.hypot(x - (doorX + 0.5), z - (doorY + 0.5));
        leaving = h.phase !== AWAY || h.down > 0 || (h.near > 0 && nearer);
      }
      if (other && !leaving) {
        h.doorX = doorX;
        h.doorY = doorY;
        h.pile = pile;
        h.laid = false;
        h.found = false;
        h.near = 0;
        h.place = -1;
      }
      if (!leaving) h.good = good;
    }
    // What a gatherer won is handled in its own time: taken from the ground
    // where it lay, and set down at its own door. (A tool it fetches for
    // its post is taken up as a carrier takes a load.)
    const own =
      h.pile === Pile.ground ||
      (profession !== Job.none && held && action !== UnitAction.pickUp);
    const times = handlingOf(h.good, own);
    const want =
      action === UnitAction.pickUp
        ? count === 0
          ? REACHING
          : LIFTING
        : action === UnitAction.putDown
          ? LOWERING
          : AWAY;
    // Two loads set down one after the other: the first is on the pile once
    // there is one fewer with it, though its hands were never seen empty
    // between them. Still bent to the pile, its hands go back for the other
    // where it is carried, and bring that down in its turn.
    if (h.phase === LOWERING && held && aboard < h.aboard) {
      this.#piles.correct(h.doorX, h.doorY, h.pile, lowered, h.n, tick);
      h.phase = AWAY;
      h.taken = 1;
      h.empty = true;
      h.left = TICK * slow;
    }
    h.aboard = dead ? 0 : aboard;
    const was = h.phase;
    if (want !== was && !(was === RISING && want === AWAY)) {
      h.phase = want;
      h.empty = false;
      if (want === REACHING) {
        h.order = ++this.#order;
        h.left = times.reach * TICK * slow;
      } else if (want === LIFTING) {
        // Its hands have closed on it: it is the pile's no longer. (They
        // may not have been seen to reach for it.)
        if (had === 0) this.#took(h, count, tick);
        h.down = 1;
        h.left = (times.lift * TICK + LATE) * slow;
      } else if (want === LOWERING) {
        h.order = ++this.#order;
        h.n = count;
        h.left = lowering(owner, own, h.good, tick) * TICK * slow;
      } else if (was === REACHING && held) {
        // Up and off with it between two rows.
        this.#took(h, count, tick);
        h.down = 1;
        h.left = LATE * slow;
      } else if (was === LOWERING && count === 0 && !dead) {
        // Its hands have left it: it is the pile's.
        h.down = 1;
        this.#piles.correct(h.doorX, h.doorY, h.pile, h.good, h.n, tick);
        h.phase = RISING;
        h.left = RISE * slow;
      } else if (was !== LIFTING) {
        // Left standing: it straightens, with what it had in hand.
        h.left = RISE * slow;
      }
    }
    // What it bends to: the load in the pile, or the place it will have.
    // Once it has the load, or has left it, that place is what it was.
    const setting = h.phase === LOWERING || (h.phase === AWAY && held);
    const ground = h.pile === Pile.ground;
    if (h.near === 0 && !handling) {
      h.fromX = drawnX;
      h.fromZ = drawnZ;
    }
    // Turned to go, or not yet to the pile: its stand is nobody's.
    if (h.heading === null && !handling) h.place = -1;
    if (ground) h.found = h.laid;
    else if (h.doorX < 0) h.found = false;
    else if (
      pile !== Pile.none &&
      !leaving &&
      h.phase !== LIFTING &&
      h.phase !== RISING
    ) {
      let found = true;
      const before = this.#before(id, h, setting);
      const n = setting ? Math.max(1, count) : 1;
      const first = setting ? before : -1 - before;
      const more = setting ? before + n : 0;
      // Turned to the pile: it has the stand it finds free there.
      if (h.place < 0 && (h.heading !== null || handling)) {
        h.place = this.#free(id, h, first, more);
      }
      for (let i = 0; i < n && found; i++) {
        found = this.#piles.slot(
          h.doorX,
          h.doorY,
          h.pile,
          h.good,
          setting ? first + i : first - i,
          more,
          h.fromX,
          h.fromZ,
          Math.max(0, h.place),
          h.slots[i]!,
        );
      }
      h.found = found;
      if (found) {
        h.standX = h.slots[0]!.standX - (h.doorX + 0.5);
        h.standZ = h.slots[0]!.standZ - (h.doorY + 0.5);
      } else {
        h.doorX = h.doorY = -1;
      }
    }
    const found = h.found;

    // Drawn off the sim's way and on to where it stands, the nearer the
    // door the more, and there before the sim is; and the same way back.
    let near = 0;
    let away = 0;
    h.offX = h.offZ = 0;
    if (!ground && h.doorX >= 0) {
      const fromX = x - (h.doorX + 0.5);
      const fromZ = z - (h.doorY + 0.5);
      away = Math.hypot(fromX, fromZ);
      const approach = Math.min(
        PILE_APPROACH,
        Math.max(
          APPROACH,
          LEAD + APPROACH_PER_ASIDE * Math.hypot(h.standX, h.standZ),
        ),
      );
      near = handling
        ? 1
        : Math.min(1, Math.max(0, (approach - away) / (approach - LEAD)));
      const ahead = away > 0 ? Math.min(1, (LEAD * near) / away) : 1;
      h.offX = h.standX * near - fromX * ahead;
      h.offZ = h.standZ * near - fromZ * ahead;
    }
    h.near = near;
    const there = near === 1;
    // How far it is drawn from where it will stand.
    const gap =
      h.doorX < 0
        ? Infinity
        : Math.hypot(
            h.doorX + 0.5 + h.standX - drawnX,
            h.doorY + 0.5 + h.standZ - drawnZ,
          );
    // Come to the pile to take from it or to set down on it, and standing
    // there before the sim says so: it bends already. Not with a load the
    // sim still has it carrying there (`due`).
    const early =
      h.phase === AWAY &&
      !h.empty &&
      there &&
      (gap <= AT_STAND || h.early) &&
      found &&
      pile !== Pile.none &&
      !leaving &&
      !dead &&
      !(held && h.due > 0);
    if (early && !h.early) {
      // The sim has it there at the pace it comes, and says so a tick after.
      const pace = dt > 0 ? (h.away - away) / dt : 0;
      const ticks = (pace > 0 ? Math.round(away / pace / TICK) : 0) + 1;
      const then = held
        ? lowering(owner, own, h.good, tick + ticks)
        : times.reach;
      // No sooner than the sim has it bend, having stepped round.
      h.left = Math.max((ticks + then * slow) * TICK, h.due);
    } else if (!early && h.early && h.phase === AWAY) {
      // Not wanted there after all.
      h.left = RISE * slow;
    }
    h.early = early;
    h.away = away;
    // Down to the load, or up from it, to be there as the phase ends.
    const to = h.empty
      ? isHeavy(h.good)
        ? BODY_HEAVY
        : BODY
      : early || h.phase === REACHING || h.phase === LOWERING
        ? 1
        : 0;
    if (h.left <= dt) h.down = to;
    else h.down += ((to - h.down) * dt) / h.left;
    h.left = Math.max(0, h.left - dt);
    if (h.phase === RISING && h.down === 0) h.phase = AWAY;
    h.busy = early || h.phase !== AWAY || h.down > 0;
    // Facing the pile from its last steps to it until it is all but up
    // again: it turns to go as it straightens. Once turned to the pile it
    // has its stand there (`place`), and that stand may be further off than
    // the best one it turned to: it stays turned.
    const arriving =
      pile !== Pile.none &&
      !leaving &&
      near > 0 &&
      (gap <= TURNS_WITHIN || h.place >= 0);
    const facing =
      early ||
      arriving ||
      // Drawn on its way again, it faces the way it goes.
      ((there || ground) &&
        ((h.phase !== AWAY && h.phase !== RISING) || h.down > TURNS_AWAY));
    h.heading = facing && found ? h.slots[0]!.heading : null;

    // How far down the load is: its hands are on top of it.
    const slot = h.slots[0]!;
    const feet = ground ? slot.y : this.#ground(slot.standX, slot.standZ);
    const up = (slot.y - feet + this.#height(h.good)) * METRES_PER_TILE;
    h.lift = found ? smooth(h.down) : 0;
    // A horse is led off as it stands: nobody bends for it.
    const led = h.good === Good.horse;
    h.stoop = held || led ? 0 : stoopFor(up) * h.lift;
    h.hoist =
      held && found && !led
        ? hoistAt(hoistFor(up), h.down, isHeavy(h.good) ? BODY_HEAVY : BODY)
        : 0;
    // Out of the pile and into the hand as that closes on it, and back as
    // it opens; a load on the ground where it was won lies there until
    // taken.
    if (!found || !held) h.taken = found && !dead ? 0 : 1;
    else if (h.phase === LOWERING) h.taken = Math.min(h.taken, h.left / TAKE);
    else h.taken = Math.min(1, h.taken + dt / TAKE);
    h.count = held ? count : ground && h.phase === REACHING && found ? 1 : 0;

    // Done with: gone from the pile with nothing more to do there.
    if (h.phase === AWAY && h.down === 0 && pile === Pile.none && near === 0) {
      this.#hands.delete(id);
      return null;
    }
    return h;
  }

  /**
   * Gives a load on the ground its place: behind whoever won it, drawn at
   * (x, z) on a floor `y` up and facing what it worked at (`heading`), so
   * that the load is clear of the trunk, the rock or the water and it turns
   * its back on them to take it up. Where it was first seen to lie, it
   * stays.
   */
  lay(hands: Hands, x: number, y: number, z: number, heading: number): void {
    const h = hands as Hand;
    if (h.pile !== Pile.ground || h.laid) return;
    h.laid = true;
    const way = heading + Math.PI;
    const slot = h.slots[0]!;
    slot.x = x + Math.sin(way) * REACH;
    slot.y = y;
    slot.z = z + Math.cos(way) * REACH;
    // Lying across the way it is faced, as in a pile it stands before.
    slot.turn = way;
    slot.standX = x;
    slot.standZ = z;
    slot.heading = way;
  }

  /** Which of the stands at its load (`index` and `more` as for
   * `Piles.slot`) nobody has who turned to a pile at that door before it:
   * the best, or the first beside it; and the best if they are all taken. */
  #free(id: EntityId, h: Hand, index: number, more: number): number {
    const at = this.#stand;
    for (let place = 0; place < STANDS; place++) {
      const found = this.#piles.slot(
        h.doorX,
        h.doorY,
        h.pile,
        h.good,
        index,
        more,
        h.fromX,
        h.fromZ,
        place,
        at,
      );
      if (!found) break;
      let free = true;
      for (const [other, o] of this.#hands) {
        if (other === id || o.place < 0 || this.#frame - o.seen > 1) continue;
        if (o.doorX !== h.doorX || o.doorY !== h.doorY) continue;
        const dx = o.doorX + 0.5 + o.standX - at.standX;
        const dz = o.doorY + 0.5 + o.standZ - at.standZ;
        if (Math.hypot(dx, dz) < STAND_ROOM) {
          free = false;
          break;
        }
      }
      if (free) return place;
    }
    return 0;
  }

  /** How many of the good at its pile are for others first: for those who
   * began to bend there before it did. */
  #before(id: EntityId, h: Hand, setting: boolean): number {
    let before = 0;
    const bending = setting ? LOWERING : REACHING;
    const order = h.phase === bending ? h.order : Infinity;
    for (const [other, o] of this.#hands) {
      if (other === id || o.phase !== bending) continue;
      if (this.#frame - o.seen > 1 || o.order > order) continue;
      if (o.doorX !== h.doorX || o.doorY !== h.doorY) continue;
      if (o.pile !== h.pile || o.good !== h.good) continue;
      before += setting ? o.n : 1;
    }
    return before;
  }

  /** `count` of the good have left the pile in its hands: the pile is told,
   * and where they lay is where they are drawn coming from. */
  #took(h: Hand, count: number, tick: number): void {
    if (h.pile === Pile.ground || h.doorX < 0) return;
    this.#piles.correct(h.doorX, h.doorY, h.pile, h.good, -count, tick);
    // The places just emptied are those the next set down there would take.
    for (let i = 0; i < Math.min(count, MOST_HANDLED); i++) {
      this.#piles.slot(
        h.doorX,
        h.doorY,
        h.pile,
        h.good,
        i,
        count,
        h.fromX,
        h.fromZ,
        Math.max(0, h.place),
        h.slots[i]!,
      );
    }
  }
}
