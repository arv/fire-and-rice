/** On which side of a load in a pile somebody stands to handle it. */
import {describe, expect, it} from 'vitest';
import {angleAxes, doorAxes} from './piles.ts';
import {
  emptySlot,
  placeAtDoor,
  placeStand,
  REACH,
  STAND_ROOM,
  STANDS,
  standSide,
} from './pileSlot.ts';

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

/** Where one stands for a load at (10, 10) of a door's pile, coming from
 * (fromX, fromZ): the place, less the load's, and the way it faces. */
function stand(
  axes: ReturnType<typeof doorAxes>,
  near: boolean,
  far: boolean,
  depth: number,
  fromX: number,
  fromZ: number,
  place = 0,
): {x: number; z: number; heading: number} {
  const slot = emptySlot();
  slot.x = slot.z = 10;
  const {along, out} = axes;
  placeStand(
    slot,
    along[0],
    along[1],
    out[0],
    out[1],
    near,
    far,
    depth,
    fromX,
    fromZ,
    place,
  );
  return {x: slot.standX - 10, z: slot.standZ - 10, heading: slot.heading};
}

describe('the place to stand at a pile', () => {
  it('is a reach from the load, facing it', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      for (const [fromX, fromZ] of [
        [14, 10],
        [6, 10],
        [10, 14],
      ]) {
        for (const ends of [true, false]) {
          const s = stand(doorAxes(facing), ends, ends, 0.1, fromX!, fromZ!);
          expect(Math.hypot(s.x, s.z)).toBeCloseTo(REACH, 6);
          expect(Math.sin(s.heading)).toBeCloseTo(-s.x / REACH, 6);
          expect(Math.cos(s.heading)).toBeCloseTo(-s.z / REACH, 6);
        }
      }
    }
  });

  it('is square before the pile at a door that looks west', () => {
    const s = stand(doorAxes(1), true, true, 0.1, 6, 14);
    expect(s.x).toBeCloseTo(-REACH, 6);
    expect(s.z).toBeCloseTo(0, 6);
  });

  it('is aslant before the pile, on the side it came from, where its back would hide the load', () => {
    // A row at a door that looks south, whose last is not to be had from an
    // end: before it, out from the wall and round to the east or the west.
    const fromEast = stand(doorAxes(0), false, false, 0.1, 14, 10.5);
    expect(fromEast.z).toBeGreaterThan(REACH / 2);
    expect(fromEast.x).toBeGreaterThan(REACH / 2);
    const fromWest = stand(doorAxes(0), false, false, 0.1, 6, 10.5);
    expect(fromWest.z).toBeCloseTo(fromEast.z, 6);
    expect(fromWest.x).toBeCloseTo(-fromEast.x, 6);
  });

  it('has room beside it for two more, as near the load and before the pile', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      const axes = doorAxes(facing);
      const [outX, outZ] = axes.out;
      for (const ends of [true, false]) {
        for (const fromX of [14, 6]) {
          const all = Array.from({length: STANDS}, (_, place) =>
            stand(axes, ends, ends, 0.1, fromX, 10.5, place),
          );
          for (const [i, s] of all.entries()) {
            expect(Math.hypot(s.x, s.z)).toBeCloseTo(REACH, 6);
            expect(Math.sin(s.heading)).toBeCloseTo(-s.x / REACH, 6);
            expect(Math.cos(s.heading)).toBeCloseTo(-s.z / REACH, 6);
            // Those beside the best are out from the wall, not in the pile.
            if (i > 0) expect(s.x * outX + s.z * outZ).toBeGreaterThan(0.03);
            for (const other of all.slice(0, i)) {
              const apart = Math.hypot(s.x - other.x, s.z - other.z);
              expect(apart).toBeGreaterThan(STAND_ROOM);
            }
          }
        }
      }
    }
  });

  it('is beside the door for whoever finds somebody before it', () => {
    const {along, out} = doorAxes(1);
    const all = Array.from({length: STANDS}, (_, place) => {
      const slot = emptySlot();
      slot.x = slot.z = 10;
      placeAtDoor(slot, along[0], along[1], out[0], out[1], place);
      return slot;
    });
    for (const [i, s] of all.entries()) {
      // As far out from the door as the first, and turned to it.
      const outward = (s.standX - 10) * out[0] + (s.standZ - 10) * out[1];
      expect(outward).toBeCloseTo(REACH, 6);
      const off = Math.hypot(s.standX - 10, s.standZ - 10);
      expect(Math.sin(s.heading)).toBeCloseTo(-(s.standX - 10) / off, 6);
      expect(Math.cos(s.heading)).toBeCloseTo(-(s.standZ - 10) / off, 6);
      for (const other of all.slice(0, i)) {
        const apart = Math.hypot(
          s.standX - other.standX,
          s.standZ - other.standZ,
        );
        expect(apart).toBeGreaterThan(STAND_ROOM);
      }
    }
  });

  it('is clear of a load too deep to reach the middle of', () => {
    const s = stand(doorAxes(1), true, true, 0.6, 6, 14);
    expect(-s.x).toBeGreaterThan(0.3);
    const aslant = stand(doorAxes(0), false, false, 0.6, 14, 10.5);
    expect(aslant.z).toBeGreaterThan(0.3);
  });
});
