import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {createBlankMap} from './editorMap.ts';
import {editorOverlay} from './overlay.ts';

describe('editorOverlay', () => {
  const state = createBlankMap({size: 64, players: 2});
  const {map} = state;
  map.terrain[tileIdx(40, 40, map.size)] = Terrain.water;
  const base = {map, folds: 1, radius: 0, pointer: null, sites: []};

  it('marks what the tool would refuse in another colour', () => {
    const tool = {kind: 'node', node: Node.fish} as const;
    const at = (x: number) =>
      editorOverlay({...base, tool, pointer: {x: x + 0.5, y: 40.5}}).heat;
    expect(at(40)).toHaveLength(1);
    expect(at(40)[0]!.value).not.toBe(at(41)[0]!.value);
  });

  it('shows the brush once for each fold, and the sites', () => {
    const shown = editorOverlay({
      ...base,
      tool: {kind: 'level'},
      folds: 2,
      pointer: {x: 30.5, y: 30.5},
      sites: [1, 2, 3],
    });
    expect(shown.heat).toHaveLength(5);
    // The playable square's four sides and the two fold lines.
    expect(shown.arrows).toHaveLength(6);
  });
});
