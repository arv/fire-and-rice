/**
 * A town at the scale the design asks for, to measure the sim by: some 500
 * carriers among about 200 buildings on the largest map. Rows of woodcutters
 * stand in their own strips of forest, rows of kilns between them, a few
 * sites are always going up, and extra storehouses stand in for the
 * granaries to come. Supplies never run short, so everybody stays busy.
 */
import {START_STOCK} from '../defs/economy.ts';
import {addGoods, goodCount, goodEntries} from '../defs/goods.ts';
import {placementProblem} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import {playMin} from '../map.ts';
import {consume} from '../systems/logisticsLedger.ts';
import {bareWorld} from '../testUtils.ts';
import {placeBuilding, type World} from '../world.ts';
import {plantGrove, spawnSettlers} from './scenario.ts';

/** The play square's side. */
const PLAY = 128;
const BANDS = 8;
const BAND_DEPTH = 15;

export interface TownSize {
  carriers: number;
  buildings: number;
}

/** Build the town. `carriers` is on top of the settlers its posts take. */
export function town(size: TownSize = {carriers: 500, buildings: 200}): World {
  const world = bareWorld(1, PLAY, 5);
  const m = playMin(world.map);
  const {map} = world;
  const put = (
    type: BuildingType,
    x: number,
    y: number,
    built: boolean,
  ): boolean => {
    const view = {map, buildings: world.buildings.values()};
    if (placementProblem(view, 0, type, x, y, 0) !== null) return false;
    placeBuilding(world, type, 0, x, y, {built});
    return true;
  };

  // Storehouses: one in the middle of each quarter and one at the centre.
  const spots = [
    [62, 62],
    [30, 30],
    [94, 30],
    [30, 94],
    [94, 94],
  ];
  for (const [x, y] of spots) {
    put(BuildingTypeId.headquarters, m + x!, m + y!, true);
  }
  const stores = [...world.buildings.values()];
  for (const store of stores) {
    for (const [good, n] of goodEntries(START_STOCK)) {
      store.stock[good] = n * 40;
    }
  }

  // Bands of work: forest with woodcutters along its edge, then kilns.
  let placed = stores.length;
  let sites = 0;
  for (let band = 0; band < BANDS && placed < size.buildings; band++) {
    const top = m + 4 + band * BAND_DEPTH;
    for (let x = m + 4; x < m + PLAY - 4 && placed < size.buildings; x += 5) {
      if (put(BuildingTypeId.woodcutter, x, top + 5, true)) placed++;
      const kiln = placed % 9 === 0;
      const type = kiln ? BuildingTypeId.market : BuildingTypeId.charcoalKiln;
      // Every ninth is a site still going up.
      if (placed < size.buildings && put(type, x, top + 9, !kiln)) {
        placed++;
        if (kiln) sites++;
      }
    }
  }
  plantForests(world);
  const posts = [...world.buildings.values()].length;
  for (const store of stores) {
    store.stock[GoodId.axe] = size.buildings;
    store.stock[GoodId.hammer] = sites + 5;
    spawnSettlers(
      world,
      0,
      store.x + 1,
      store.y + 6,
      Math.ceil((size.carriers + posts) / stores.length),
    );
  }
  world.pendingDeltas.length = 0;
  return world;
}

/** Fill the bands' forest strips with trees again, where nobody stands. */
export function plantForests(world: World): void {
  const {map} = world;
  const m = playMin(map);
  for (let band = 0; band < BANDS; band++) {
    const top = m + 4 + band * BAND_DEPTH;
    plantGrove(world, m + 3, top, PLAY - 6, 3, 4);
  }
}

/** Use up what the kilns have on hand, so that demand for logs never lets
 * up: far more hauling than their own pace would ask for. */
export function drainKilns(world: World): void {
  for (const b of world.buildings.values()) {
    if (b.type !== BuildingTypeId.charcoalKiln) continue;
    const logs = goodCount(b.inputs, GoodId.log);
    if (logs === 0) continue;
    addGoods(b.inputs, GoodId.log, -logs);
    consume(world, b.owner, GoodId.log, logs);
  }
}
