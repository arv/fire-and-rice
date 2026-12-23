/** What each of the editor's tools does, for its tooltip. */
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {NodeId, TerrainId} from '../sim/ids/types.ts';
import type {EditorTool} from './tools';

const TERRAIN_WORDS: Readonly<Record<TerrainId, string>> = {
  [Terrain.flat]: 'Level ground, where most buildings can stand.',
  [Terrain.wetFlat]: 'Level wet ground: rice paddies must stand on it.',
  [Terrain.hillside]:
    'Slow to walk. Most buildings fit where it is level enough.',
  [Terrain.mountain]:
    'Steep and slow to walk. Only iron-sand pits are built on it.',
  [Terrain.forest]: 'Slow to walk. Cannot be built on.',
  [Terrain.water]: 'Fresh water. Nobody can walk across it.',
};

const NODE_WORDS: Readonly<Record<NodeId, string>> = {
  [Node.none]: 'Remove trees, rocks and other resources.',
  [Node.tree]: 'Scatter trees for woodcutters to fell.',
  [Node.sapling]: 'Scatter young trees that grow.',
  [Node.rock]: 'Scatter rock for quarries to dig stone from.',
  [Node.sulfurVent]: 'Scatter vents for quarries to dig sulfur from.',
  [Node.ironSand]: 'Scatter iron sand, where iron-sand pits stand.',
  [Node.fish]: 'Scatter fishing grounds on water.',
};

export function editorToolWords(tool: EditorTool): string {
  if (tool.kind === 'terrain') {
    return tool.sea
      ? 'Salt water, where harbours may stand.'
      : TERRAIN_WORDS[tool.terrain];
  }
  if (tool.kind === 'node') return NODE_WORDS[tool.node];
  if (tool.kind === 'height') {
    return tool.dir > 0
      ? 'Raise the ground under the brush.'
      : 'Lower the ground under the brush.';
  }
  if (tool.kind === 'level') {
    return 'Flatten land to the height where the stroke began.';
  }
  if (tool.kind === 'noise') return 'Make the ground under the brush uneven.';
  return 'Drag a headquarters to move where that player starts.';
}
