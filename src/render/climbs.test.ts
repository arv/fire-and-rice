import {describe, expect, it} from 'vitest';
import {CLIMB_SPEED, climbAt} from './climbs.ts';
import type {Lookout} from './lookouts.ts';

const foot: Lookout = {x: 10, y: 10.8, floor: 0, heading: Math.PI};
const top: Lookout = {x: 10, y: 10.4, floor: 1.5, heading: Math.PI};
const place: Lookout = {x: 9.8, y: 10.1, floor: 1.5, heading: 0};
const up = 1.5 / CLIMB_SPEED;

describe('a climb up a watchtower', () => {
  it('sets off from the foot of the ladder, facing it', () => {
    expect(climbAt([foot, top], place, 0)).toMatchObject({
      x: 10,
      y: 10.8,
      floor: 0,
      heading: Math.PI,
      onLadder: true,
      risen: 0,
      speed: 0,
    });
  });

  it('goes up the ladder at its pace, along it', () => {
    const half = climbAt([foot, top], place, up / 2)!;
    expect(half.onLadder).toBe(true);
    expect(half.floor).toBeCloseTo(0.75);
    expect(half.y).toBeCloseTo(10.6);
    // Metres up the rungs, which the clip's hands and feet keep to.
    expect(half.risen).toBeCloseTo(0.75 * 4);
  });

  it('then walks across the deck to its place, and is there', () => {
    const off = climbAt([foot, top], place, up + 0.01)!;
    expect(off.onLadder).toBe(false);
    expect(off.floor).toBeCloseTo(1.5);
    expect(off.speed).toBeGreaterThan(0);
    expect(off.heading).toBeCloseTo(Math.atan2(-0.2, -0.3));
    expect(climbAt([foot, top], place, up + 10)).toBeNull();
  });
});
