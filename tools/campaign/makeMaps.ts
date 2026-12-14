/**
 * The campaign's maps, made with the map editor's own tools: each starts as a
 * map the editor generates, takes brush strokes, has its heights shaped as
 * the editor's button does, passes the editor's checks and is written in the
 * map file format. The files open in the editor (?editor, Import) for further
 * work; changing one by hand means dropping its recipe here.
 *
 *   node tools/campaign/makeMaps.ts [--only kurose,ford] [--png DIR]
 *
 * `--png` also draws each map, for a look at it without the game. `--only`
 * makes the maps named and leaves the others' files alone: a map made again
 * after the generator has changed is another map, and its mission's
 * buildings were placed on the old one.
 * Spots are tiles counted from the top-left of the first headquarters, which
 * is how a mission counts its buildings too (sim/defs/missions.ts).
 *
 * The files were changed after they were made (2026-12-14, replay 146): the
 * fords the generator laid then, strips of land five tiles wide, were
 * narrowed in place to causeways one tile wide, as the generator lays them
 * now. Each strip's row or column nearest its middle that a bridge spans
 * stayed land, the rest went back to river on the bed beside it, and no
 * node was left on the causeway or at its ends. Their recipes still make
 * the maps as they were before that.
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
  /** Painted once, where it is drawn: not copied to every seat's share. */
  once?: boolean;
}

interface Recipe {
  file: string;
  name: string;
  size: number;
  players: number;
  seed: number;
  strokes: readonly Stroke[];
  /** Seats moved from where the generator put them, by seat: a spot counted
   * like a stroke's. */
  moved?: Readonly<Record<number, Spot>>;
}

const ground = (terrain: TerrainId): Tool => ({kind: 'terrain', terrain});
const nodes = (node: NodeId): Tool => ({kind: 'node', node});

function paint(tool: Tool, radius: number, ...path: readonly Spot[]): Stroke {
  return {tool, radius, path};
}

/** A stroke for one place on a map of several seats. */
function once(tool: Tool, radius: number, ...path: readonly Spot[]): Stroke {
  return {tool, radius, path, once: true};
}

/** A knob of rock a short walk from home with three tiles of iron sand on it:
 * single clicks, since a wider node brush scatters. */
function ironOutcrop(x: number, y: number, brush = paint): Stroke[] {
  return [
    brush(ground(Terrain.mountain), 2.5, [x, y]),
    ...[
      [x, y - 1],
      [x + 1, y],
      [x, y + 1],
    ].map(([tx, ty]) => brush(nodes(Node.ironSand), 0, [tx!, ty!])),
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
  // The Crow's Harvest, chapters 1 and 5: the village of Kurose in its wet
  // valley (the first seat), and across the mountain a hideout shut in by
  // woods and hills (the second).
  {
    file: 'kurose',
    name: 'Kurose',
    size: 96,
    players: 2,
    seed: 31,
    strokes: [
      once(ground(Terrain.wetFlat), 4, [-4, 10], [5, 12]),
      once(ground(Terrain.wetFlat), 3, [10, 4]),
      ...ironOutcrop(17, -7, once),
      once(ground(Terrain.hillside), 4, [38, 52], [44, 57], [54, 56]),
      once(ground(Terrain.forest), 4, [37, 42], [36, 50]),
      once(nodes(Node.tree), 4, [37, 42], [36, 50]),
      once(ground(Terrain.forest), 3, [56, 40], [58, 47]),
      once(nodes(Node.tree), 3, [56, 40], [58, 47]),
    ],
  },
  // Chapter 2: a hollow in the hills with a pond, and wet ground enough for
  // a first year's paddies.
  {
    file: 'hollow',
    name: 'The Hollow',
    size: 80,
    players: 2,
    seed: 13,
    strokes: [
      once(ground(Terrain.wetFlat), 4, [-6, 6], [2, 10]),
      once(ground(Terrain.hillside), 3, [-12, -8], [-2, -12], [8, -11]),
      once(ground(Terrain.forest), 3, [10, 2], [12, 8]),
      once(nodes(Node.tree), 3, [10, 2], [12, 8]),
    ],
  },
  // Chapter 3: two long lakes from the mountain to the sea on either hand,
  // so that the only way between the two valleys is over the mountain.
  {
    file: 'pass',
    name: 'The Pass',
    size: 80,
    players: 2,
    seed: 17,
    strokes: [
      once(ground(Terrain.water), 2.5, [62, -21], [46, -4], [29, 13]),
      once(ground(Terrain.water), 2.5, [14, 28], [-2, 44], [-20, 61]),
      once(ground(Terrain.mountain), 3, [18, 17], [25, 23]),
    ],
  },
  // Chapter 4: three seats about a mountain, as the generator makes them.
  {
    file: 'hinoki',
    name: 'Hinoki',
    size: 112,
    players: 3,
    seed: 23,
    strokes: [],
  },
];

function make(recipe: Recipe): EditorMapState {
  const state = createGeneratedMap(recipe);
  state.name = recipe.name;
  const home = state.starts[0]!;
  // With rivals, a stroke is copied to every seat's share of the map.
  for (const {tool, path, radius, once: single} of recipe.strokes) {
    const folds = single ? 1 : recipe.players;
    const at = path.map(([x, y]) => ({x: home.x + x, y: home.y + y}));
    for (let i = 0; i < Math.max(1, at.length - 1); i++) {
      const from = at[i]!;
      const to = at[i + 1] ?? from;
      applyStroke(state, tool, from.x, from.y, to.x, to.y, {radius, folds});
    }
  }
  for (const [seat, [x, y]] of Object.entries(recipe.moved ?? {})) {
    state.starts[Number(seat)] = {x: home.x + x, y: home.y + y};
  }
  shapeToTerrain(state);
  return state;
}

const png = process.argv.indexOf('--png');
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt < 0 ? null : process.argv[onlyAt + 1]!.split(',');
for (const recipe of RECIPES) {
  if (only && !only.includes(recipe.file)) continue;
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
