import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import {generateMap} from '../sim/mapGen.ts';
import {schoolAt} from './art/landscapePlan.ts';
import {WATER_SURFACE} from './heights.ts';
import {markAt} from './workMarks.ts';

const {map} = generateMap(new Rng(7), 112, 2);
const tiles = [...map.node.keys()];
const middle = (i: number) => ({
  x: (i % map.size) + 0.5,
  z: ((i / map.size) | 0) + 0.5,
});

describe('where the mark of a tile lies', () => {
  it('is over the school of a fishing ground, which keeps off the bank', () => {
    const grounds = tiles.filter(i => map.node[i] === Node.fish);
    // Most schools swim off the middle of their tile: the mark goes along.
    const off = grounds.filter(i => {
      const school = schoolAt(map, i);
      return school.x !== middle(i).x || school.z !== middle(i).z;
    });
    expect(off.length).toBeGreaterThan(grounds.length / 2);
    for (const i of grounds) {
      const mark = markAt(map, i);
      expect({x: mark.x, z: mark.z}, `ground ${i}`).toEqual(schoolAt(map, i));
      expect(mark.y).toBeGreaterThan(WATER_SURFACE);
    }
  });

  it('is over the middle of a tile with anything else on it, or nothing', () => {
    for (const kind of [Node.none, Node.tree, Node.rock, Node.sulfurVent]) {
      const on = tiles.filter(i => map.node[i] === kind);
      expect(on.length, `kind ${kind}`).toBeGreaterThan(0);
      for (const i of on) {
        const mark = markAt(map, i);
        expect({x: mark.x, z: mark.z}).toEqual(middle(i));
      }
    }
  });
});
