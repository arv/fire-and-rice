/** Combat (hand-off sections 4 and 10). */
import {seconds} from './time.ts';

/** Each rank adds this share of base HP and damage. */
export const RANK_BONUS = 0.15;
/** Ashigaru deal this multiple against mounted units. */
export const SPEAR_VS_MOUNTED = 2;

/** How near two units must be to trade blows, in tiles (guess): a spear's
 * length. It is the longest reach there is, and everyone's under a hold order,
 * where nobody may step up to the enemy that strikes it. */
export const MELEE_REACH = 1.3;
/** A sword's, from the saddle: the rider goes right up to a man on foot. No
 * less than the way from a tile's corner to its middle (0.71), as a chase
 * ends in the middle of the target's tile. */
export const SWORD_REACH = 0.75;
/** Between two riders, whose horses stand nose to nose. */
export const RIDERS_REACH = 1.1;
/** A fight under way goes on though the enemy is pushed this much further
 * off, so that nobody steps after him between blows. */
export const REACH_SLACK = 0.2;
/** How near a soldier must stand to a building's walls to hit it. */
export const WALL_REACH = 1.4;
/** A target further off than this many acquire radii has got away. */
export const CHASE_LEASH = 1.6;
/** How far along its path a half attack-move starts to fight. */
export const HALF_ENGAGE_FRACTION = 0.5;
/** After a search for a way to a walled-off target, none for this long. */
export const REPATH_BACKOFF_TICKS = seconds(2.25);
/** One "under attack" alert to a seat per this long (guess). */
export const ALERT_GAP_TICKS = seconds(10);

export const SPEAR_WALL_ARMOUR = 0.5;
/** First hit of a spear wall on a charging enemy. */
export const SPEAR_WALL_COUNTER = 3;

export const VOLLEY_RANGE = 6;
export const VOLLEY_DAMAGE = 80;
export const VOLLEY_RELOAD_TICKS = seconds(8);
export const VOLLEY_RELOAD_DRILLED_TICKS = seconds(5);
export const VOLLEY_HIT_CHANCE = 0.7;
export const VOLLEY_HIT_CHANCE_RAIN = 0.3;
/** Gunpowder a musketeer carries; one shot uses one. */
export const MUSKET_AMMO = 3;
/** How long a musketeer stands to its shot before it goes on (guess). */
export const VOLLEY_STAND_TICKS = seconds(1);

export const CHARGE_SPEED = 2;
export const CHARGE_TICKS = seconds(3);
export const CHARGE_DAMAGE_BONUS = 1;
export const CHARGE_COOLDOWN_TICKS = seconds(20);

/** A watchtower's bows (Erik, 2026-12-10). An enemy soldier this near a
 * watchtower's middle, a true circle, sends the nearest workers inside that
 * circle running to it, while it has room. */
export const TOWER_ALARM_RADIUS = 12;
/** Everybody inside a watchtower but a musketeer, who has his own gun, takes
 * up one of the bows kept there and shoots the nearest enemy soldier within
 * this of its middle, a true circle. Rain does not wet a bow. */
export const TOWER_BOW_RANGE = 8;
export const TOWER_ARROW_DAMAGE = 12;
export const TOWER_ARROW_TICKS = seconds(2);

export const MUSKET_VS_BUILDING = 0.5;
export const GARRISON_MUSKET_RANGE_BONUS = 2;
export const GARRISON_HEAL_PER_SECOND = 2;

/** Promotion (section 4). A military building given one sake raises a
 * soldier from rank 0 to 1, or from 1 to 2. */
export const SAKE_MAX_RANK = 2;
/** With a castle held, a second sake takes ashigaru and musketeers to 3. */
export const SAKE_MAX_RANK_WITH_CASTLE = 3;
/** A tea ceremony raises a samurai in the nearest military building from 2
 * to 3, or from 3 to 4. */
export const CEREMONY_MIN_RANK = 2;
export const CEREMONY_MAX_RANK = 4;
/** New samurai start at this rank while their seat has a swordsmith with
 * folded steel (soldiers.ts). */
export const FOLDED_STEEL_START_RANK = 1;

/** A volley lands among the enemies this near the spot aimed at (guess). */
export const VOLLEY_SCATTER = 1.5;
/** A musketeer this near the walls of a military building that holds
 * gunpowder fills up (guess). */
export const AMMO_REFILL_REACH = 2;
/** Gunpowder a building with a garrison asks carriers to keep it: one full
 * pouch. Low, so that the store gathers the powder that arms new musketeers
 * (Erik, 2026-12-09; it was 6). */
export const GARRISON_POWDER_STOCK = MUSKET_AMMO;

/** Siege (section 10): a castle heals its garrison and repairs itself only
 * while it has rice, and one that is besieged without wears down. The rates
 * and what it eats are not given: guesses. */
export const SIEGE_WEAR_PER_SECOND = 2;
export const SIEGE_REPAIR_PER_SECOND = 2;
/** One rice feeds a castle this long. It eats only while it has a use for
 * it: besieged, damaged or with a wounded garrison. */
export const CASTLE_RICE_TICKS = seconds(60);
/** An enemy soldier this near its walls besieges a castle (guess). */
export const SIEGE_RADIUS = 10;

/** Raids for rice (systems/plunder.ts): bags of rice a soldier takes up at a
 * rival's door, a person's load (a settler carries two; guess). */
export const RAID_CARRY = 2;
