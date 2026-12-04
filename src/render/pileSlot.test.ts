/** On which side of a load in a pile somebody stands to handle it. */
import {describe, expect, it} from 'vitest';
import {angleAxes, doorAxes} from './piles.ts';
import {standSide} from './pileSlot.ts';

/** The side for a door's pile, coming to the load the way (x, z). */
function side(
  axes: ReturnType<typeof doorAxes>,
  near: boolean,
  far: boolean,
  wayX: number,
  wayZ: number,
): number {
  const {along, out} = axes;
  return standSide(along[0], along[1], out[0], out[1], near, far, wayX, wayZ);
}

const EAST: [number, number] = [1, 0];
const WEST: [number, number] = [-1, 0];
const NORTH: [number, number] = [0, -1];

describe('where to stand at a pile', () => {
  it('is before the pile where that does not turn the back to the camera', () => {
    // Doors that look west, north and east: facing their walls it is seen
    // from the side or the front.
    for (const facing of [1, 2, 3] as const) {
      for (const way of [EAST, WEST, NORTH]) {
        expect(side(doorAxes(facing), true, true, ...way)).toBe(0);
      }
    }
  });

  it('is at the end of the pile it comes to, at a door that looks south', () => {
    const south = doorAxes(0);
    expect(side(south, true, true, ...EAST)).toBe(-1);
    expect(side(south, true, true, ...WEST)).toBe(1);
    // Straight at the pile, either end is a quarter turn: the one the pile
    // grows to.
    expect(side(south, true, true, ...NORTH)).toBe(-1);
  });

  it('does not turn right round to face a load from its only free end', () => {
    const south = doorAxes(0);
    // Past the load to its far side and back again: before the pile then.
    expect(side(south, true, false, ...WEST)).toBe(0);
    expect(side(south, false, true, ...EAST)).toBe(0);
    expect(side(south, true, false, -1, -1)).toBe(0);
    // A quarter turn and a little more is no trouble.
    expect(side(south, true, false, ...NORTH)).toBe(-1);
    expect(side(south, true, false, -0.3, -1)).toBe(-1);
    expect(side(south, false, true, 0.3, -1)).toBe(1);
    expect(side(south, false, true, ...WEST)).toBe(1);
  });

  it('is before the pile where no end can be reached', () => {
    expect(side(doorAxes(0), false, false, ...EAST)).toBe(0);
  });

  it('never takes the end from which its back would be to the camera', () => {
    // A door that looks south-west, as the charcoal kiln's behind the menu:
    // from the end its pile grows to it faces the camera, from the other it
    // would face away, more than before the pile.
    const turned = angleAxes(220);
    expect(turned.out[1]).toBeGreaterThan(0.5);
    const [ax, az] = turned.along;
    expect(side(turned, true, true, ax, az)).toBe(-1);
    expect(side(turned, true, true, -ax, -az)).toBe(0);
    expect(side(turned, false, true, -ax, -az)).toBe(0);
  });
});
