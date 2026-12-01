/**
 * The scribe house: a raised study of paper screens at the back, and in the
 * yard the work that sets it apart, a land survey: the map of the paddies
 * spread on a low table, the banded measuring rods in their rack, the
 * measuring rope and the boundary stakes. The yard is where the work shows,
 * since from the game camera the eaves hide anything indoors.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Surface} from '../../recipes/types.ts';

/** The map table's middle, and the height of its top. */
const MAP = [-0.65, 1.15] as const;
const TOP = 0.39;

/** A flat patch or ink stroke on the map, measured from the map's middle. */
function ink(
  surface: Surface,
  x: number,
  z: number,
  width: number,
  depth: number,
  turn = 0,
  layer = 0,
): Part {
  return block(
    'box',
    surface,
    [MAP[0] + x, TOP + 0.012 + layer * 0.004, MAP[1] + z],
    [width, 0.008, depth],
    turn,
  );
}

/** A measuring rod, banded red and white so each length can be counted. */
function rod(x: number, z: number, bands: number): Part[] {
  const band = 0.3;
  return Array.from({length: bands}, (_, i) =>
    block(
      'drum',
      i % 2 ? 'vermilion' : 'cloth',
      [x, i * band, z],
      [0.08, band, 0.08],
    ),
  );
}

/** The paper strips tied under a sighting rod's tip, to be seen across a field. */
function tassel(x: number, y: number, z: number): Part[] {
  return Array.from({length: 7}, (_, i) => ({
    block: 'box',
    surface: 'cloth',
    at: [x, y, z],
    turn: i * (360 / 7),
    // Hanging from the tie, flared a little.
    tilt: [152, 0],
    size: [0.07, i % 2 ? 0.34 : 0.4, 0.012],
  }));
}

/** A boundary stake with its top painted red. */
function stake(x: number, z: number, height: number): Part[] {
  return [
    block('box', 'cutwood', [x, 0, z], [0.07, height, 0.07], 20),
    block('box', 'vermilion', [x, height, z], [0.09, 0.12, 0.09], 20),
  ];
}

const scribeHouse: BuildingRecipe = {
  key: 'scribeHouse',
  name: 'Scribe house',
  size: 1,
  tell: 'a survey map on a low table beside banded measuring rods',
  post: {x: 0.72, z: 1.9, face: 180},
  parts: [
    // The study, on a raised floor to keep the paper dry.
    block('box', 'wood', [-0.45, 0, -0.9], [2.36, 0.26, 1.56]),
    ...house({
      at: [-0.45, 0.26, -0.9],
      size: [2.3, 1.5],
      height: 1.85,
      front: ['slats', 'door', 'slats'],
      back: ['plain', 'plain'],
      left: ['slats'],
      right: ['slats'],
      roof: 'shingle',
      rise: 1.15,
      eaves: [0.25, 0.32],
    }),
    // The narrow porch along the front, and the step down from it.
    block('box', 'cutwood', [-0.45, 0.18, 0.05], [2.36, 0.08, 0.4]),
    post(-1.56, 0.18, 0.18, 0, 0.2),
    post(0.66, 0.18, 0.18, 0, 0.2),
    block('box', 'stone', [-0.45, 0, 0.36], [0.7, 0.1, 0.22]),

    // The map of the paddies, on a low table.
    piece('SM_Prop_Table_01', [MAP[0], 0, MAP[1]], 90, [1.15, 1.25, 1.35]),
    block('box', 'cloth', [MAP[0], TOP, MAP[1]], [1.74, 0.012, 0.94]),
    // The plots already surveyed, the stream, and the paths between.
    ink('straw', -0.56, -0.22, 0.44, 0.32),
    ink('straw', -0.04, -0.24, 0.48, 0.28),
    ink('straw', -0.5, 0.18, 0.52, 0.34),
    ink('water', 0.42, -0.14, 0.1, 0.52, 24, 1),
    ink('water', 0.47, 0.26, 0.1, 0.4, -18, 1),
    ink('charred', -0.15, -0.02, 1.3, 0.025, 3, 2),
    ink('charred', -0.3, -0.22, 0.025, 0.38, 6, 2),
    ink('charred', -0.18, 0.2, 0.025, 0.4, -8, 2),
    ink('charred', 0.22, -0.22, 0.025, 0.36, 24, 2),
    ink('charred', 0.12, 0.28, 0.46, 0.025, -6, 2),
    // The surveyor's seal.
    ink('vermilion', 0.7, -0.34, 0.1, 0.1, 0, 2),
    // A roll of paper holds one end flat.
    piece('SM_Prop_Scroll_01', [MAP[0] - 0.83, TOP, MAP[1]], 0, 1.25),

    // The writing things, on a stand by the table.
    piece('SM_Prop_Stand_01', [0.72, 0, 1.45], -15, [1.3, 1.5, 1.3]),
    piece('SM_Prop_Inkstone_01', [0.62, 0.23, 1.47], -15, 1.4),
    piece('SM_Prop_Brush_Holder_01', [0.92, 0.23, 1.41]),
    piece('SM_Prop_Scroll_02', [0.9, 0, 0.75], -30),

    // The measuring rods, stood upright in their rack.
    post(1.15, -0.62, 1.25, 0, 0.22),
    post(1.9, -0.62, 1.25, 0, 0.22),
    block('box', 'wood', [1.525, 1.12, -0.62], [0.9, 0.09, 0.09]),
    ...rod(1.32, -0.53, 8),
    ...rod(1.53, -0.53, 9),
    ...rod(1.74, -0.53, 7),
    ...tassel(1.53, 2.68, -0.53),
    block('drum', 'charred', [1.53, 2.66, -0.53], [0.11, 0.07, 0.11]),

    // The measuring rope, coiled, and stakes waiting to be driven.
    piece('SM_Gen_Prop_Rope_03', [1.5, 0, 0.12], 0, [0.55, 1.6, 0.55]),
    piece('SM_Prop_Bucket_01', [1.62, 0, 1.12], 0, 0.9),
    ...stake(1.54, 1.08, 0.66),
    ...stake(1.7, 1.1, 0.74),
    ...stake(1.63, 1.19, 0.58),
  ],
};

export default scribeHouse;
