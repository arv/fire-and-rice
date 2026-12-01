/**
 * Who may harm whom. A vassal has stopped fighting, so it harms nobody, and
 * its lord does not harm it. Everybody else may harm anybody else, a third
 * seat's vassal included.
 *
 * Every way of doing harm asks mayHarm(): choosing a target and striking it,
 * a volley, fire from the walls, a siege and an order that names an enemy.
 * That is what holds a vassal to its word whatever its seat is told to do.
 */
import type {Owner} from '../ids/types.ts';
import {NO_ID} from '../ids/types.ts';
import type {World} from '../world.ts';

export function mayHarm(world: World, attacker: Owner, victim: Owner): boolean {
  if (attacker === victim) return false;
  const lord = world.players[attacker]?.lord ?? NO_ID;
  return lord === NO_ID && world.players[victim]?.lord !== attacker;
}

/** Two seats of which neither may harm the other: their soldiers make way
 * for each other as one side's do. */
export function atPeace(world: World, a: Owner, b: Owner): boolean {
  return !mayHarm(world, a, b) && !mayHarm(world, b, a);
}
