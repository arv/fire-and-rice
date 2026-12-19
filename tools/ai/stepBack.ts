/**
 * Musketeers that keep their distance: between two shots they walk away from
 * the enemy soldiers near them, and turn to fire when they have loaded. The
 * computer player does not do this: here it is tried on top of its orders.
 */
import type {SimCommand} from '../../src/sim/commands.ts';
import {VOLLEY_RANGE, VOLLEY_STAND_TICKS} from '../../src/sim/defs/combat.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as K from '../../src/sim/ids/commandKindEnum.ts';
import * as U from '../../src/sim/ids/unitTypeIdEnum.ts';
import {inPlayArea} from '../../src/sim/map.ts';
import {volleyReload} from '../../src/sim/systems/abilities.ts';
import {isDead, type Unit, type World} from '../../src/sim/world.ts';

/** How often they think of it. */
const BEAT_TICKS = 10;
/** How far they go at a time, in tiles. */
const STEP = 4;
/** Musketeers this near one another go the same way. Scattered, they are
 * caught one by one. */
const SQUAD = 6;
/** Straight back, or failing that to one side. */
const TURNS = [0, 0.6, -0.6, 1.2, -1.2];

const within = (a: Unit, b: Unit, far: number): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y) <= far;
const mean = (units: readonly Unit[], of: 'x' | 'y'): number =>
  units.reduce((sum, u) => sum + u[of], 0) / units.length;

/** The orders for a seat's musketeers in the open who are loading with an
 * enemy soldier in range. One with an empty pouch is left to its orders: it
 * has nothing to wait for. No enemy is looked at but those in range of one
 * of the squad, and a musketeer sees further than it shoots. */
export function stepBack(world: World, owner: number): SimCommand[] {
  if (world.tick % BEAT_TICKS !== 0) return [];
  const squad = [...world.units.values()].filter(
    u => u.owner === owner && u.kind === U.musketeer && !isDead(u) && !u.inside,
  );
  if (squad.length === 0) return [];
  const foes = [...world.units.values()].filter(
    f =>
      f.owner !== owner && !isDead(f) && !f.inside && unitDef(f.kind).soldier,
  );
  const out: SimCommand[] = [];
  const {map} = world;
  // It stands to its shot for a moment first.
  const shot = volleyReload(world, owner) - VOLLEY_STAND_TICKS;
  for (const u of squad) {
    if (u.ammo <= 0 || u.abilityCooldown <= 0 || u.abilityCooldown > shot) {
      continue;
    }
    if (!foes.some(f => within(f, u, VOLLEY_RANGE))) continue;
    const mates = squad.filter(m => within(m, u, SQUAD));
    const near = foes.filter(f => mates.some(m => within(f, m, VOLLEY_RANGE)));
    const back = Math.atan2(
      mean(mates, 'y') - mean(near, 'y'),
      mean(mates, 'x') - mean(near, 'x'),
    );
    for (const turn of TURNS) {
      const x = Math.floor(u.x + Math.cos(back + turn) * STEP);
      const y = Math.floor(u.y + Math.sin(back + turn) * STEP);
      if (!inPlayArea(map, x, y) || map.blocked[y * map.size + x]) continue;
      out.push({kind: K.moveUnits, unitIds: [u.id], x, y, queue: false});
      break;
    }
  }
  return out;
}
