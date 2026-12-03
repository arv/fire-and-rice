/** What the landscape puts where, and the chunks it draws it by: the parts
 * that need neither the art nor a graphics chip. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  ROCKS,
  SANDS,
  SCATTER_RECIPES,
  STUMPS,
  VENTS,
} from '../../../tools/art/recipes/landscape.ts';
import {Rng} from '../../shared/rng.ts';
import {GROWTH_STEP_TICKS, GROWTH_STEPS} from '../../sim/defs/terrain.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {inPlayArea} from '../../sim/map.ts';
import {generateMap} from '../../sim/mapGen.ts';
import {Fog} from '../fog.ts';
import {butterflyAnchors, wander} from './butterflies.ts';
import {Chunked, CHUNK} from './chunked.ts';
import {
  isOpen,
  nodesAt,
  saplingStage,
  scatterAt,
  schoolAt,
  stageSince,
  stumpAt,
  treeRoom,
} from './landscapePlan.ts';
import {LOOKS, Smoke} from './smoke.ts';

const {map} = generateMap(new Rng(7), 112, 2);
const tiles = [...map.node.keys()];
const designs = new Set([
  ...[...STUMPS, ...ROCKS, ...VENTS, ...SANDS, ...SCATTER_RECIPES].map(
    r => r.key,
  ),
  // Painted by code: six trees, three shrubs and a fern.
  ...[0, 1, 2, 3, 4, 5].map(i => `wood${i}`),
  ...[0, 1, 2].map(i => `shrub${i}`),
  'fern',
]);

describe('what stands on a resource tile', () => {
  it('is a design there is a recipe for, within its tile', () => {
    for (const kind of [Node.tree, Node.rock, Node.sulfurVent, Node.ironSand]) {
      const on = tiles.filter(i => map.node[i] === kind);
      expect(on.length, `kind ${kind}`).toBeGreaterThan(0);
      for (const i of on) {
        // The piles of petals and leaves under a tree are the seasons' own.
        const all = nodesAt(map, i);
        const stands = all.filter(p => !p.key.startsWith('litter'));
        // A tree and its shrub, or a vent and its bed, are two designs.
        expect(stands.length).toBe(
          kind === Node.tree || kind === Node.sulfurVent ? 2 : 1,
        );
        for (const placed of all) {
          expect(designs).toContain(placed.key);
          expect(Math.floor(placed.x)).toBe(i % map.size);
          expect(Math.floor(placed.z)).toBe((i / map.size) | 0);
        }
      }
    }
  });

  it('is nothing on an empty tile, and fish go by their own rule', () => {
    const empty = tiles.find(i => map.node[i] === Node.none)!;
    const fish = tiles.find(i => map.node[i] === Node.fish)!;
    expect(nodesAt(map, empty)).toEqual([]);
    expect(nodesAt(map, fish)).toEqual([]);
    const school = schoolAt(map, fish);
    expect(Math.floor(school.x)).toBe(fish % map.size);
    expect(Math.floor(school.z)).toBe((fish / map.size) | 0);
  });

  it('puts a stump where the tree stood', () => {
    const i = tiles.find(t => map.node[t] === Node.tree)!;
    const tree = nodesAt(map, i)[0]!;
    expect(stumpAt(map.size, i)).toMatchObject({
      key: 'stump',
      x: tree.x,
      z: tree.z,
    });
  });
});

describe('a tree', () => {
  it('stays low where its crown would hide a building or a resource', () => {
    const clear = {
      ...map,
      node: new Uint8Array(map.node.length),
      buildingAt: map.buildingAt.slice().fill(-1),
      pathLevel: new Uint8Array(map.pathLevel.length),
    };
    const x = 60;
    const y = 60;
    expect(treeRoom(clear, x, y)).toBe(1);
    const north = {...clear, buildingAt: clear.buildingAt.slice()};
    north.buildingAt[(y - 1) * map.size + x] = 3;
    const beside = {...clear, node: clear.node.slice()};
    beside.node[y * map.size + x + 1] = Node.rock;
    expect(treeRoom(north, x, y)).toBeLessThan(treeRoom(beside, x, y));
    expect(treeRoom(beside, x, y)).toBeLessThan(1);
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

  it('keeps off nodes, buildings, trails, doorsteps and the margin', () => {
    const i = grown.find(t => map.terrain[t] !== Terrain.water)!;
    expect(scatterAt(map, i, new Set([i]))).toEqual([]);
    for (const change of ['node', 'buildingAt', 'pathLevel'] as const) {
      const copy = {...map, [change]: map[change].slice()};
      copy[change][i] =
        change === 'node'
          ? Node.rock
          : change === 'pathLevel'
            ? PathLevel.trail
            : 4;
      expect(scatterAt(copy, i, none), change).toEqual([]);
    }
    for (const t of grown) {
      expect(inPlayArea(map, t % map.size, (t / map.size) | 0)).toBe(true);
    }
  });
});

describe('trees and stones on the meadow', () => {
  const none = new Set<number>();
  const isTree = (key: string): boolean => key.startsWith('wood');
  const withTree = tiles.filter(i =>
    scatterAt(map, i, none).some(p => isTree(p.key)),
  );
  const withStones = tiles.filter(i =>
    scatterAt(map, i, none).some(p => p.key === 'fieldStones'),
  );

  it('stand here and there on open flat ground', () => {
    const flat = tiles.filter(
      i => map.terrain[i] === Terrain.flat && isOpen(map, i, none),
    );
    expect(withTree.length / flat.length).toBeGreaterThan(0.02);
    expect(withTree.length / flat.length).toBeLessThan(0.1);
    expect(withStones.length).toBeGreaterThan(0);
  });

  it('never stand in the way of a building: the sim has none of them', () => {
    for (const i of [...withTree, ...withStones]) {
      // Free ground to the sim: no tree, rock or building on it.
      expect(map.node[i]).toBe(Node.none);
      expect(map.buildingAt[i]).toBe(-1);
      // Built on, or a doorstep: gone.
      const built = {...map, buildingAt: map.buildingAt.slice()};
      built.buildingAt[i] = 4;
      expect(scatterAt(built, i, none)).toEqual([]);
      expect(scatterAt(map, i, new Set([i]))).toEqual([]);
    }
  });

  it('keep the crown of a tree two tiles off a building', () => {
    for (const i of withTree.slice(0, 200)) {
      const x = i % map.size;
      const y = (i / map.size) | 0;
      const near = {...map, buildingAt: map.buildingAt.slice()};
      near.buildingAt[(y + 2) * map.size + x - 2] = 4;
      expect(scatterAt(near, i, none).some(p => isTree(p.key))).toBe(false);
    }
  });
});

describe('what the old game scattered', () => {
  const none = new Set<number>();
  const keys = new Set(
    tiles.flatMap(i => scatterAt(map, i, none).map(p => p.key)),
  );

  it('is back: bank stones, boulders, logs and toadstools', () => {
    for (const key of ['bankStones', 'boulder', 'log', 'mushrooms']) {
      expect(keys, key).toContain(key);
    }
  });

  it('puts stones only on a bank, boulders on rock, logs in the woods', () => {
    const where = (key: string) =>
      tiles.filter(i => scatterAt(map, i, none).some(p => p.key === key));
    for (const i of where('boulder')) {
      expect(map.terrain[i]).toBe(Terrain.mountain);
    }
    for (const i of where('log')) expect(map.terrain[i]).toBe(Terrain.forest);
    expect(where('bankStones').length).toBeGreaterThan(0);
  });
});

describe('the butterflies', () => {
  const anchors = butterflyAnchors(map);

  it('are a few, on open meadow in the play area, the same every time', () => {
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.length).toBeLessThanOrEqual(24);
    expect(butterflyAnchors(map)).toEqual(anchors);
    for (const i of anchors) {
      expect(map.terrain[i]).toBe(Terrain.flat);
      expect(map.node[i]).toBe(Node.none);
      expect(inPlayArea(map, i % map.size, (i / map.size) | 0)).toBe(true);
      for (const d of [-3, 0, 3]) {
        expect(map.terrain[i + d * map.size + d]).not.toBe(Terrain.water);
      }
    }
  });

  it('wander a few tiles from their anchor, nose first', () => {
    for (let t = 0; t < 120; t += 0.5) {
      const {x, z} = wander(10, 10, 3, t);
      expect(Math.hypot(x - 10, z - 10)).toBeLessThan(2.8);
    }
    const a = wander(10, 10, 3, 5);
    const b = wander(10, 10, 3, 5.01);
    expect(Math.atan2(b.x - a.x, b.z - a.z)).toBeCloseTo(a.yaw, 1);
  });
});

describe('chimney smoke', () => {
  /** Frames a 60th of a second apart, asking after one flue. */
  function burn(
    smoke: Smoke,
    from: number,
    seconds: number,
    lit: boolean,
  ): number[] {
    const puffs: number[] = [];
    for (let n = 1; n <= seconds * 60; n++) {
      smoke.begin(from * 1000 + (n * 1000) / 60, null);
      smoke.chimney(7, 1, 1, 1, lit, 'forge');
      smoke.end();
      puffs.push(smoke.puffs);
    }
    return puffs;
  }

  it('climbs out puff by puff, trails off, and goes out', () => {
    const smoke = new Smoke(new Fog(8, 0));
    const {puffs, life} = LOOKS.forge;
    expect(burn(smoke, 0, 1, false).at(-1)).toBe(0);
    const lighting = burn(smoke, 1, life + 1, true);
    // One puff at a time, never more than one a frame, to a full column.
    expect(lighting[0]).toBe(0);
    expect(lighting.slice(0, 10).at(-1)).toBeLessThanOrEqual(2);
    for (let i = 1; i < lighting.length; i++) {
      expect(lighting[i]! - lighting[i - 1]!).toBeLessThanOrEqual(1);
    }
    expect(lighting.at(-1)).toBe(puffs);
    // Banked, it is still smoking a second later, and cold in the end.
    expect(burn(smoke, life + 2, 1, false).at(-1)).toBe(puffs);
    expect(burn(smoke, life + 3, 12, false).at(-1)).toBe(0);
    // And starts again from the flue.
    expect(burn(smoke, life + 15, 0.4, true).at(-1)).toBeLessThan(4);
    smoke.dispose();
  });

  it('stands still while the clock does', () => {
    const smoke = new Smoke(new Fog(8, 0));
    burn(smoke, 0, 3, true);
    const before = smoke.puffs;
    for (let n = 0; n < 120; n++) {
      smoke.begin(3000, null);
      smoke.chimney(7, 1, 1, 1, false, 'forge');
      smoke.end();
    }
    expect(smoke.puffs).toBe(before);
    smoke.dispose();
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
