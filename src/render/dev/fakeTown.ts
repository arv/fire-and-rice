/**
 * The town of the dev pages: a building in every kind of trouble, and one of
 * every design (town.ts makes it).
 */
import * as State from '../../sim/ids/buildingStateEnum.ts';
import * as Status from '../../sim/ids/buildingStatusEnum.ts';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Crop from '../../sim/ids/cropStageEnum.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as Upgrade from '../../sim/ids/upgradeIdEnum.ts';
import {makeTown as makeTownOf, type Town, type TownPlan} from '../town.ts';

const working = {status: Status.ok, progress01: 0.5, staffed: true};

const PLANS: readonly TownPlan[] = [
  {
    type: B.headquarters,
    dx: 0,
    dy: 0,
    with: {
      stock: {
        [Good.log]: 40,
        [Good.stone]: 22,
        [Good.rice]: 60,
        [Good.axe]: 3,
        [Good.hammer]: 3,
        [Good.spear]: 5,
        [Good.sake]: 2,
      },
    },
  },
  // Goods piling up: nobody takes them away.
  {
    type: B.woodcutter,
    dx: -10,
    dy: -6,
    with: {status: Status.outputFull, outputs: {[Good.log]: 12}},
  },
  {
    type: B.woodcutter,
    dx: -13,
    dy: -9,
    with: {...working, outputs: {[Good.log]: 3}},
  },
  {
    type: B.charcoalKiln,
    dx: -7,
    dy: 5,
    with: {...working, inputs: {[Good.log]: 4}, outputs: {[Good.charcoal]: 2}},
  },
  {
    type: B.charcoalKiln,
    dx: -4,
    dy: 8,
    with: {status: Status.noInput, missing: Good.log},
  },
  {
    type: B.charcoalKiln,
    dx: -11,
    dy: 8,
    with: {
      status: Status.outputFull,
      inputs: {[Good.log]: 6},
      outputs: {[Good.charcoal]: 8, [Good.ash]: 5},
    },
  },
  {
    type: B.quarry,
    dx: 9,
    dy: 10,
    with: {
      status: Status.noFood,
      missing: Good.rice,
      outputs: {[Good.stone]: 4},
    },
  },
  {
    type: B.tatara,
    dx: 8,
    dy: -4,
    with: {
      status: Status.noInput,
      missing: Good.charcoal,
      inputs: {[Good.ironSand]: 6},
    },
  },
  {
    type: B.smithy,
    dx: 5,
    dy: -8,
    with: {status: Status.noTool, missing: Good.hammer},
  },
  {
    type: B.smithy,
    dx: 11,
    dy: 1,
    with: {
      ...working,
      inputs: {[Good.pigIron]: 2, [Good.charcoal]: 2},
      outputs: {[Good.spear]: 3, [Good.axe]: 1},
    },
  },
  {
    type: B.sakeBrewery,
    dx: -2,
    dy: -9,
    with: {...working, inputs: {[Good.rice]: 6}, outputs: {[Good.sake]: 4}},
  },
  {
    type: B.fishery,
    dx: 14,
    dy: -14,
    with: {...working, outputs: {[Good.fish]: 5}},
  },
  {
    type: B.forester,
    dx: -14,
    dy: -3,
    with: {status: Status.noWorker},
  },
  {
    type: B.ironSandPit,
    dx: 12,
    dy: -9,
    with: {status: Status.noResource},
  },
  {type: B.ricePaddy, dx: 3, dy: 11, with: working},
  {
    type: B.ricePaddy,
    dx: 6,
    dy: 11,
    with: {
      status: Status.outputFull,
      outputs: {[Good.rice]: 12, [Good.straw]: 12},
    },
  },
  {
    type: B.granary,
    dx: 4,
    dy: 5,
    with: {stock: {[Good.rice]: 30, [Good.fish]: 8}},
  },
  {type: B.stable, dx: -7, dy: -3, with: {status: Status.paused, paused: true}},
  {
    type: B.fort,
    dx: -6,
    dy: 13,
    with: {
      state: State.site,
      needs: {[Good.stone]: 3, [Good.log]: 1},
      status: Status.noMaterials,
      missing: Good.stone,
    },
  },
  {
    type: B.market,
    dx: -13,
    dy: 3,
    with: {state: State.site, needs: {}, build01: 0.55},
  },
  {
    type: B.shrine,
    dx: 4,
    dy: -3,
    with: working,
  },
  {
    type: B.temple,
    dx: -6,
    dy: -13,
    with: {
      state: State.site,
      needs: {[Good.coin]: 10, [Good.log]: 4, [Good.stone]: 4},
      status: Status.unreachable,
      missing: Good.log,
    },
  },
  {type: B.watchtower, dx: 16, dy: 5, with: working},
  {type: B.castle, dx: 10, dy: -17, with: working},
  {type: B.teaHouse, dx: -4, dy: -5, with: working},
  {type: B.scribeHouse, dx: 0, dy: 8, with: working},
  // The rest of the designs, and more of the common ones: a busy town.
  {type: B.harbour, dx: -20, dy: -14, with: working},
  {type: B.castleTown, dx: 19, dy: -3, with: working},
  {type: B.teaPlantation, dx: -19, dy: 12, with: working},
  {type: B.swordsmith, dx: 14, dy: 8, with: working},
  {type: B.powderMill, dx: 18, dy: 12, with: working},
  {type: B.market, dx: 9, dy: -13, with: working},
  {type: B.temple, dx: -16, dy: 18, with: working},
  {type: B.shrine, dx: -9, dy: 16, with: working},
  {type: B.granary, dx: -17, dy: 3, with: working},
  {type: B.stable, dx: 13, dy: 15, with: working},
  {type: B.forester, dx: -18, dy: -8, with: working},
  {type: B.ironSandPit, dx: 20, dy: -12, with: working},
  {type: B.quarry, dx: 20, dy: 18, with: working},
  {type: B.woodcutter, dx: -22, dy: -2, with: working},
  {type: B.woodcutter, dx: -21, dy: 7, with: working},
  {type: B.woodcutter, dx: -9, dy: -17, with: working},
  {type: B.charcoalKiln, dx: -14, dy: 13, with: working},
  {type: B.charcoalKiln, dx: 1, dy: -14, with: working},
  {type: B.fishery, dx: 2, dy: 16, with: working},
  {type: B.ricePaddy, dx: -3, dy: 16, with: working},
  {
    type: B.ricePaddy,
    dx: 0,
    dy: 13,
    with: {...working, crop: Crop.growing, cropLoads: 12},
  },
  {
    type: B.ricePaddy,
    dx: 9,
    dy: 15,
    with: {...working, crop: Crop.ripe, cropLoads: 7},
  },
  // Improved: a weir, fertilised and surveyed.
  {
    type: B.ricePaddy,
    dx: 3,
    dy: 15,
    with: {
      ...working,
      crop: Crop.growing,
      cropLoads: 18,
      upgrades: [Upgrade.irrigationWeir, Upgrade.fertilising],
      surveyed: true,
    },
  },
  {type: B.sakeBrewery, dx: 16, dy: -7, with: working},
  {type: B.teaHouse, dx: -17, dy: -3, with: working},
  {type: B.smithy, dx: -3, dy: -19, with: working},
  {type: B.tatara, dx: 3, dy: -20, with: working},
  {type: B.scribeHouse, dx: 16, dy: 1, with: working},
  {
    type: B.fort,
    dx: -12,
    dy: -7,
    with: {...working, upgrade: Upgrade.castle, needs: {[Good.stone]: 5}},
  },
  {type: B.fort, dx: 8, dy: 3, with: working},
  {
    type: B.temple,
    dx: 13,
    dy: -2,
    with: {state: State.site, needs: {}, build01: 0.35},
  },
  {
    type: B.castle,
    dx: -13,
    dy: -18,
    with: {state: State.site, needs: {}, build01: 0.75},
  },
  // A rival's camp, out in the fog.
  {type: B.headquarters, dx: 30, dy: 26, owner: 1},
  {type: B.watchtower, dx: 24, dy: 20, owner: 1},
  {type: B.fort, dx: 20, dy: 26, owner: 1},
];

export function makeTown(walkers: number, play?: number): Town {
  return makeTownOf(PLANS, walkers, play);
}
