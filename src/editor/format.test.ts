import {describe, expect, it} from 'vitest';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {applyBrush} from './brush.ts';
import {createBlankMap} from './editorMap.ts';
import {parseEditorMap, serializeEditorMap} from './format.ts';

function painted() {
  const state = createBlankMap({size: 64, players: 2});
  const folds = {radius: 4, folds: 2};
  applyBrush(state, {kind: 'terrain', terrain: Terrain.water}, 44, 72, folds);
  applyBrush(state, {kind: 'node', node: Node.tree}, 58, 52, folds);
  applyBrush(state, {kind: 'height', dir: 1}, 72, 40, folds);
  state.name = 'Two lakes';
  return state;
}

describe('the map file', () => {
  it('round-trips the authored ground and the seats', () => {
    const state = painted();
    const loaded = parseEditorMap(serializeEditorMap(state));
    expect(loaded.name).toBe(state.name);
    expect(loaded.players).toBe(2);
    expect(loaded.starts).toEqual(state.starts);
    for (const grid of [
      'terrain',
      'node',
      'nodeAmt',
      'height',
      'blocked',
    ] as const) {
      expect(loaded.map[grid]).toEqual(state.map[grid]);
    }
  });

  it('opens fresh arrays every time', () => {
    const json = serializeEditorMap(painted());
    const a = parseEditorMap(json);
    a.map.terrain.fill(Terrain.water);
    expect(parseEditorMap(json).map.terrain).not.toEqual(a.map.terrain);
  });

  it('refuses what is not a map of this game', () => {
    const doc = JSON.parse(serializeEditorMap(painted())) as Record<
      string,
      unknown
    >;
    const bad = (patch: Record<string, unknown>): string =>
      JSON.stringify({...doc, ...patch});
    const cases: [string, RegExp][] = [
      ['nonsense', /not JSON/],
      ['{}', /not a valid map file/],
      [bad({format: 'serf-map'}), /format tag/],
      [bad({version: 7}), /version 7/],
      [bad({play: 65}), /even/],
      [bad({play: 4000}), /play/],
      [bad({players: 3}), /one start per player/],
      [
        bad({
          starts: [
            {x: 1000, y: 1},
            {x: 1, y: 1},
          ],
        }),
        /off the map/,
      ],
      [bad({terrain: 'AAAA'}), /grids must be/],
      [bad({terrain: '%%%%'}), /not a valid map file/],
      [bad({starts: 'none'}), /starts/],
    ];
    for (const [raw, message] of cases) {
      expect(() => parseEditorMap(raw), raw.slice(0, 40)).toThrow(message);
    }
  });

  it('refuses ground and nodes it does not know', () => {
    for (const grid of ['terrain', 'node'] as const) {
      const state = painted();
      state.map[grid][100] = 99;
      expect(() => parseEditorMap(serializeEditorMap(state))).toThrow(
        new RegExp(`unknown ${grid}`),
      );
    }
  });
});
