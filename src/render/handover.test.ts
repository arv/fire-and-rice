/** Goods changing hands as the view follows them in the unit rows: that the
 * pile is told when a hand closes and when it opens, and that whoever is
 * sent on at once still finishes at the pile it is at. */
import {describe, expect, it} from 'vitest';
import {handlingOf} from '../sim/defs/handling.ts';
import {TICK_MS} from '../sim/defs/time.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import * as Job from '../sim/ids/professionIdEnum.ts';
import type {EntityId, GoodId, Owner, PileId} from '../sim/ids/types.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import {HOIST_DOWN} from './art/carryClips.ts';
import {Handover, type Hands} from './handover.ts';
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

/** Piles that lie a little east of their door, with whoever handles them
 * standing south of the load and facing north. */
function piles(): Piles & {told: Told[]; asked: [number, number][]} {
  const told: Told[] = [];
  const asked: [number, number][] = [];
  return {
    told,
    asked,
    slot(
      doorX,
      doorY,
      _pile,
      _good,
      _index,
      _more,
      _fromX,
      _fromZ,
      out: PileSlot,
    ) {
      asked.push([doorX, doorY]);
      out.x = doorX + 0.9;
      out.y = 0;
      out.z = doorY + 0.5;
      out.turn = 0;
      out.standX = out.x;
      out.standZ = out.z + REACH;
      out.heading = Math.PI;
      return true;
    },
    correct(doorX, doorY, pile, good, delta) {
      told.push({doorX, doorY, pile, good, delta});
    },
  };
}

/** One carrier, seen frame by frame as its rows change. */
function carrier(slow = 1) {
  const p = piles();
  const handover = new Handover(
    p,
    () => 0.1,
    () => 0,
    slow,
  );
  let tick = 100;
  return {
    piles: p,
    /** `seconds` of the game with its row as given: at (x, z), doing
     * `action` at a pile of the door (dx, dz) tiles off, with `count` in
     * hand. The last frame's hands. */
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
    ): Hands | null {
      let hands: Hands | null = null;
      const dx = doorX + 0.5 - x;
      const dz = doorZ + 0.5 - z;
      const far = Math.hypot(dx, dz);
      tick++;
      for (let t = 0; t < seconds - 1e-9; t += FRAME) {
        handover.begin();
        hands = handover.see(
          ID,
          OWNER,
          Job.none,
          action,
          pile,
          Good.charcoal,
          count,
          x,
          z,
          x,
          z,
          far > 0 ? Math.atan2(dx, dz) : null,
          far,
          still,
          tick,
          FRAME,
        );
        handover.end();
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
