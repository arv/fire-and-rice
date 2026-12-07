import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import {generateMap} from '../sim/mapGen.ts';
import {schoolAt} from './art/landscapePlan.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {markAt} from './workMarks.ts';

const {map} = generateMap(new Rng(7), 112, 2);
const tiles = [...map.node.keys()];
const middle = (i: number) => ({
  x: (i % map.size) + 0.5,
  z: ((i / map.size) | 0) + 0.5,
});

const KINDS = [
  Node.none,
  Node.tree,
  Node.rock,
  Node.sulfurVent,
  Node.ironSand,
  Node.fish,
];
/** The tiles with this on them: some, for every kind. */
function on(kind: number): number[] {
  const found = tiles.filter(i => map.node[i] === kind);
  expect(found.length, `kind ${kind}`).toBeGreaterThan(0);
  return found;
}

describe('where the mark of a tile lies', () => {
  it('is over the school of a fishing ground, which keeps off the bank', () => {
    const grounds = on(Node.fish);
    // Most schools swim off the middle of their tile: the mark goes along.
    const off = grounds.filter(i => {
      const school = schoolAt(map, i);
      return school.x !== middle(i).x || school.z !== middle(i).z;
    });
    expect(off.length).toBeGreaterThan(grounds.length / 2);
    for (const i of grounds) {
      const mark = markAt(map, i);
      expect({x: mark.x, z: mark.z}, `ground ${i}`).toEqual(schoolAt(map, i));
    }
  });

  it('is over the middle of a tile with anything else on it, or nothing', () => {
    for (const kind of KINDS) {
      if (kind === Node.fish) continue;
      for (const i of on(kind)) {
        const mark = markAt(map, i);
        expect({x: mark.x, z: mark.z}).toEqual(middle(i));
      }
    }
  });

  it('is clear of the ground and the water, the higher the taller what stands there', () => {
    // How far over the ground or the water, whichever is higher, each kind's
    // mark lies: the same on every tile of the kind.
    const over = new Map<number, number>();
    for (const kind of KINDS) {
      for (const i of on(kind)) {
        const mark = markAt(map, i);
        const ground = Math.max(heightAt(map, mark.x, mark.z), WATER_SURFACE);
        const first = over.get(kind) ?? mark.y - ground;
        over.set(kind, first);
        expect(mark.y - ground, `kind ${kind}`).toBeCloseTo(first, 9);
      }
    }
    const low = over.get(Node.none)!;
    expect(low).toBeGreaterThan(0);
    // What lies flat is marked as open ground and water are.
    expect(over.get(Node.fish)).toBeCloseTo(low, 9);
    expect(over.get(Node.ironSand)).toBeCloseTo(low, 9);
    // A vent's mound, a rock's shoulder, a tree's crown.
    expect(over.get(Node.sulfurVent)).toBeGreaterThan(low);
    expect(over.get(Node.rock)).toBeGreaterThan(over.get(Node.sulfurVent)!);
    expect(over.get(Node.tree)).toBeGreaterThan(over.get(Node.rock)!);
  });
});
