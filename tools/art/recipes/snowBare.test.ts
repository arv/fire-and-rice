import {describe, expect, it} from 'vitest';
import {BUILDING_RECIPES} from './buildings.ts';
import type {BuildingRecipe, Part} from './types.ts';

/** What each trade works with, by the name of its piece: the snow does not
 * lie on it (kit.ts `bare`). */
const WORK: Readonly<Record<string, readonly string[]>> = {
  smithy: ['SM_Prop_Anvil_01', 'SM_Prop_Tool_Tongs_01'],
  swordsmith: ['SM_Prop_Anvil_01', 'SM_Prop_Wet_Stone_01'],
  tatara: ['SM_Prop_Furnace_01', 'SM_Prop_Tool_Tongs_01'],
  powderMill: ['SM_Prop_Grinding_Stone_01', 'SM_Prop_Water_Basin_01'],
  charcoalKiln: ['SM_Prop_Tool_Tongs_01', 'SM_Prop_Ladder_01'],
  sakeBrewery: ['SM_Prop_Vat_01', 'SM_Prop_Fermentation_Crock_01'],
  teaHouse: ['SM_Prop_Kettle_01', 'SM_Prop_Tea_Set_01'],
  stable: ['SM_Prop_Bucket_02', 'SM_Prop_Bath_01'],
  scribeHouse: ['SM_Prop_Desk_01', 'SM_Prop_Table_01'],
  woodcutter: ['SM_Gen_Wep_Axe_01', 'SM_Gen_Env_Log_02'],
  quarry: ['SM_Prop_Workbench_01', 'SM_Prop_Mallet_01'],
  forester: ['SM_Prop_Rake_01', 'SM_Prop_Tool_Hoe_01'],
  ironSandPit: ['SM_Gen_Wep_Spade_01', 'SM_Prop_Bath_01'],
  granary: ['SM_Prop_Threshing_Comb_01', 'SM_Prop_Winnowing_Basket_01'],
  fishery: ['SM_Prop_Drying_Rack_01', 'SM_Prop_Basket_02'],
  harbour: ['SM_Gen_Prop_Crate_02', 'SM_Prop_Barrel_01'],
  market: ['SM_Gen_Prop_Coin_Stack_01', 'SM_Prop_Rug_02'],
};

function recipe(key: string): BuildingRecipe {
  const found = BUILDING_RECIPES.find(r => r.key === key);
  if (!found) throw new Error(`no recipe called ${key}`);
  return found;
}

describe('the snow and the work of a trade', () => {
  for (const [key, names] of Object.entries(WORK)) {
    it(`stays off the ${key}'s ${names.join(' and ')}`, () => {
      for (const name of names) {
        const parts = recipe(key).parts.filter(
          (part: Part) => 'piece' in part && part.piece === name,
        );
        expect(parts.length, `${key} has a ${name}`).toBeGreaterThan(0);
        for (const part of parts) expect(part).toHaveProperty('bare', true);
      }
    });
  }

  it('leaves the roofs to the snow', () => {
    for (const {parts} of BUILDING_RECIPES) {
      for (const part of parts) {
        if ('roof' in part) expect(part).not.toHaveProperty('bare');
      }
    }
  });
});
