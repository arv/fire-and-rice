/**
 * The tick, in order. Every system the design calls for already has its
 * file and its place here, so a task fills in its own file and leaves this
 * list alone. (A system nobody foresaw adds one line.)
 *
 * Order is behaviour: news of the season first, then who may work, then
 * work and hauling, then fighting and walking, then the next queued order,
 * then judging the result. Logistics runs before construction so a load
 * delivered this tick counts this tick.
 */
import {adminSystem} from './admin.ts';
import {combatSystem} from './combat.ts';
import {constructionSystem} from './construction.ts';
import {famineSystem} from './famine.ts';
import {fieldworkSystem} from './fieldwork.ts';
import {harbourSystem} from './harbour.ts';
import {harvestTallySystem} from './harvestTally.ts';
import {historySystem} from './history.ts';
import {logisticsSystem} from './logistics.ts';
import {marketSystem} from './market.ts';
import {movementSystem} from './movement.ts';
import {natureSystem} from './nature.ts';
import {ordersSystem} from './orders.ts';
import {plunderSystem} from './plunder.ts';
import {policiesSystem} from './policies.ts';
import {populationSystem} from './population.ts';
import {productionSystem} from './production.ts';
import {scenarioSystem} from './scenario.ts';
import {seasonSystem} from './season.ts';
import {shippingSystem} from './shipping.ts';
import {spoilageSystem} from './spoilage.ts';
import {staffingSystem} from './staffing.ts';
import type {System} from './system.ts';
import {tiersSystem} from './tiers.ts';
import {varietySystem} from './variety.ts';
import {victorySystem} from './victory.ts';
import {weatherSystem} from './weather.ts';

export const SYSTEMS: readonly System[] = [
  adminSystem(),
  // The match's home layout and omens: state only, read by the others.
  varietySystem(),
  // A mission's script, before anything reads who is on the map.
  scenarioSystem(),
  seasonSystem(),
  weatherSystem(),
  natureSystem(),
  tiersSystem(),
  // Before population: stipends are paid before recruits are.
  policiesSystem(),
  populationSystem(),
  staffingSystem(),
  productionSystem(),
  fieldworkSystem(),
  shippingSystem(),
  logisticsSystem(),
  constructionSystem(),
  spoilageSystem(),
  // After spoilage: rice that goes bad on spring's first tick is last year's.
  harvestTallySystem(),
  marketSystem(),
  harbourSystem(),
  combatSystem(),
  movementSystem(),
  // On arrival, before a unit that is done takes its next queued leg.
  plunderSystem(),
  ordersSystem(),
  victorySystem(),
  // Last, so that they read the tick as it ended.
  famineSystem(),
  historySystem(),
];
