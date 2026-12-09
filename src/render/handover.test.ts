/** Goods changing hands as the view follows them in the unit rows: that the
 * pile is told when a hand closes and when it opens, and that whoever is
 * sent on at once still finishes at the pile it is at. */
import {describe, expect, it} from 'vitest';
import {unitRow} from '../protocol/snapshot.ts';
import {firstChain, village} from '../sim/debug/scenario.ts';
import {
  handlingOf,
  HOME_CARRY_TICKS,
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
import * as Action from '../sim/ids/unitActionEnum.ts';
import {handled} from '../sim/systems/handling.ts';
import {tickWorld} from '../sim/tick.ts';
import {isDead} from '../sim/world.ts';
import {HOIST_DOWN} from './art/carryClips.ts';
import {Handover, lowering, type Hands} from './handover.ts';
import {REACH, type Piles, type PileSlot} from './pileSlot.ts';

const TICK = TICK_MS / 1000;
const FRAME = 1 / 60;
const ID = 7 as EntityId;
const OWNER = 0 as Owner;

interface Told {
  doorX: number;
  doorY: number;
  pile: PileId;
  good: GoodId;
  delta: number;
}

/** Where a pile's load lies, east of the middle of its door's tile: what a
 * building takes in lies west of its door, and the rest east. */
const lies = (pile: PileId): number => (pile === Pile.inputs ? -0.4 : 0.4);
/** Tiles a second it is drawn stepping to a pile while the sim has it
 * standing (people.ts). */
const PACE = 1.5;

/** Tiles east of the best stand at a load that the next is, and the one
 * after that as far again. */
const BESIDE = 0.2;

/** Piles that lie a little to the side of their door, with whoever handles
 * them standing south of the load and facing north. */
function piles(): Piles & {told: Told[]; asked: [number, number][]} {
  const told: Told[] = [];
  const asked: [number, number][] = [];
  return {
    told,
    asked,
    slot(
      doorX,
      doorY,
      pile,
      _good,
      _index,
      _more,
      _fromX,
      _fromZ,
      place,
      out: PileSlot,
    ) {
      asked.push([doorX, doorY]);
      out.x = doorX + 0.5 + lies(pile);
      out.y = 0;
      out.z = doorY + 0.5;
      out.turn = 0;
      out.standX = out.x + place * BESIDE;
      out.standZ = out.z + REACH;
      out.heading = Math.PI;
      return true;
    },
    correct(doorX, doorY, pile, good, delta) {
      told.push({doorX, doorY, pile, good, delta});
    },
  };
}

/** One carrier, seen frame by frame as its rows change; or a worker of
 * `profession` with `good`. */
function carrier(
  slow = 1,
  profession: ProfessionId = Job.none,
  good: GoodId = Good.charcoal,
) {
  const p = piles();
  const handover = new Handover(
    p,
    () => 0.1,
    () => 0,
    slow,
  );
  let tick = 100;
  let hands: Hands | null = null;
  // Where it is drawn: where its hands want it, as soon as it can be.
  let drawnX = NaN;
  let drawnZ = NaN;
  return {
    piles: p,
    drawn: (): [number, number] => [drawnX, drawnZ],
    /** `seconds` of the game with its row as given: at (x, z), doing
     * `action` at a pile of the door (dx, dz) tiles off, with `count` in
     * hand; `still` if the sim has it standing, and it is drawn stepping to
     * where it is wanted at its own pace. The last frame's hands. */
    see(
      seconds: number,
      action: number,
      pile: PileId,
      count: number,
      x: number,
      z: number,
      doorX: number,
      doorZ: number,
      still = true,
      /** What it has in hand, if not the carrier's own good, and all it has
       * with it, the load in hand and a second. */
      what: GoodId = good,
      aboard = count,
    ): Hands | null {
      const dx = doorX + 0.5 - x;
      const dz = doorZ + 0.5 - z;
      const far = Math.hypot(dx, dz);
      tick++;
      if (Number.isNaN(drawnX)) [drawnX, drawnZ] = [x, z];
      for (let t = 0; t < seconds - 1e-9; t += FRAME) {
        handover.begin();
        hands = handover.see(
          ID,
          OWNER,
          profession,
          action,
          pile,
          what,
          count,
          x,
          z,
          x,
          z,
          drawnX,
          drawnZ,
          far > 0 ? Math.atan2(dx, dz) : null,
          far,
          tick,
          FRAME,
          aboard,
        );
        handover.end();
        const gapX = x + (hands?.offX ?? 0) - drawnX;
        const gapZ = z + (hands?.offZ ?? 0) - drawnZ;
        const gap = Math.hypot(gapX, gapZ);
        const most = still ? PACE * FRAME : Infinity;
        const share = gap > most ? most / gap : 1;
        drawnX += gapX * share;
        drawnZ += gapZ * share;
      }
      return hands;
    },
  };
}

const times = handlingOf(Good.charcoal);

describe('a load changing hands', () => {
  it('leaves the pile as the hand closes on it, and joins one as it opens', () => {
    const c = carrier();
    // Standing at the door of (10, 10), bending to what lies there.
    c.see(
      times.reach * TICK,
      Action.pickUp,
      Pile.outputs,
      0,
      10.5,
      10.5,
      10,
      10,
    );
    expect(c.piles.told).toEqual([]);
    const lifting = c.see(
      TICK,
      Action.pickUp,
      Pile.outputs,
      1,
      10.5,
      10.5,
      10,
      10,
    );
    expect(c.piles.told).toEqual([
      {
        doorX: 10,
        doorY: 10,
        pile: Pile.outputs,
        good: Good.charcoal,
        delta: -1,
      },
    ]);
    // In the hand, and drawn there from the first frame.
    expect(lifting!.count).toBe(1);
    expect(lifting!.hoist).toBeGreaterThan(HOIST_DOWN);

    // At another door it sets the load down: the pile has it only when the
    // row says its hands are empty.
    c.see(1, Action.walk, Pile.none, 1, 30.5, 30.5, 30, 30, false);
    c.see(0.2, Action.putDown, Pile.inputs, 1, 20.5, 20.5, 20, 20);
    expect(c.piles.told).toHaveLength(1);
    c.see(TICK, Action.idle, Pile.none, 0, 20.5, 20.5, 20, 20);
    expect(c.piles.told[1]).toEqual({
      doorX: 20,
      doorY: 20,
      pile: Pile.inputs,
      good: Good.charcoal,
      delta: 1,
    });
  });

  it('sets two loads down one after the other, the second from its place', () => {
    const c = carrier();
    const {ash, charcoal} = Good;
    // Ash in hand and charcoal beside it, brought to one door.
    c.see(1, Action.walk, Pile.none, 1, 30.5, 30.5, 30, 30, false, ash, 2);
    c.see(
      0.2,
      Action.putDown,
      Pile.inputs,
      1,
      20.5,
      20.5,
      20,
      20,
      true,
      ash,
      2,
    );
    expect(c.piles.told).toHaveLength(0);
    // The next rows have the charcoal in hand: its hands were never seen
    // empty, but the ash is on the pile.
    const back = c.see(
      TICK,
      Action.idle,
      Pile.none,
      1,
      20.5,
      20.5,
      20,
      20,
      true,
      charcoal,
      1,
    )!;
    expect(c.piles.told[0]).toEqual({
      doorX: 20,
      doorY: 20,
      pile: Pile.inputs,
      good: ash,
      delta: 1,
    });
    // Still bent to the pile, its empty hands back where the charcoal is
    // carried, which has not moved.
    expect(back.empty).toBe(true);
    expect(back.taken).toBe(1);
    expect(back.hoist).toBeGreaterThan(0);
    expect(back.hoist).toBeLessThanOrEqual(HOIST_DOWN + 0.01);
    // Then down with the charcoal, from there.
    const lowering = c.see(
      0.1,
      Action.putDown,
      Pile.inputs,
      1,
      20.5,
      20.5,
      20,
      20,
      true,
      charcoal,
      1,
    )!;
    expect(lowering.empty).toBe(false);
    expect(lowering.hoist).toBeGreaterThan(HOIST_DOWN);
    c.see(
      TICK,
      Action.idle,
      Pile.none,
      0,
      20.5,
      20.5,
      20,
      20,
      true,
      charcoal,
      0,
    );
    expect(c.piles.told[1]).toEqual({
      doorX: 20,
      doorY: 20,
      pile: Pile.inputs,
      good: charcoal,
      delta: 1,
    });
  });

  it('stands at the pile, facing it, from the reach until it is up', () => {
    const c = carrier();
    const reaching = c.see(
      times.reach * TICK,
      Action.pickUp,
      Pile.outputs,
      0,
      10.5,
      10.5,
      10,
      10,
    )!;
    // Off the middle of the door's tile and on to where it stands.
    expect(10.5 + reaching.offX).toBeCloseTo(10.9, 6);
    expect(10.5 + reaching.offZ).toBeCloseTo(10.5 + REACH, 6);
    expect(reaching.heading).toBe(Math.PI);
    expect(reaching.stoop).toBeGreaterThan(0);
    expect(reaching.hoist).toBe(0);
  });

  it('finishes at the pile it took from before it makes for the next', () => {
    const c = carrier();
    c.see(
      times.reach * TICK,
      Action.pickUp,
      Pile.outputs,
      0,
      10.5,
      10.5,
      10,
      10,
    );
    c.see(
      times.lift * TICK,
      Action.pickUp,
      Pile.outputs,
      1,
      10.5,
      10.5,
      10,
      10,
    );
    c.piles.asked.length = 0;
    // Sent to a door three tiles east, whose pile its row names at once:
    // it is still coming up from this one.
    const rising = c.see(
      2 * FRAME,
      Action.walk,
      Pile.inputs,
      1,
      10.52,
      10.5,
      13,
      10,
      false,
    )!;
    expect(rising.hoist).toBeGreaterThan(0);
    expect(10.52 + rising.offX).toBeCloseTo(10.9, 6);
    expect(rising.heading).toBe(Math.PI);
    expect(c.piles.asked).toEqual([]);
    // Up, and nearer the next door than this one: now it is that pile's.
    let x = 10.52;
    let hands: Hands | null = rising;
    for (let i = 0; i < 120; i++) {
      x += 1.25 * FRAME;
      hands = c.see(FRAME, Action.walk, Pile.inputs, 1, x, 10.5, 13, 10, false);
    }
    expect(hands!.hoist).toBe(0);
    expect(c.piles.asked.at(-1)).toEqual([13, 10]);
    // Nothing more left or joined a pile for that.
    expect(c.piles.told).toHaveLength(1);
  });

  it('comes up in two movements: the hand with the load, then the body', () => {
    const c = carrier();
    c.see(
      times.reach * TICK,
      Action.pickUp,
      Pile.outputs,
      0,
      10.5,
      10.5,
      10,
      10,
    );
    const shares: number[] = [];
    for (let i = 0; i < 120; i++) {
      // Walked off by the sim once the lift's ticks are over.
      const h =
        i < times.lift * 3
          ? c.see(FRAME, Action.pickUp, Pile.outputs, 1, 10.5, 10.5, 10, 10)
          : c.see(FRAME, Action.walk, Pile.none, 1, 10.5, 10.5, 10, 10, false);
      shares.push(h?.hoist ?? 0);
    }
    // Never back down, and up in the end.
    for (let i = 1; i < shares.length; i++) {
      expect(shares[i]!).toBeLessThanOrEqual(shares[i - 1]! + 1e-9);
    }
    expect(shares.at(-1)).toBe(0);
    // Still for a moment with the load on its place, before it rises.
    const steps = shares.slice(1).map((s, i) => shares[i]! - s);
    const settling = shares.findIndex(s => s <= HOIST_DOWN + 1e-3);
    expect(steps[settling]!).toBeLessThan(Math.max(...steps) / 4);
  });

  it('handed a load at the door it stands at, steps round to the pile before it bends', () => {
    const c = carrier();
    const at = [Pile.outputs, 0, 10.5, 10.5, 10, 10] as const;
    // It has set a load down with what the building takes in, and is at
    // once sent for what the building made: the same door, another pile.
    c.see(0.6, Action.putDown, Pile.inputs, 1, 10.5, 10.5, 10, 10);
    expect(c.drawn()[0]).toBeCloseTo(10.5 + lies(Pile.inputs), 6);
    const stand = 10.5 + lies(Pile.outputs);
    let rose = false;
    let stood = 0;
    const frames = Math.round((STEP_TO_PILE * TICK) / FRAME);
    for (let i = 0; i < frames; i++) {
      const before = c.drawn()[0];
      const h = c.see(FRAME, Action.idle, ...at)!;
      // Up from the one before it sets off, and not down again on the way.
      if (c.drawn()[0] !== before) rose = true;
      if (rose && Math.abs(c.drawn()[0] - stand) > 0.02) {
        expect(h.stoop).toBe(0);
      }
      if (Math.abs(c.drawn()[0] - stand) < 1e-9) stood++;
    }
    // The first load joined its pile; the next is not in hand yet.
    expect(c.piles.told).toEqual([
      {doorX: 10, doorY: 10, pile: Pile.inputs, good: Good.charcoal, delta: 1},
    ]);
    // There in good time, and bending to it by now.
    expect(stood).toBeGreaterThan(0);
    const bending = c.see(FRAME, Action.idle, ...at)!;
    expect(bending.stoop).toBeGreaterThan(0);
    expect(bending.lift).toBeLessThan(1);
    // Its hands are on the load as the sim says they close on it.
    const reaching = c.see(times.reach * TICK, Action.pickUp, ...at)!;
    expect(reaching.lift).toBeCloseTo(1, 6);
    c.see(TICK, Action.pickUp, Pile.outputs, 1, 10.5, 10.5, 10, 10);
    expect(c.piles.told[1]).toEqual({
      doorX: 10,
      doorY: 10,
      pile: Pile.outputs,
      good: Good.charcoal,
      delta: -1,
    });
  });

  it('tells the piles of hands it was never shown on them, on a fast game', () => {
    // Four ticks to each row that is drawn: the two a light load is lowered
    // in can fall between. It is empty-handed when next seen.
    const down = carrier();
    down.see(0.2, Action.walk, Pile.inputs, 1, 20.5, 21.4, 20, 20, false);
    expect(down.piles.told).toEqual([]);
    down.see(TICK, Action.idle, Pile.none, 0, 20.5, 20.5, 20, 20);
    const joined = {
      doorX: 20,
      doorY: 20,
      pile: Pile.inputs,
      good: Good.charcoal,
      delta: 1,
    };
    expect(down.piles.told).toEqual([joined]);
    down.see(0.5, Action.idle, Pile.none, 0, 20.5, 20.5, 20, 20);
    expect(down.piles.told).toEqual([joined]);

    // So can the two it bends to one in: it is lifting it when next seen.
    const up = carrier();
    up.see(0.2, Action.walk, Pile.outputs, 0, 10.5, 11.4, 10, 10, false);
    up.see(TICK, Action.pickUp, Pile.outputs, 1, 10.5, 10.5, 10, 10);
    const left = {
      doorX: 10,
      doorY: 10,
      pile: Pile.outputs,
      good: Good.charcoal,
      delta: -1,
    };
    expect(up.piles.told).toEqual([left]);
    up.see(0.5, Action.walk, Pile.none, 1, 10.5, 11.5, 10, 10, false);
    expect(up.piles.told).toEqual([left]);

    // Or, where a frame was long in coming, off with it already.
    const off = carrier();
    off.see(0.2, Action.walk, Pile.outputs, 0, 10.5, 11.4, 10, 10, false);
    off.see(TICK, Action.walk, Pile.none, 1, 10.5, 11.0, 10, 10, false);
    expect(off.piles.told).toEqual([left]);

    // Whoever is first seen with a load in hand says nothing of a pile: the
    // buildings may have it so already.
    const first = carrier();
    first.see(TICK, Action.pickUp, Pile.outputs, 1, 10.5, 10.5, 10, 10);
    first.see(0.5, Action.walk, Pile.inputs, 1, 20.5, 21.4, 20, 20, false);
    expect(first.piles.told).toEqual([]);

    // Nor one whose load is gone while it is still on its way to the door:
    // that was not set down there.
    const far = carrier();
    far.see(0.2, Action.walk, Pile.inputs, 1, 20.5, 23.5, 20, 20, false);
    far.see(TICK, Action.idle, Pile.none, 0, 20.5, 23.5, 20, 20);
    expect(far.piles.told).toEqual([]);
  });

  it('leaves its load on the pile the sim has it at as its hands open', () => {
    const material = {
      doorX: 20,
      doorY: 20,
      pile: Pile.materials,
      good: Good.charcoal,
      delta: 1,
    };
    // An upgrade is begun as it lowers a load for the building's own use:
    // the sim makes it the upgrade's material, and its rows say so.
    const lowering = carrier();
    lowering.see(0.05, Action.putDown, Pile.inputs, 1, 20.5, 20.5, 20, 20);
    lowering.see(0.05, Action.putDown, Pile.materials, 1, 20.5, 20.5, 20, 20);
    lowering.see(TICK, Action.idle, Pile.none, 0, 20.5, 20.5, 20, 20);
    expect(lowering.piles.told).toEqual([material]);

    // And as it comes to the pile, bending to it already.
    const coming = carrier();
    coming.see(0.4, Action.walk, Pile.inputs, 1, 20.5, 20.6, 20, 20, false);
    coming.see(0.05, Action.walk, Pile.materials, 1, 20.5, 20.5, 20, 20, false);
    coming.see(0.1, Action.putDown, Pile.materials, 1, 20.5, 20.5, 20, 20);
    coming.see(TICK, Action.idle, Pile.none, 0, 20.5, 20.5, 20, 20);
    expect(coming.piles.told).toEqual([material]);
  });

  it('carries what it won under its own roof to the stack before it lowers it', () => {
    // An iron-sand pit's digger, whom the sim has at its door throughout.
    const c = carrier(1, Job.digger, Good.ironSand);
    const own = handlingOf(Good.ironSand, true);
    const at = [Pile.outputs, 1, 10.5, 10.5, 10, 10] as const;
    const stand = 10.5 + lies(Pile.outputs);
    // Up with its load, and the stack is where it is bound: the sim gives it
    // the time to be seen carrying it there, and only then has it lower it.
    const frames = Math.round((HOME_CARRY_TICKS * TICK) / FRAME);
    let stood = 0;
    for (let i = 0; i < frames; i++) {
      const h = c.see(FRAME, Action.idle, ...at)!;
      // (The frame the row changes on is either's.)
      if (i < frames - 1) expect(h.lift).toBe(0);
      if (Math.abs(c.drawn()[0] - stand) < 1e-9) stood++;
    }
    // There in good time, standing with its load.
    expect(stood).toBeGreaterThan(frames / 4);
    const down = c.see(own.lower * TICK, Action.putDown, ...at)!;
    expect(down.lift).toBeCloseTo(1, 6);
    expect(c.piles.told).toEqual([]);
    c.see(TICK, Action.idle, Pile.none, 0, 10.5, 10.5, 10, 10);
    expect(c.piles.told).toEqual([
      {doorX: 10, doorY: 10, pile: Pile.outputs, good: Good.ironSand, delta: 1},
    ]);
  });

  it('stands beside whoever is at the pile already, and in that place once it has gone', () => {
    const handover = new Handover(
      piles(),
      () => 0.1,
      () => 0,
    );
    let tick = 100;
    const offs = new Map<number, number>();
    /** A tick with each of `who` at the door of (10, 10): [id, action,
     * count in hand]. */
    const see = (...who: [number, number, number][]): void => {
      tick++;
      for (let t = 0; t < TICK - 1e-9; t += FRAME) {
        handover.begin();
        for (const [id, action, count] of who) {
          const going = action === Action.walk;
          const hands = handover.see(
            id as EntityId,
            OWNER,
            Job.none,
            action,
            going ? Pile.none : Pile.outputs,
            Good.charcoal,
            count,
            10.5,
            10.5,
            10.5,
            10.5,
            10.5 + (offs.get(id) ?? 0),
            10.5 + REACH,
            null,
            0,
            tick,
            FRAME,
          );
          if (hands) offs.set(id, hands.offX);
        }
        handover.end();
      }
    };
    const east = lies(Pile.outputs);
    // Two bend to the pile in the same tick: the second beside the first.
    for (let i = 0; i < times.reach; i++) {
      see([1, Action.pickUp, 0], [2, Action.pickUp, 0]);
    }
    expect(offs.get(1)).toBeCloseTo(east, 6);
    expect(offs.get(2)).toBeCloseTo(east + BESIDE, 6);
    // The first has its load and turns to go; the second stays where it is,
    // and a third has the first's place.
    for (let i = 0; i < times.lift; i++) {
      see([1, Action.pickUp, 1], [2, Action.pickUp, 0]);
    }
    for (let i = 0; i < 20; i++) {
      see([1, Action.walk, 1], [2, Action.pickUp, 0]);
    }
    see([1, Action.walk, 1], [2, Action.pickUp, 0], [3, Action.pickUp, 0]);
    expect(offs.get(2)).toBeCloseTo(east + BESIDE, 6);
    expect(offs.get(3)).toBeCloseTo(east, 6);
  });

  it('keeps the stand it turned to, where the best is taken', () => {
    const handover = new Handover(
      piles(),
      () => 0.1,
      () => 0,
    );
    const east = lies(Pile.outputs);
    // One bends to the pile at the door of (10, 10), and another walks up
    // to that door from the south, drawn as people.ts draws it: after where
    // its hands want it, no faster than half as fast again as it walks.
    const speed = 1;
    let z = 12.5;
    let drawnX = 10.5;
    let drawnZ = z;
    let turned = false;
    let turnedBack = 0;
    let hands: Hands | null = null;
    for (let tick = 101; z > 10.5; tick++) {
      for (let t = 0; t < TICK - 1e-9; t += FRAME) {
        z = Math.max(10.5, z - speed * FRAME);
        handover.begin();
        handover.see(
          1 as EntityId,
          OWNER,
          Job.none,
          Action.pickUp,
          Pile.outputs,
          Good.charcoal,
          0,
          10.5,
          10.5,
          10.5,
          10.5,
          10.5 + east,
          10.5 + REACH,
          null,
          0,
          tick,
          FRAME,
        );
        hands = handover.see(
          2 as EntityId,
          OWNER,
          Job.none,
          Action.walk,
          Pile.outputs,
          Good.charcoal,
          0,
          10.5,
          z,
          10.5,
          z,
          drawnX,
          drawnZ,
          Math.PI,
          z - 10.5,
          tick,
          FRAME,
        );
        handover.end();
        const gapX = 10.5 + hands!.offX - drawnX;
        const gapZ = z + hands!.offZ - drawnZ;
        const gap = Math.hypot(gapX, gapZ);
        const most = speed * 1.5 * FRAME;
        const share = gap > most ? most / gap : 1;
        drawnX += gapX * share;
        drawnZ += gapZ * share;
        const facing = hands!.heading !== null;
        if (turned && !facing) turnedBack++;
        turned = facing;
      }
    }
    // Once turned to the pile it stays so, and it stands beside the first.
    expect(turned).toBe(true);
    expect(turnedBack).toBe(0);
    expect(hands!.offX).toBeCloseTo(east + BESIDE, 6);
  });

  it('takes its time behind the menu, whose people do not hurry', () => {
    const quick = carrier();
    const slow = carrier(3);
    for (const c of [quick, slow]) {
      c.see(
        times.reach * TICK * 3,
        Action.pickUp,
        Pile.outputs,
        0,
        10.5,
        10.5,
        10,
        10,
      );
    }
    const after = 0.3;
    const a = quick.see(
      after,
      Action.pickUp,
      Pile.outputs,
      1,
      10.5,
      10.5,
      10,
      10,
    )!;
    const b = slow.see(
      after,
      Action.pickUp,
      Pile.outputs,
      1,
      10.5,
      10.5,
      10,
      10,
    )!;
    expect(b.hoist).toBeGreaterThan(a.hoist);
  });
});

describe('how long a load is set down for', () => {
  it('is what the rows of the sim go on to say', () => {
    // A village at its first buildings for four minutes: carriers stopping
    // at every tick of their seat's turn, and gatherers home with a load.
    const v = village(30);
    const {world} = v;
    tickWorld(
      world,
      firstChain(v).map(cmd => ({playerId: 0, cmd})),
    );
    // By unit: the tick of the first rows to say it sets its load down, and
    // how many have said so since.
    const lowers = new Map<
      EntityId,
      {first: number; rows: number; good: GoodId}
    >();
    const seen = {carrier: 0, gatherer: 0};
    const wrong: string[] = [];
    for (let t = 0; t < 4 * 60 * 20; t++) {
      tickWorld(world, []);
      for (const u of world.units.values()) {
        if (isDead(u) || u.inside) continue;
        const row = unitRow(u, handled(world, u));
        const run = lowers.get(u.id);
        if (row.action === Action.putDown) {
          if (run) run.rows++;
          else {
            const good = row.carryGood as GoodId;
            lowers.set(u.id, {first: world.tick, rows: 1, good});
          }
          continue;
        }
        if (!run) continue;
        lowers.delete(u.id);
        // Its hands have left it, if nothing came between.
        if (row.carryCount !== 0) continue;
        const own = u.profession !== Job.none;
        seen[own ? 'gatherer' : 'carrier']++;
        const said = lowering(u.owner, own, run.good, run.first);
        if (said !== run.rows) {
          wrong.push(
            `${own ? 'gatherer' : 'carrier'} at ${run.first}: said ${said}, was ${run.rows}`,
          );
        }
      }
    }
    expect(seen.carrier).toBeGreaterThan(20);
    expect(seen.gatherer).toBeGreaterThan(5);
    expect(wrong).toEqual([]);
  });
});
