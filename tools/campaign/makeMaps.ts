/**
 * The campaign's maps, made with the map editor's own tools: each starts as a
 * map the editor generates, takes brush strokes, has its heights shaped as
 * the editor's button does, passes the editor's checks and is written in the
 * map file format. The files open in the editor (?editor, Import) for further
 * work; changing one by hand means dropping its recipe here.
 *
 *   node tools/campaign/makeMaps.ts [--png DIR]
 *
 * `--png` also draws each map, for a look at it without the game.
 * Spots are tiles counted from the top-left of the first headquarters, which
 * is how a mission counts its buildings too (sim/defs/missions.ts).
 */
import {writeFileSync} from 'node:fs';
import {analyse} from '../../src/editor/analysis.ts';
import {applyStroke, type Tool} from '../../src/editor/brush.ts';
import {
  createGeneratedMap,
  type EditorMapState,
} from '../../src/editor/editorMap.ts';
import {serializeEditorMap} from '../../src/editor/format.ts';
import {shapeToTerrain} from '../../src/editor/reshape.ts';
import * as Node from '../../src/sim/ids/nodeIdEnum.ts';
import * as Terrain from '../../src/sim/ids/terrainIdEnum.ts';
import type {NodeId, TerrainId} from '../../src/sim/ids/types.ts';
import {drawMap} from './drawMap.ts';

type Spot = readonly [number, number];

interface Stroke {
  tool: Tool;
  /** One spot is a single click; more are a drag through them. */
  path: readonly Spot[];
  radius: number;
}

interface Recipe {
  file: string;
  name: string;
  size: number;
  players: number;
  seed: number;
  strokes: readonly Stroke[];
}

const ground = (terrain: TerrainId): Tool => ({kind: 'terrain', terrain});
const nodes = (node: NodeId): Tool => ({kind: 'node', node});

function paint(tool: Tool, radius: number, ...path: readonly Spot[]): Stroke {
  return {tool, radius, path};
}

/** A knob of rock a short walk from home with three tiles of iron sand on it:
 * single clicks, since a wider node brush scatters. */
function ironOutcrop(x: number, y: number): Stroke[] {
  return [
    paint(ground(Terrain.mountain), 2.5, [x, y]),
    ...[
      [x, y - 1],
      [x + 1, y],
      [x, y + 1],
    ].map(([tx, ty]) => paint(nodes(Node.ironSand), 0, [tx!, ty!])),
  ];
}

const RECIPES: readonly Recipe[] = [
  // Mission 1: the generator's home, shut into a valley by a ridge with one
  // pass to the south-east.
  {
    file: 'valley',
    name: 'The Mountain Valley',
    size: 80,
    players: 1,
    seed: 21,
    strokes: [
      paint(
        ground(Terrain.mountain),
        3,
        [-19, 28],
        [-6, 27],
        [8, 25],
        [16, 21],
      ),
      paint(
        ground(Terrain.mountain),
        3,
        [26, 13],
        [34, 3],
        [35, -8],
        [33, -19],
      ),
      // Wood enough to the west that two woodcutters last the lesson.
      paint(ground(Terrain.forest), 4, [-13, -4], [-14, 6]),
      paint(nodes(Node.tree), 4, [-13, -4], [-14, 6]),
    ],
  },
  // Mission 2: wide wet meadows by the home pond, and fish in it.
  {
    file: 'lean',
    name: 'The Lean Years',
    size: 80,
    players: 1,
    seed: 3,
    strokes: [
      paint(ground(Terrain.wetFlat), 4, [-9, 4], [-3, 11]),
      paint(nodes(Node.fish), 3, [-8, 13]),
      paint(nodes(Node.tree), 4, [-12, -6]),
    ],
  },
  // Mission 3: an outcrop with iron sand a short walk west of home, so that
  // the first iron line is not fetched from across the map, and timber for
  // the kilns to the north.
  {
    file: 'iron',
    name: 'Iron from the River Sand',
    size: 96,
    players: 1,
    seed: 5,
    strokes: [
      ...ironOutcrop(-15, -1),
      paint(ground(Terrain.forest), 4, [2, -13], [12, -14]),
      paint(nodes(Node.tree), 4, [2, -13], [12, -14]),
    ],
  },
  // Mission 4: a spur from each side towards the middle, which narrows the
  // ways between the two towns.
  {
    file: 'harvest',
    name: 'Spears at Harvest',
    size: 112,
    players: 2,
    seed: 7,
    strokes: [
      paint(ground(Terrain.mountain), 2, [-2, 34], [8, 31], [14, 28]),
      ...ironOutcrop(-14, -2),
    ],
  },
  // Mission 5: broad wet meadows on both sides of home, so that the paddies a
  // fort's garrison can raise lie close about it.
  {
    file: 'province',
    name: 'The House Laws',
    size: 80,
    players: 1,
    seed: 11,
    strokes: [paint(ground(Terrain.wetFlat), 4, [-8, 3], [-3, 10])],
  },
  // Mission 6: the generator's ground, with tea hills by each home.
  {
    file: 'road',
    name: 'The Road to Kyoto',
    size: 112,
    players: 2,
    seed: 42,
    strokes: [
      paint(ground(Terrain.hillside), 4, [-16, -4], [-17, 3]),
      ...ironOutcrop(-5, -14),
    ],
  },
];

function make(recipe: Recipe): EditorMapState {
  const state = createGeneratedMap(recipe);
  state.name = recipe.name;
  const home = state.starts[0]!;
  // With rivals, a stroke is copied to every seat's share of the map.
  const folds = recipe.players;
  for (const {tool, path, radius} of recipe.strokes) {
    const at = path.map(([x, y]) => ({x: home.x + x, y: home.y + y}));
    for (let i = 0; i < Math.max(1, at.length - 1); i++) {
      const from = at[i]!;
      const to = at[i + 1] ?? from;
      applyStroke(state, tool, from.x, from.y, to.x, to.y, {radius, folds});
    }
  }
  shapeToTerrain(state);
  return state;
}

const png = process.argv.indexOf('--png');
for (const recipe of RECIPES) {
  const state = make(recipe);
  const report = analyse(state);
  console.log(`${recipe.file}: home at ${JSON.stringify(state.starts[0])}`);
  console.log(
    `  ${report.metrics.map(m => `${m.key} ${m.values.join('/')}`).join(', ')}`,
  );
  for (const check of report.checks) {
    console.log(`  ${check.level}: ${check.text}`);
  }
  if (report.checks.some(c => c.level === 'error')) process.exitCode = 1;
  writeFileSync(
    new URL(`../../src/sim/defs/maps/${recipe.file}.map.json`, import.meta.url),
    `${serializeEditorMap(state)}\n`,
  );
  if (png >= 0) {
    drawMap(`${process.argv[png + 1]}/${recipe.file}.png`, state);
  }
}
