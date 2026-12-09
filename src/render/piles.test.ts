import {describe, expect, it} from 'vitest';

import type {GoodAmounts} from '../sim/defs/goods.ts';
import type {GoodId} from '../sim/ids/types.ts';
import {
  INPUT_PILE,
  layPile,
  OUTPUT_PILE,
  type PileItem,
  type PileShape,
  type PileSpec,
} from './piles.ts';

/** Kinds of good of a few shapes: long ones one abreast, small ones three. */
const SPECS: readonly PileSpec[] = [
  {width: 0.3, depth: 0.12, step: 0.1, abreast: 2, layers: 3},
  {width: 0.16, depth: 0.16, step: 0.12, abreast: 3, layers: 2},
  {width: 0.42, depth: 0.1, step: 0.08, abreast: 1, layers: 4},
  {width: 0.2, depth: 0.2, step: 0.15, abreast: 2, layers: 2},
];
const KINDS = 6;
const specs = (good: GoodId): PileSpec => SPECS[good % SPECS.length]!;

/** A small deterministic generator, so that a failure can be run again. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Where the nth laid of each good lies. */
function places(items: readonly PileItem[]): Map<string, string> {
  const seen = new Map<GoodId, number>();
  const out = new Map<string, string>();
  for (const i of items) {
    const n = seen.get(i.good) ?? 0;
    seen.set(i.good, n + 1);
    out.set(`${i.good}#${n}`, `${i.along},${i.level},${i.out}`);
  }
  return out;
}

/** Goods join and leave the pile one at a time, as carriers bring and take
 * them, the pile never fuller than it draws; whatever is in it both before
 * and after keeps its place. The share of steps that moved something. */
function moved(shape: PileShape, seed: number, steps: number): number {
  const next = random(seed);
  const goods: GoodAmounts = {};
  const kept: GoodId[] = [];
  let before = places(layPile(goods, shape, specs, kept));
  let total = 0;
  let bad = 0;
  for (let step = 0; step < steps; step++) {
    const good = (1 + Math.floor(next() * KINDS)) as GoodId;
    const n = goods[good] ?? 0;
    const room = total < shape.most - 1;
    if (n === 0 && !room) continue;
    const join = n === 0 || (next() < 0.55 && room);
    goods[good] = n + (join ? 1 : -1);
    total += join ? 1 : -1;
    const after = places(layPile(goods, shape, specs, kept));
    if (
      [...after].some(([key, at]) => before.has(key) && before.get(key) !== at)
    ) {
      bad++;
    }
    before = after;
  }
  return bad / steps;
}

describe('a pile that goods join and leave', () => {
  it('moves nothing already in it when one more is set down or taken', () => {
    for (const shape of [OUTPUT_PILE, INPUT_PILE]) {
      for (let seed = 1; seed <= 20; seed++) {
        expect(moved(shape, seed, 400), `seed ${seed}`).toBe(0);
      }
    }
  });

  it('begins a new kind at the end where its goods are taken', () => {
    const kept: GoodId[] = [];
    const one = layPile({[1 as GoodId]: 1}, OUTPUT_PILE, specs, kept);
    const two = layPile(
      {[1 as GoodId]: 1, [0 as GoodId]: 1},
      OUTPUT_PILE,
      specs,
      kept,
    );
    // The kind that came first keeps its place though it sorts after.
    expect(two.find(i => i.good === (1 as GoodId))).toEqual(one[0]);
    expect(two.find(i => i.good === (0 as GoodId))!.along).toBeLessThan(
      one[0]!.along,
    );
    expect(kept).toEqual([1, 0]);
  });

  it('forgets an emptied column once none begun after it is left', () => {
    const kept: GoodId[] = [];
    const a = 1 as GoodId;
    const b = 2 as GoodId;
    layPile({[a]: 1, [b]: 1}, OUTPUT_PILE, specs, kept);
    // The first gone, its column waits empty for it.
    layPile({[b]: 1}, OUTPUT_PILE, specs, kept);
    expect(kept).toEqual([a, b]);
    layPile({[a]: 1}, OUTPUT_PILE, specs, kept);
    expect(kept).toEqual([a]);
  });
});
