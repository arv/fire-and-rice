/**
 * The shrine: a small rice shrine in a gravelled yard. The pack's own shrine
 * hall stands at the back inside a low red fence, and the red torii hung with
 * a rope and paper lanterns stands over the way in: the torii is the tell,
 * and the pale gravel under it makes the red show from the game camera. Two
 * stone foxes watch from pedestals in front of the gate; inside are a stack
 * of sake barrels given by the village, a post hung with prayer papers, a
 * basin to rinse the hands and two stone lanterns.
 *
 * The priest works out in front of the gate, where its beam and rope do not
 * hide him: turned to whoever comes, the wand swung over them, and turned to
 * the shrine through the gate, bowing (`post`, and src/render/art/
 * workClipsQuiet.ts).
 *
 * Everything is the pack's own; nothing is built by our code.
 */
import {piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

/** The torii and the rope made to hang in it share a pivot and a scale. */
const GATE_AT: Vec3 = [0, 0, 0.75];
const GATE_SCALE = 0.58;

/** Where the red fence runs, east and west, from the gate back. */
const FENCE_X = 1.85;

/**
 * A fox on a pedestal, out in front of the gate. Unturned, the pack's fox
 * faces east.
 */
function fox(x: number, turn: number): Part[] {
  const z = 1.45;
  return [
    piece('SM_Prop_Plinth_01', [x, 0, z], 0, [0.6, 0.55, 0.62]),
    piece('SM_Prop_Statue_01', [x, 0.44, z], turn, 0.66),
  ];
}

const shrine: BuildingRecipe = {
  key: 'shrine',
  name: 'Shrine',
  size: 1,
  tell: 'red torii gate',
  post: [
    {x: 0, z: GATE_AT[2] + 0.45, face: 0, work: 0, seconds: 12},
    {x: 0, z: GATE_AT[2] + 0.9, face: 180, work: 1, seconds: 10},
  ],
  parts: [
    // The pale raked gravel of the yard.
    piece('SM_Env_Sand_Pattern_01', [0, 0.01, 0.1], 0, [1.38, 1, 1.15]),
    piece('SM_Bld_Shrine_01', [0, 0, -0.93], 0, 0.65),
    piece('SM_Prop_Torii_Gate_01', GATE_AT, 0, GATE_SCALE),
    piece('SM_Prop_Torii_Gate_01_Insert_01', GATE_AT, 0, GATE_SCALE),
    // The low red fence round the sides, from the gate's posts back.
    piece('SM_Bld_Railing_03', [-FENCE_X, 0, 0.55], 90, [0.95, 0.85, 1]),
    piece('SM_Bld_Railing_03', [FENCE_X, 0, 0.55], 90, [0.95, 0.85, 1]),
    // Turned to face whoever comes in, each a little towards the path.
    ...fox(-1.15, -30),
    ...fox(1.15, -150),
    // The offerings: sake barrels along the west fence, prayer papers east.
    piece('SM_Prop_Sake_Barrel_01', [-1.4, 0, -0.85], 80, 0.75),
    piece('SM_Prop_Sake_Barrel_01', [-1.4, 0, -0.25], 100, 0.75),
    piece('SM_Prop_Prayer_Letters_08', [1.45, 0, -0.95], 0, 0.85),
    // The basin where hands are rinsed, inside the gate.
    piece('SM_Prop_Water_Basin_01', [1.4, 0, 0.05], -90, 0.75),
    piece('SM_Prop_Water_Basin_01_Insert_01', [1.4, 0, 0.05], -90, 0.75),
    // Stone lanterns at the back corners, clear of the crossbeam.
    piece('SM_Prop_Lantern_Stone_02', [-1.5, 0, -1.65], 0, 0.85),
    piece('SM_Prop_Lantern_Stone_02_Candle_01', [-1.5, 0, -1.65], 0, 0.85),
    piece('SM_Prop_Lantern_Stone_02', [1.5, 0, -1.65], 0, 0.85),
    piece('SM_Prop_Lantern_Stone_02_Candle_01', [1.5, 0, -1.65], 0, 0.85),
  ],
};

export default shrine;
