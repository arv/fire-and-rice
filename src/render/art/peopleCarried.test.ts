/**
 * Two goods on a carrier, each its own errand, are taken up one at a time
 * and set down one at a time. Each stays where it was put as the other
 * comes or goes: the yoke's tubs are filled one side, then the other.
 */
import {describe, expect, it} from 'vitest';
import {NO_GOOD} from '../../sim/defs/goods.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../../sim/ids/types.ts';
import {placeCarried} from './peopleLayer.ts';

type Slot = GoodId | typeof NO_GOOD;

/** The sim's two slots: `good` is the errand the hands are about. */
function on(good: Slot, count: number, second: Slot = NO_GOOD, n = 0) {
  return {good, count, second, secondCount: n};
}

/** The goods by place, with whether each is in hand, frame after frame. */
function frames(
  states: ReturnType<typeof on>[],
  places = 2,
): (string | null)[][] {
  const before: Slot[] = [];
  return states.map(state =>
    Array.from(placeCarried(state, before, places), c =>
      c ? `${c.good}${c.handled ? '*' : ''}` : null,
    ),
  );
}

const {charcoal: C, ash: A, log: L} = Good;

describe('two goods on a yoke', () => {
  it('takes up one, then the other on the other side, and neither moves', () => {
    expect(
      frames([
        on(C, 1), // the first lifted
        on(NO_GOOD, 0, C, 1), // bending to the second
        on(A, 1, C, 1), // the second lifted
        on(C, 1, A, 1), // walking: the nearer drop is the charcoal's
        on(C, 1, A, 1), // setting the charcoal down
        on(A, 1), // the ash left
      ]),
    ).toEqual([
      [`${C}*`],
      [`${C}`],
      [`${C}`, `${A}*`],
      [`${C}*`, `${A}`],
      [`${C}*`, `${A}`],
      [null, `${A}*`],
    ]);
  });

  it('of two of a good, the one in hand is the one that moves', () => {
    expect(
      frames([
        on(L, 1),
        on(NO_GOOD, 0, L, 1),
        on(L, 1, L, 1), // the second log comes up on the right
        on(L, 1, L, 1), // the right one set down
        on(L, 1), // and the left one stays where it was
      ]),
    ).toEqual([
      [`${L}*`],
      [`${L}`],
      [`${L}`, `${L}*`],
      [`${L}`, `${L}*`],
      [`${L}*`],
    ]);
  });

  it('on a frame, what is left settles down onto what is under it', () => {
    expect(frames([on(L, 1), on(Good.stone, 1, L, 1), on(L, 1)], 1)).toEqual([
      [`${L}*`],
      [`${L}`, `${Good.stone}*`],
      [`${L}*`],
    ]);
  });
});
