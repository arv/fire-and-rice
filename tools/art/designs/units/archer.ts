/**
 * Whoever has taken up a watchtower's bow: a villager in a quilted vest with a
 * white headband, the longbow in the left hand. The tower keeps the bows, so
 * any trade that runs in looks like this up on the deck.
 *
 * The design is at full draw: the bow arm straight out ahead, the right hand
 * drawn back to the cheek, its elbow out behind. The clips let the bow down
 * from here (src/render/art/archerClips.ts).
 */
import type {Item, UnitRecipe} from '../../recipes/unitTypes.ts';

const BAND: Item = {
  wear: {kind: 'headcloth', colour: 0xe8e2d2, band: true},
  on: 'head',
  at: [0, 0, 0],
};

/** Gripped a third of the way up, the stave upright. */
const BOW: Item = {bow: true, on: 'hand_l', at: [0.01, 0, 0.07]};

const archer: UnitRecipe = {
  key: 'archer',
  name: 'Archer',
  body: 'SK_Chr_Generic_Male_01',
  pose: {
    upperarm_l: [0.12, 0.04, 1],
    lowerarm_l: [0.05, 0.04, 1],
    upperarm_r: [-0.7, 0.12, -0.55],
    lowerarm_r: [0.65, 0.12, 0.75],
  },
  hands: {hand_r: 'bar'},
  outfit: {
    coat: 'vest',
    hem: 0.7,
    shirt: 0x8a7a62,
    trousers: 0x5d5a4c,
    sash: 0x3d3530,
    wraps: 0xd8d2c2,
  },
  items: [BAND, BOW],
};

export default archer;
