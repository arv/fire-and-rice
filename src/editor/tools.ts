/**
 * The editor's tools as data: one list drives the buttons and the keys.
 */
import {NODE_DEFS, TERRAIN_DEFS} from '../sim/defs/terrain.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {Tool} from './brush.ts';

/** A brush, or dragging a headquarters to a new start. */
export type EditorTool = Tool | {kind: 'start'};

export interface Choice {
  name: string;
  /** The key that picks it, as the keycap reads. */
  key: string;
  tool: EditorTool;
}

const TERRAIN_KEYS = '123456';
const NODE_KEYS = ['X', 'Q', 'W', 'E', 'R', 'T', 'Y'];

export const TOOL_GROUPS: readonly {title: string; choices: Choice[]}[] = [
  {
    title: 'Ground',
    choices: [
      ...TERRAIN_DEFS.map((d, i) => ({
        name: d.id === Terrain.water ? 'River or lake' : d.name,
        key: TERRAIN_KEYS[i]!,
        tool: {kind: 'terrain' as const, terrain: d.id},
      })),
      {
        name: 'Sea',
        key: '7',
        tool: {kind: 'terrain', terrain: Terrain.water, sea: true},
      },
    ],
  },
  {
    title: 'Resources',
    choices: NODE_DEFS.map((d, i) => ({
      name: d.id === Node.none ? 'Erase' : d.name,
      key: NODE_KEYS[i]!,
      tool: {kind: 'node' as const, node: d.id},
    })),
  },
  {
    title: 'Height',
    choices: [
      {name: 'Raise', key: 'U', tool: {kind: 'height', dir: 1}},
      {name: 'Lower', key: 'J', tool: {kind: 'height', dir: -1}},
      {name: 'Level', key: 'L', tool: {kind: 'level'}},
      {name: 'Roughen', key: 'N', tool: {kind: 'noise'}},
    ],
  },
  {
    title: 'Seats',
    choices: [{name: 'Move start', key: 'M', tool: {kind: 'start'}}],
  },
];

export const CHOICES: readonly Choice[] = TOOL_GROUPS.flatMap(g => g.choices);

/** The widest brush; the narrowest, 0, is a single tile. */
export const MAX_RADIUS = 12;
