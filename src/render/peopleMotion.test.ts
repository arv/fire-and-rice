import {describe, expect, it} from 'vitest';
import {ASIDE, stepAside, type Passer} from './peopleMotion.ts';

/** Somebody at (x, z) walking the way (goX, goZ). */
function walker(
  id: number,
  x: number,
  z: number,
  goX: number,
  goZ: number,
): Passer {
  return {id, drawnX: x, drawnZ: z, goX, goZ};
}

/** Where a walker is drawn for the room it makes: to its left by `aside`. */
function drawn(w: Passer, aside: number): [number, number] {
  const pace = Math.hypot(w.goX, w.goZ);
  return [w.drawnX + (w.goZ / pace) * aside, w.drawnZ - (w.goX / pace) * aside];
}

describe('making room on a trail', () => {
  it('leaves one who meets nobody in the middle', () => {
    const alone = walker(1, 5, 5, 1.3, 0);
    expect(stepAside(alone, [alone])).toBe(0);
    // Nor for one standing by, or one far off.
    expect(
      stepAside(alone, [walker(2, 5.5, 5, 0, 0), walker(3, 9, 5, -1.3, 0)]),
    ).toBe(0);
  });

  it('parts two who meet head on, by a body between them', () => {
    for (const [goX, goZ] of [
      [1.3, 0],
      [0, 1.3],
      [0.9, 0.9],
    ] as const) {
      const a = walker(1, 5, 5, goX, goZ);
      const b = walker(2, 5 + goX * 0.3, 5 + goZ * 0.3, -goX, -goZ);
      const [ax, az] = drawn(a, stepAside(a, [a, b]));
      const [bx, bz] = drawn(b, stepAside(b, [a, b]));
      // Each a full step to its own left: opposite sides of the track.
      const across = Math.abs((bx - ax) * goZ - (bz - az) * goX) / 1.3;
      expect(across).toBeCloseTo(ASIDE * 2, 1);
    }
  });

  it('makes room little by little as they near', () => {
    const a = walker(1, 5, 5, 1.3, 0);
    const steps = [1.5, 1.2, 0.9, 0.6].map(apart =>
      stepAside(a, [walker(2, 5 + apart, 5, -1.3, 0)]),
    );
    expect(steps[0]).toBe(0);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
    expect(steps.at(-1)).toBeCloseTo(ASIDE);
  });

  it('comes back to the middle once they have passed', () => {
    const a = walker(1, 5, 5, 1.3, 0);
    expect(stepAside(a, [walker(2, 4.4, 5, -1.3, 0)])).toBe(0);
  });

  it('parts two abreast going the same way, to either side', () => {
    const slow = walker(1, 5, 5, 1.0, 0);
    const fast = walker(2, 5.1, 5, 1.3, 0);
    const one = stepAside(slow, [slow, fast]);
    const other = stepAside(fast, [slow, fast]);
    expect(one).toBeGreaterThan(0);
    expect(other).toBeCloseTo(-one);
    // In file, a stride apart, neither moves over.
    expect(stepAside(slow, [walker(2, 5.6, 5, 1.3, 0)])).toBe(0);
  });
});
