import {describe, expect, it} from 'vitest';
import {FIRE_WORK} from '../../tools/art/recipes/fireWork.ts';
import {TICK_MS} from '../sim/defs/time.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import {
  bringingOut,
  burnAdjust,
  CarryOut,
  CARRY_LEAD,
  cradles,
  draw,
  givesOf,
  haulOf,
  putDown,
  RAKE_LEAD,
  settle,
  settleFeed,
  takesOf,
  takeUp,
  type Burn,
  type HaulPile,
} from './carryOut.ts';
import type {PileSlot} from './pileSlot.ts';
import {postSpot, type Post} from './postSpot.ts';

const post: Post = {
  x: 10,
  y: 20,
  side: 1,
  facing: 0,
  floor: 0,
  turn: 0,
  worker: 7,
  marks: [
    {x: 0, y: 0, z: 0.3, heading: Math.PI, work: 0, seconds: 9},
    {x: 0, y: 0, z: 0.3, heading: Math.PI, work: 1, seconds: 7},
  ],
};

/** Ticks of a game second. */
const SECOND = 1000 / TICK_MS;

/** A burn that ends `endsAt` game seconds in. */
const burnOf = (endsAt: number): Burn => ({
  recipe: 0,
  rakes: true,
  feed: FIRE_WORK.kilnWood,
  doorX: 10,
  doorY: 21,
  gives: [Good.ash, Good.charcoal],
  progress01: 0.9,
  endsAt: endsAt * SECOND,
  down: 0,
  landed: false,
  since: 0,
  settles: 0,
  takes: [Good.log, Good.log],
  drawn: false,
  drawnAt: 0,
  fed: 0,
  feeds: 0,
});

/** The goods' pile half a tile out from the door, and the input pile half
 * a tile the other way, which count what is set down and taken up. */
function pileOf(): HaulPile {
  return {
    onPile(_x, _y, pile, _good, _index, _fromX, _fromZ, out) {
      const x = pile === Pile.outputs ? 10.5 : 9.5;
      Object.assign(out, {
        x,
        y: 0,
        z: 21.3,
        turn: 0,
        standX: x,
        standZ: 21.15,
        heading: 0,
      } satisfies PileSlot);
      return true;
    },
    setDown(burn) {
      burn.down++;
    },
    takeUp(burn) {
      takeUp(burn);
    },
  };
}

interface Frame {
  now: number;
  /** In hand, or 0. */
  held: number;
  /** How many were on the pile by then, and taken off the input pile. */
  down: number;
  fed: number;
  x: number;
  z: number;
}

/** A burner at `post` walked to where he is told, at the pace he would be,
 * from `from` to `to` game seconds; the sim puts the goods on the pile at
 * `lands`, and takes the next burn's logs off the input pile at `draws`. */
function watch(
  burn: Burn,
  from: number,
  to: number,
  lands: number,
  draws = Infinity,
): Frame[] {
  const carry = new CarryOut(
    pileOf(),
    () => 0.1,
    () => 0,
  );
  const at = postSpot(post, 0, true);
  let x = at.x;
  let z = at.y;
  const frames: Frame[] = [];
  const dt = 1 / 30;
  for (let now = from; now < to; now += dt) {
    if (now >= lands && !burn.landed && burn.down < 2) burn.landed = true;
    if (now >= draws) {
      draw(burn, Math.floor(now * SECOND));
      draws = Infinity;
    }
    carry.begin();
    const tick = Math.floor(now * SECOND);
    const hands = carry.step(1, burn, at, tick, 10.5, 20.5, x, z, dt);
    frames.push({
      now,
      held: hands && hands.count > 0 && hands.taken === 1 ? hands.good : 0,
      down: burn.down,
      fed: burn.fed,
      x,
      z,
    });
    const goX = 10.5 + (hands ? hands.offX : at.x - 10.5) - x;
    const goZ = 20.5 + (hands ? hands.offZ : at.y - 20.5) - z;
    const gap = Math.hypot(goX, goZ);
    const step = Math.min(1, (1.5 * dt) / (gap || 1));
    x += goX * step;
    z += goZ * step;
  }
  return frames;
}

describe('CarryOut', () => {
  it('has the workers of the carrying buildings, and nobody else, bring them in their arms', () => {
    expect(cradles('charcoalBurner')).toBe(true);
    expect(cradles('smelter')).toBe(true);
    expect(cradles('brewer')).toBe(true);
    expect(cradles('smith')).toBe(true);
    expect(cradles('groom')).toBe(true);
    expect(cradles('teaFarmer')).toBe(true);
    expect(cradles('teaMaster')).toBe(true);
    expect(cradles('farmer')).toBe(false);
    expect(cradles('carrier')).toBe(false);
  });

  it('brings out the main good last', () => {
    expect(givesOf(B.charcoalKiln)).toEqual([Good.ash, Good.charcoal]);
  });

  it('rakes the mouth out as the burn draws to its end', () => {
    const burn = burnOf(100);
    const work = (s: number) =>
      postSpot({...post, burn}, s, true, Math.floor(s * SECOND)).work;
    const lead = RAKE_LEAD / SECOND;
    for (let s = 100 - lead; s < 100; s += 0.5) expect(work(s)).toBe(0);
    const before = new Set<number>();
    for (let s = 50; s < 100 - lead; s += 0.5) before.add(work(s));
    expect([...before].sort((a, b) => a - b)).toEqual([0, 1]);
  });

  it('carries each good to the pile, the last as the sim has it there', () => {
    const burn = burnOf(100);
    const frames = watch(burn, 90, 110, 100);
    // Nothing in hand before it is time.
    expect(
      frames
        .filter(f => f.now < 100 - CARRY_LEAD / SECOND)
        .every(f => f.held === 0),
    ).toBe(true);
    // In hand: the ash, then nothing, then the charcoal.
    const held = frames.map(f => f.held);
    const runs = held.filter((g, i) => g !== held[i - 1]);
    expect(runs).toEqual([0, Good.ash, 0, Good.charcoal, 0]);
    // The ash is down ahead of the sim; the charcoal only once it lands.
    expect(burn.down).toBe(2);
    const ash = frames.find(f => f.down === 1)!;
    expect(ash.now).toBeLessThan(100);
    expect(frames.find(f => f.down === 2)!.now).toBeGreaterThanOrEqual(100);
    const charcoal = frames.filter(f => f.held === Good.charcoal);
    // Each is carried to the pile, out of the kiln.
    expect(charcoal.at(-1)!.z).toBeCloseTo(21.15, 1);
  });

  it('brings out what has landed already, late', () => {
    const burn = burnOf(Infinity);
    const frames = watch(burn, 0, 10, 0);
    expect(burn.down).toBe(2);
    expect(frames.some(f => f.held === Good.charcoal)).toBe(true);
  });

  it('drops the trip under way when the goods are settled without him', () => {
    const carry = new CarryOut(
      pileOf(),
      () => 0.1,
      () => 0,
    );
    const at = postSpot(post, 0, true);
    const burn = burnOf(100);
    burn.landed = true;
    const tick = 100 * SECOND;
    const hands = carry.step(1, burn, at, tick, 10.5, 20.5, at.x, at.y, 0.1);
    expect(hands).not.toBe(null);
    // A few steps: in the arm, not on the back.
    expect(hands!.arms).toBe(true);
    // The same burn, as the post that holds it has it.
    settle(burn, tick);
    expect(burn).toMatchObject({down: 0, landed: false, endsAt: Infinity});
    carry.begin();
    expect(carry.step(1, burn, at, tick, 10.5, 20.5, at.x, at.y, 0.1)).toBe(
      null,
    );
    expect(burnAdjust(burn, Pile.outputs, Good.charcoal)).toBe(0);
  });

  it('sets nothing down while the pile has no place for it', () => {
    const pile = pileOf();
    pile.onPile = () => false;
    const carry = new CarryOut(
      pile,
      () => 0.1,
      () => 0,
    );
    const at = postSpot(post, 0, true);
    const burn = burnOf(100);
    burn.landed = true;
    let x = at.x;
    let z = at.y;
    for (let now = 100; now < 130; now += 1 / 30) {
      carry.begin();
      const tick = Math.floor(now * SECOND);
      const hands = carry.step(1, burn, at, tick, 10.5, 20.5, x, z, 1 / 30);
      if (hands) {
        x = 10.5 + hands.offX;
        z = 20.5 + hands.offZ;
      }
    }
    expect(burn.down).toBe(0);
  });

  it('waits for the next burn once all are down', () => {
    const burn = burnOf(100);
    const tick = 100 * SECOND;
    expect(putDown(burn)).toBe(false);
    burn.landed = true;
    expect(putDown(burn)).toBe(true);
    expect(burn).toMatchObject({down: 0, landed: false});
    // Not the same burn's goods again before the next is measured.
    expect(bringingOut(burn, tick)).toBe(false);
  });

  it('fetches each log the burn takes, after bringing its goods out', () => {
    expect(takesOf(B.charcoalKiln)).toEqual([Good.log, Good.log]);
    expect(takesOf(B.sakeBrewery)).toEqual([Good.rice, Good.rice]);
    expect(givesOf(B.tatara)).toEqual([Good.steel, Good.pigIron, Good.pigIron]);
    expect(haulOf(B.tatara).rakes).toBe(false);
    // A smithy brings what the recipe in hand gives; a horse is no load.
    expect(new Set(takesOf(B.smithy, 0))).toEqual(
      new Set([Good.pigIron, Good.charcoal]),
    );
    expect(givesOf(B.smithy, 1)).toEqual([Good.shovel]);
    const matchlock = takesOf(B.smithy, 8);
    expect(matchlock.filter(g => g === Good.pigIron)).toHaveLength(2);
    expect(matchlock.filter(g => g === Good.charcoal)).toHaveLength(1);
    expect(givesOf(B.stable)).toEqual([]);
    // A plantation's load is a good of its crop; a tea house only takes in.
    expect(givesOf(B.teaPlantation)).toEqual([Good.tea]);
    expect(takesOf(B.teaPlantation)).toEqual([]);
    expect(givesOf(B.teaHouse)).toEqual([]);
    expect(takesOf(B.teaHouse)).toEqual([Good.tea]);
    expect(takesOf(B.stable)).toEqual([
      Good.straw,
      Good.straw,
      Good.straw,
      Good.straw,
    ]);
    const burn = burnOf(100);
    // The goods land, and the next burn takes its logs a tick later.
    const frames = watch(burn, 90, 130, 100, 100.1);
    const held = frames.map(f => f.held);
    const runs = held.filter((g, i) => g !== held[i - 1]);
    expect(runs).toEqual([
      0,
      Good.ash,
      0,
      Good.charcoal,
      0,
      Good.log,
      0,
      Good.log,
      0,
    ]);
    // Each log is taken up at the input pile and carried to the wood stack
    // at his side, from where he works.
    const logs = frames.filter(f => f.held === Good.log);
    expect(Math.hypot(logs[0]!.x - 9.5, logs[0]!.z - 21.15)).toBeLessThan(0.05);
    const at = postSpot(post, 0, true);
    expect(
      Math.hypot(logs.at(-1)!.x - at.x, logs.at(-1)!.z - at.y),
    ).toBeLessThan(0.05);
    // None is left on the input pile for him, and none taken up twice.
    expect(burn).toMatchObject({drawn: false, fed: 0, feeds: 0});
    expect(Math.max(...frames.map(f => f.fed))).toBe(1);
  });

  it('draws on the input pile the logs not yet taken up', () => {
    const burn = burnOf(Infinity);
    expect(burnAdjust(burn, Pile.inputs, Good.log)).toBe(0);
    draw(burn, 0);
    expect(burnAdjust(burn, Pile.inputs, Good.log)).toBe(2);
    takeUp(burn);
    expect(burnAdjust(burn, Pile.inputs, Good.log)).toBe(1);
    takeUp(burn);
    expect(burnAdjust(burn, Pile.inputs, Good.log)).toBe(0);
    expect(burnAdjust(burn, Pile.outputs, Good.log)).toBe(0);
  });

  it('drops the fetch under way when the logs are settled without him', () => {
    const carry = new CarryOut(
      pileOf(),
      () => 0.1,
      () => 0,
    );
    const at = postSpot(post, 0, true);
    const burn = burnOf(Infinity);
    draw(burn, 0);
    expect(carry.step(1, burn, at, 0, 10.5, 20.5, at.x, at.y, 0.1)).not.toBe(
      null,
    );
    settleFeed(burn);
    expect(burnAdjust(burn, Pile.inputs, Good.log)).toBe(0);
    carry.begin();
    expect(carry.step(1, burn, at, 0, 10.5, 20.5, at.x, at.y, 0.1)).toBe(null);
  });

  it('has nothing to do while the burn is young', () => {
    const carry = new CarryOut(
      pileOf(),
      () => 0.1,
      () => 0,
    );
    const at = postSpot(post, 0, true);
    const burn = burnOf(100);
    const tick = 50 * SECOND;
    expect(carry.step(1, burn, at, tick, 10.5, 20.5, at.x, at.y, 0.1)).toBe(
      null,
    );
  });

  it('draws on the pile what is set down, not what is not', () => {
    const burn = burnOf(100);
    burn.down = 1;
    expect(burnAdjust(burn, Pile.outputs, Good.ash)).toBe(1);
    expect(burnAdjust(burn, Pile.outputs, Good.charcoal)).toBe(0);
    burn.landed = true;
    expect(burnAdjust(burn, Pile.outputs, Good.ash)).toBe(0);
    expect(burnAdjust(burn, Pile.outputs, Good.charcoal)).toBe(-1);
  });
});
