/**
 * The shrine: a small rice shrine in a gravelled yard. A red torii hung with
 * a rope and paper lanterns stands over the path, two stone foxes watch from
 * pedestals, and the pack's own shrine hall sits at the back on a terrace.
 * The torii is the tell; the pale gravel under it makes the red show from the
 * game camera.
 */
import {block, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

/** The torii and the rope made to hang in it share a pivot and a scale. */
const GATE_AT: Vec3 = [0, 0, 0.75];
const GATE_SCALE = 0.58;

/**
 * A fox on a stepped stone pedestal, out in front of the gate: behind it the
 * crossbeam would hide the fox from the game camera. Unturned, the pack's fox
 * faces east.
 */
function fox(x: number, turn: number): Part[] {
  const z = 1.5;
  return [
    block('box', 'stone', [x, 0, z], [0.56, 0.16, 0.66]),
    block('box', 'stone', [x, 0.16, z], [0.4, 0.34, 0.5]),
    block('box', 'stone', [x, 0.5, z], [0.5, 0.08, 0.62]),
    piece('SM_Prop_Statue_01', [x, 0.58, z], turn, 0.72),
  ];
}

const shrine: BuildingRecipe = {
  key: 'shrine',
  name: 'Shrine',
  size: 1,
  tell: 'red torii gate',
  post: {x: 0, z: -0.2, face: 180},
  parts: [
    // The yard, stepping stones to the hall and the hall's terrace.
    block('box', 'stone', [0, 0, 0], [3.8, 0.04, 3.8]),
    ...[0.4, 0.96, 1.52].map(z =>
      block('box', 'stone', [0, 0, z], [0.72, 0.09, 0.44]),
    ),
    block('box', 'stone', [0, 0, -0.9], [2.3, 0.22, 2]),
    piece('SM_Bld_Shrine_01', [0, 0.22, -0.93], 0, 0.65),
    piece('SM_Prop_Torii_Gate_01', GATE_AT, 0, GATE_SCALE),
    piece('SM_Prop_Torii_Gate_01_Insert_01', GATE_AT, 0, GATE_SCALE),
    // Turned to face whoever comes in, each a little towards the path.
    ...fox(-1.35, -30),
    ...fox(1.35, -150),
    // At the back corners, clear of the crossbeam from the game camera.
    piece('SM_Prop_Lantern_Stone_01', [-1.6, 0.04, -1.6]),
    piece('SM_Prop_Lantern_Stone_01', [1.6, 0.04, -1.6]),
  ],
};

export default shrine;
