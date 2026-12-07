import {describe, expect, it} from 'vitest';
import {lean, listenerFrom, place, type Listener} from './spatial.ts';

/** The ground under a view as the camera sees it: wider at the far edge. */
const corners = [
  {x: 76, y: 88},
  {x: 124, y: 88},
  {x: 116, y: 112},
  {x: 84, y: 112},
];
const ear: Listener = {
  x: 100,
  y: 100,
  halfWidth: 20,
  halfDepth: 12,
  right: {x: 1, y: 0},
};

describe('listenerFrom', () => {
  it('stands under the middle of the screen', () => {
    const made = listenerFrom(corners)!;
    expect(made.x).toBeCloseTo(100);
    // Where the diagonals cross: nearer the near edge than the far.
    expect(made.y).toBeCloseTo(102.4);
    expect(made.halfWidth).toBeCloseTo(20);
    expect(made.halfDepth).toBeCloseTo(12);
  });

  it('turns with the camera: the screen’s right is its right', () => {
    // The same view turned to look east (a quarter clockwise about its
    // middle): what was east of the middle is now south of it.
    const quarter = corners.map(c => ({x: 200 - c.y, y: c.x}));
    const made = listenerFrom(quarter)!;
    expect(made.x).toBeCloseTo(200 - 102.4);
    expect(made.y).toBeCloseTo(100);
    expect(made.halfWidth).toBeCloseTo(20);
    expect(made.halfDepth).toBeCloseTo(12);
    expect(made.right.x).toBeCloseTo(0);
    expect(made.right.y).toBeCloseTo(1);
    // South is to the right, north to the left, and east (ahead) is
    // straight on.
    const south = {x: made.x, y: made.y + 18};
    expect(place(made, south)!.pan).toBeGreaterThan(0);
    expect(place(made, {x: made.x, y: made.y - 18})!.pan).toBeLessThan(0);
    expect(place(made, {x: made.x + 10, y: made.y})!.pan).toBeCloseTo(0);
    expect(lean(made, {x: made.x, y: 900})).toBe(0.5);
    // Out of earshot as far across the view as before, not along it.
    expect(place(made, {x: made.x, y: made.y + 40})).toBeNull();
    expect(place(made, {x: made.x + 15, y: made.y})).not.toBeNull();
  });

  it('is nowhere when the corners make no view', () => {
    expect(listenerFrom([])).toBeNull();
    expect(listenerFrom(Array(4).fill({x: 0, y: 0}))).toBeNull();
  });
});

describe('place', () => {
  it('is loudest in the middle and fades towards the edge', () => {
    const middle = place(ear, ear)!;
    const aside = place(ear, {x: 118, y: 100})!;
    expect(middle.pan).toBe(0);
    expect(aside.gain).toBeLessThan(middle.gain);
    expect(aside.pan).toBeGreaterThan(0);
    expect(place(ear, {x: 82, y: 100})!.pan).toBeLessThan(0);
  });

  it('hears nothing well out of view', () => {
    expect(place(ear, {x: 140, y: 100})).toBeNull();
    expect(place(ear, {x: 100, y: 130})).toBeNull();
  });

  it('is softer from higher up', () => {
    const high = {...ear, halfWidth: 30, halfDepth: 20};
    const low = {...ear, halfWidth: 8, halfDepth: 5};
    expect(place(high, high)!.gain).toBeLessThan(place(low, low)!.gain);
  });

  it('leans news from far off no further than half way', () => {
    expect(lean(ear, {x: 900, y: 100})).toBe(0.5);
    expect(lean(ear, {x: -900, y: 100})).toBe(-0.5);
  });
});
