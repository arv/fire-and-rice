/** What the landscape puts where, and the chunks it draws it by: the parts
 * that need neither the art nor a graphics chip. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  BROADLEAVES,
  CEDARS,
  ROCKS,
  SANDS,
  SAPLING,
  SCATTER_RECIPES,
  STUMP,
  VENTS,
} from '../../../tools/art/recipes/landscape.ts';
import {Rng} from '../../shared/rng.ts';
import {GROWTH_STEP_TICKS, GROWTH_STEPS} from '../../sim/defs/terrain.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {inPlayArea} from '../../sim/map.ts';
import {generateMap} from '../../sim/mapGen.ts';
import {Chunked, CHUNK} from './chunked.ts';
import {
  isOpen,
  nodeAt,
  saplingStage,
  scatterAt,
  schoolAt,
  stageSince,
  stumpAt,
} from './landscapePlan.ts';

const {map} = generateMap(new Rng(7), 112, 2);
const tiles = [...map.node.keys()];
const designs = new Set(
  [
    ...CEDARS,
    ...BROADLEAVES,
    SAPLING,
    STUMP,
    ...ROCKS,
    ...VENTS,
    ...SANDS,
    ...SCATTER_RECIPES,
  ].map(r => r.key),
);

describe('what stands on a resource tile', () => {
  it('is a design there is a recipe for, within its tile', () => {
    for (const kind of [Node.tree, Node.rock, Node.sulfurVent, Node.ironSand]) {
      const on = tiles.filter(i => map.node[i] === kind);
      expect(on.length, `kind ${kind}`).toBeGreaterThan(0);
      for (const i of on) {
        const placed = nodeAt(map, i)!;
        expect(designs).toContain(placed.key);
        expect(Math.floor(placed.x)).toBe(i % map.size);
        expect(Math.floor(placed.z)).toBe((i / map.size) | 0);
      }
    }
  });

  it('is nothing on an empty tile, and fish go by their own rule', () => {
    const empty = tiles.find(i => map.node[i] === Node.none)!;
    const fish = tiles.find(i => map.node[i] === Node.fish)!;
    expect(nodeAt(map, empty)).toBeNull();
    expect(nodeAt(map, fish)).toBeNull();
    const school = schoolAt(map, fish);
    expect(Math.floor(school.x)).toBe(fish % map.size);
    expect(Math.floor(school.z)).toBe((fish / map.size) | 0);
  });

  it('puts a stump where the tree stood', () => {
    const i = tiles.find(t => map.node[t] === Node.tree)!;
    const tree = nodeAt(map, i)!;
    expect(stumpAt(map.size, i)).toMatchObject({
      key: 'stump',
      x: tree.x,
      z: tree.z,
    });
  });
});

describe('a sapling', () => {
  it('is drawn bigger in four steps as it grows', () => {
    expect([0, 44, 45, 90, 135, GROWTH_STEPS].map(saplingStage)).toEqual([
      0, 0, 1, 2, 3, 3,
    ]);
    expect(stageSince(100, 100)).toBe(0);
    expect(stageSince(100, 100 + GROWTH_STEP_TICKS * 90)).toBe(2);
  });
});

describe('the small growth', () => {
  const none = new Set<number>();
  const grown = tiles.filter(i => scatterAt(map, i, none).length > 0);

  it('is on a good share of the open land, the same every time', () => {
    const open = tiles.filter(i => isOpen(map, i, none));
    expect(grown.length / open.length).toBeGreaterThan(0.05);
    expect(grown.length / open.length).toBeLessThan(0.45);
    const i = grown[0]!;
    expect(scatterAt(map, i, none)).toEqual(scatterAt(map, i, none));
    for (const t of grown.slice(0, 500)) {
      for (const placed of scatterAt(map, t, none)) {
        expect(designs).toContain(placed.key);
      }
    }
  });

  it('keeps off nodes, buildings, paving, doorsteps and the margin', () => {
    const i = grown.find(t => map.terrain[t] !== Terrain.water)!;
    expect(scatterAt(map, i, new Set([i]))).toEqual([]);
    for (const change of ['node', 'buildingAt', 'pathLevel'] as const) {
      const copy = {...map, [change]: map[change].slice()};
      copy[change][i] =
        change === 'node'
          ? Node.rock
          : change === 'pathLevel'
            ? PathLevel.road
            : 4;
      expect(scatterAt(copy, i, none), change).toEqual([]);
    }
    for (const t of grown) {
      expect(inPlayArea(map, t % map.size, (t / map.size) | 0)).toBe(true);
    }
  });
});

describe('the chunks', () => {
  const side = CHUNK * 3;
  const make = (): Chunked =>
    new Chunked(
      side,
      new Map([
        [
          'tree',
          {
            geometry: new THREE.BoxGeometry(),
            material: new THREE.MeshBasicMaterial(),
            depth: undefined,
            shadow: true,
          },
        ],
      ]),
    );
  /** A view straight down over a square of the map. */
  const over = (from: number, to: number): THREE.Frustum => {
    const half = (to - from) / 2;
    const camera = new THREE.OrthographicCamera(
      -half,
      half,
      half,
      -half,
      0,
      100,
    );
    camera.position.set(from + half, 50, from + half);
    camera.lookAt(from + half, 0, from + half);
    camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
  };

  it('draws only what is in view, and takes in a change', () => {
    const chunked = make();
    const put = (x: number, z: number): void => {
      const chunk = chunked.chunkOf(z * side + x);
      chunked.add(chunk, 'tree', new THREE.Matrix4().setPosition(x, 0, z));
      chunked.close(chunk);
    };
    put(2, 2);
    put(side - 2, side - 2);
    chunked.show(over(0, 4));
    expect(chunked.drawn('tree')).toBe(1);
    chunked.show(over(0, side));
    expect(chunked.drawn('tree')).toBe(2);
    chunked.clear(chunked.chunkOf(2 * side + 2));
    chunked.show(over(0, side));
    expect(chunked.drawn('tree')).toBe(1);
  });
});
