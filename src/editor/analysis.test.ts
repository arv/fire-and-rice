import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {playMin} from '../sim/map.ts';
import {
  NEAR,
  analyse,
  asymmetry,
  sitesFor,
  siteTiles,
  walkFrom,
} from './analysis.ts';
import {
  createBlankMap,
  createGeneratedMap,
  type EditorMapState,
} from './editorMap.ts';

const texts = (state: EditorMapState): string[] =>
  analyse(state).checks.map(c => c.text);
const metric = (state: EditorMapState, key: string): number[] =>
  analyse(state).metrics.find(m => m.key === key)!.values;

/** Set a rectangle of ground, in tiles from the playable square's corner. */
function paint(
  state: EditorMapState,
  x: number,
  y: number,
  w: number,
  h: number,
  terrain: number,
  sea = 0,
): void {
  const {map} = state;
  const p0 = playMin(map);
  for (let ty = p0 + y; ty < p0 + y + h; ty++) {
    for (let tx = p0 + x; tx < p0 + x + w; tx++) {
      map.terrain[tileIdx(tx, ty, map.size)] = terrain;
      map.sea[tileIdx(tx, ty, map.size)] = sea;
    }
  }
}

describe('analyse', () => {
  it('raises nothing on a generated two- or four-seat map', () => {
    for (const players of [2, 4]) {
      for (const seed of [1, 2]) {
        const state = createGeneratedMap({
          size: MAP_SIZE_BY_SEATS[players]!,
          players,
          seed,
        });
        expect(texts(state), `${players} seats, seed ${seed}`).toEqual([]);
        expect(asymmetry(state)).toBe(0);
      }
    }
  });

  it('does not call a generated three-seat map lopsided as a whole', () => {
    const state = createGeneratedMap({
      size: MAP_SIZE_BY_SEATS[3]!,
      players: 3,
      seed: 1,
    });
    expect(texts(state)).toEqual([]);
  });

  it('says what each seat lacks on bare ground, as warnings', () => {
    const state = createBlankMap({size: 112, players: 2});
    const report = analyse(state);
    expect(report.checks.every(c => c.level === 'warning')).toBe(true);
    const said = report.checks.map(c => c.text).join('\n');
    for (const thing of [
      'trees',
      'rock',
      'iron sand',
      'sulfur',
      'food',
      'sea',
    ]) {
      expect(said).toContain(thing);
    }
  });

  it('lets a broken start’s error speak for itself', () => {
    const state = createGeneratedMap({size: 112, players: 2, seed: 1});
    const s = state.starts[0]!;
    for (let y = -2; y < 5; y++) {
      for (let x = -2; x < 5; x++) {
        state.map.terrain[tileIdx(s.x + x, s.y + y, state.map.size)] =
          Terrain.water;
      }
    }
    const said = texts(state);
    expect(said.filter(t => t.startsWith('Player 1'))).toHaveLength(1);
    expect(said.join()).not.toContain('unequal');
  });

  it('puts errors first', () => {
    const state = createBlankMap({size: 112, players: 2});
    paint(state, 0, 54, 112, 4, Terrain.water);
    const {checks} = analyse(state);
    expect(checks[0]).toMatchObject({level: 'error'});
    expect(checks[0]!.text).toContain('cut off');
  });

  it('notices a map for some seats at another size', () => {
    expect(texts(createBlankMap({size: 96, players: 2})).join()).toContain(
      `2-player maps are ${MAP_SIZE_BY_SEATS[2]}`,
    );
  });

  it('notices unequal resources and ground that is not symmetric', () => {
    const state = createGeneratedMap({size: 112, players: 2, seed: 1});
    const {map, starts} = state;
    const first = starts[0]!;
    // Strip every tree near seat 1.
    for (let y = -20; y < 23; y++) {
      for (let x = -20; x < 23; x++) {
        const i = tileIdx(first.x + x, first.y + y, map.size);
        if (map.node[i] === Node.tree) map.node[i] = Node.none;
      }
    }
    const said = texts(state).join('\n');
    expect(said).toMatch(/Trees within reach are unequal/);
    expect(said).toMatch(/not symmetric/);
  });

  it('notices starts that are not turns of each other', () => {
    const state = createBlankMap({size: 112, players: 2});
    state.starts[1] = {x: state.starts[1]!.x - 9, y: state.starts[1]!.y};
    expect(texts(state).join()).toContain('not turns of each other');
  });

  it('counts only what a start can walk to', () => {
    const state = createBlankMap({size: 112, players: 2});
    const {map} = state;
    const s = state.starts[0]!;
    const tree = tileIdx(s.x + 12, s.y, map.size);
    map.node[tree] = Node.tree;
    expect(metric(state, 'trees')[0]).toBe(1);
    // A river round the headquarters shuts it in.
    for (let d = -6; d <= 8; d++) {
      for (let w = 0; w < 6; w++) {
        for (const [x, y] of [
          [s.x + d, s.y - 6 - w],
          [s.x + d, s.y + 8 + w],
          [s.x - 6 - w, s.y + d],
          [s.x + 8 + w, s.y + d],
        ]) {
          map.terrain[tileIdx(x!, y!, map.size)] = Terrain.water;
        }
      }
    }
    expect(metric(state, 'trees')[0]).toBe(0);
  });
});

describe('walkFrom', () => {
  it('measures open ground and cannot cross water', () => {
    const state = createBlankMap({size: 64, players: 1});
    const {map} = state;
    const s = state.starts[0]!;
    const at = (x: number, y: number) =>
      walkFrom(state, s)[tileIdx(x, y, map.size)]!;
    expect(at(s.x + 11, s.y + 1)).toBe(10);
    expect(at(s.x + 11, s.y + 11)).toBeCloseTo(14, 5);
    paint(state, 0, 0, 64, 2, Terrain.water);
    expect(at(playMin(map), playMin(map))).toBe(Infinity);
    expect(NEAR).toBeGreaterThan(10);
  });
});

describe('sitesFor', () => {
  it('finds room only on the ground each building needs', () => {
    const state = createBlankMap({size: 64, players: 1});
    for (const kind of [
      'paddy',
      'tea',
      'harbour',
      'fishery',
      'ironPit',
    ] as const) {
      expect(sitesFor(state, kind), kind).toEqual([]);
    }
    paint(state, 4, 4, 4, 4, Terrain.wetFlat);
    expect(sitesFor(state, 'paddy')).toHaveLength(9);
    expect(siteTiles(state.map.size, sitesFor(state, 'paddy'))).toHaveLength(
      16,
    );
    paint(state, 12, 4, 2, 2, Terrain.hillside);
    expect(sitesFor(state, 'tea')).toHaveLength(1);
  });

  it('needs level ground for a tea field', () => {
    const state = createBlankMap({size: 64, players: 1});
    paint(state, 12, 4, 2, 2, Terrain.hillside);
    const p0 = playMin(state.map);
    state.map.height[tileIdx(p0 + 12, p0 + 4, state.map.size)] = 2;
    expect(sitesFor(state, 'tea')).toEqual([]);
  });

  it('puts harbours on the sea and not on a lake', () => {
    const state = createBlankMap({size: 64, players: 1});
    paint(state, 0, 0, 64, 3, Terrain.water);
    expect(sitesFor(state, 'harbour')).toEqual([]);
    paint(state, 0, 0, 64, 3, Terrain.water, 1);
    expect(sitesFor(state, 'harbour').length).toBeGreaterThan(0);
  });

  it('wants fish in reach of a fishery', () => {
    const state = createBlankMap({size: 64, players: 1});
    paint(state, 10, 10, 3, 3, Terrain.water);
    expect(sitesFor(state, 'fishery')).toEqual([]);
    const p0 = playMin(state.map);
    state.map.node[tileIdx(p0 + 11, p0 + 11, state.map.size)] = Node.fish;
    expect(sitesFor(state, 'fishery').length).toBeGreaterThan(0);
  });
});
