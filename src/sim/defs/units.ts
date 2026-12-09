/**
 * Units (hand-off sections 3, 4 and 10). Speeds are relative to a settler's
 * walk, WALK_SPEED in tiles per second.
 */
import * as Ability from '../ids/abilityIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {AbilityId, UnitTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {MELEE_REACH, SWORD_REACH} from './combat.ts';
import type {GoodAmounts} from './goods.ts';
import {minutes, seconds} from './time.ts';

/** Tiles per second at speed 1.0 (guess; tune with the carrier model). It
 * was 1.5, which looked hurried: people are drawn their true size, and a
 * tile is 4 m. */
export const WALK_SPEED = 1.35;

/** A person's pace with a load on their back or a yoke on their shoulders,
 * against their pace empty (guess). Full pace is a run, and a run with a
 * bale on the back looks wrong. */
export const LOADED_SPEED = 0.8;

export interface UnitDef {
  id: UnitTypeId;
  key: string;
  name: string;
  speed: number;
  hp: number;
  /** Fog sight radius in tiles (guess). */
  sight: number;
  /** Goods carried per trip. */
  carry: number;
  soldier: boolean;
  mounted: boolean;
  /** Melee damage and the time between blows; 0 = cannot fight. */
  damage: number;
  attackTicks: number;
  /** How near it goes to a man on foot to strike him, in tiles. */
  reach: number;
  /** How near, in tiles, an enemy must be for a soldier under no order, or
   * on an attack-move, to go for it (guess). */
  acquireRadius: number;
  /** Battle order in a squad's move: lower stands nearer the front. */
  formationRank: number;
  /** Highest veterancy rank. */
  maxRank: number;
  ability?: AbilityId;
  /** What the HQ or a castle turns a settler into this with. */
  equipment?: GoodAmounts;
  /** Rice stipend: one rice per this many ticks (0 = none), and whether it
   * is only paid under the warrior-class policy. */
  stipendTicks: number;
  stipendOnlyWarriorClass: boolean;
}

function unit(
  spec: Pick<UnitDef, 'id' | 'key' | 'name'> & Partial<UnitDef>,
): UnitDef {
  return {
    speed: 1,
    hp: 40, // guess: civilians are not meant to fight
    sight: 5,
    carry: 0,
    soldier: false,
    mounted: false,
    damage: 0,
    attackTicks: 0,
    reach: MELEE_REACH,
    acquireRadius: 0,
    formationRank: 3, // civilians file in behind every soldier
    maxRank: 0,
    stipendTicks: 0,
    stipendOnlyWarriorClass: false,
    ...spec,
  };
}

/** In id order. */
export const UNIT_DEFS: readonly UnitDef[] = [
  // Two when two are ready for the same door, one on each end of the pole
  // or one on the other on the frame (Erik, 2026-12-09); else one.
  unit({id: U.settler, key: 'settler', name: 'Settler', carry: 2}),
  unit({id: U.worker, key: 'worker', name: 'Worker', carry: 1}),
  unit({
    id: U.packHorse,
    key: 'packHorse',
    name: 'Pack horse',
    // Three carriers' worth, of any goods together. It walks at its leader's
    // pace (LED_SPEED, defs/logistics.ts), slopes and all.
    carry: 6,
  }),
  unit({
    id: U.boat,
    key: 'boat',
    name: 'Boat',
    speed: 2, // guess: "faster than carriers"
    carry: 10,
  }),
  unit({
    id: U.ashigaru,
    key: 'ashigaru',
    name: 'Ashigaru',
    speed: 1,
    hp: 120,
    sight: 7,
    soldier: true,
    damage: 10,
    attackTicks: seconds(1.2),
    acquireRadius: 6,
    formationRank: 0,
    maxRank: 3,
    ability: Ability.spearWall,
    equipment: {[Good.spear]: 1},
    stipendTicks: minutes(2),
    stipendOnlyWarriorClass: true,
  }),
  unit({
    id: U.musketeer,
    key: 'musketeer',
    name: 'Musketeer',
    speed: 0.9,
    hp: 80,
    sight: 8,
    soldier: true,
    damage: 6,
    attackTicks: seconds(1.5),
    // Shorter than the rest: its blows are weak and its strength is the
    // volley, so it should not run off to brawl.
    acquireRadius: 4,
    formationRank: 2,
    maxRank: 3,
    ability: Ability.volley,
    equipment: {[Good.matchlock]: 1},
    stipendTicks: minutes(2),
    stipendOnlyWarriorClass: true,
  }),
  unit({
    id: U.samurai,
    key: 'samurai',
    name: 'Samurai',
    speed: 1.6,
    // Not the hand-off's 300 and 25: with those, 3 ashigaru beat a samurai
    // without loss. Erik, 2026-11-30. At these, 3 trade about evenly.
    hp: 450,
    sight: 8,
    soldier: true,
    mounted: true,
    damage: 32,
    attackTicks: seconds(1.3),
    reach: SWORD_REACH,
    acquireRadius: 6,
    formationRank: 1,
    maxRank: 4,
    ability: Ability.charge,
    equipment: {[Good.sword]: 1, [Good.armour]: 1, [Good.horse]: 1},
    stipendTicks: minutes(1),
  }),
];

export const UNIT_TYPE_IDS: readonly UnitTypeId[] = UNIT_DEFS.map(d => d.id);

export function unitDef(id: UnitTypeId): UnitDef {
  return UNIT_DEFS[id - 1]!;
}
