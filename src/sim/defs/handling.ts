/**
 * How long a load takes to change hands. A carrier stands at the pile for
 * these ticks: it bends and takes hold, and the good leaves the pile; it
 * lifts the load on, and walks. At the other end it lowers the load, and the
 * good joins the pile as its hands leave it. (Guesses, kept short: each tick
 * here is one a town's carriers do not walk. A carrier's `lower` is the
 * least: it goes on until its seat's carriers are next handed work,
 * systems/logistics.ts.)
 */
import * as Good from '../ids/goodIdEnum.ts';
import type {GoodId} from '../ids/types.ts';
import {MATCH_INTERVAL} from './logistics.ts';

export interface Handling {
  /** From stopping at the pile to having hold of the load. */
  reach: number;
  /** From there to walking off with it. */
  lift: number;
  /** From stopping at the pile to the load lying on it. */
  lower: number;
}

/** The reach is the shorter: whoever comes to a pile is seen to bend to it
 * over its last steps, and the lift is seen whole. */
const LIGHT: Handling = {reach: 2, lift: 4, lower: 2};
/** What is heavy comes up slower. */
const HEAVY: Handling = {reach: 2, lift: 6, lower: 3};
/** A gatherer's own load: the time is taken out of its work at the tree or
 * the rock, so its cycle is no longer and it need not hurry. */
const OWN_LIGHT: Handling = {reach: 6, lift: 5, lower: 6};
const OWN_HEAVY: Handling = {reach: 8, lift: 7, lower: 7};
/** One who works under its own walls (the iron-sand pit) has no walk home in
 * the sim, but is drawn at its work some way from the stack at the door:
 * the ticks it has to be seen carrying its load there. */
export const HOME_CARRY_TICKS = 30;

/** Ticks somebody handed a load at the very door it stands at has to step
 * round to the pile before it bends to it: whoever walks to the door is
 * drawn coming to the pile over its last steps, and this one has none. */
export const STEP_TO_PILE = 20;

/** What takes a heave: timber, stone, metal, full bales, casks and kegs. */
const HEAVY_GOODS: ReadonlySet<number> = new Set([
  Good.log,
  Good.stone,
  Good.rice,
  Good.ironSand,
  Good.pigIron,
  Good.steel,
  Good.sake,
  Good.armour,
  Good.gunpowder,
]);

export function isHeavy(good: GoodId): boolean {
  return HEAVY_GOODS.has(good);
}

/** `own` for a gatherer with what it won itself; else a carrier's haul. */
export function handlingOf(good: GoodId, own = false): Handling {
  if (own) return isHeavy(good) ? OWN_HEAVY : OWN_LIGHT;
  return isHeavy(good) ? HEAVY : LIGHT;
}

/**
 * The tick a carrier's load is on the pile, having stopped there at `tick`:
 * the first on which its seat's free carriers are handed work
 * (systems/logistics.ts) once it has had time to lower it. Its hands would
 * only wait for that tick empty, so the time is the setting down's.
 */
export function setDownTick(owner: number, tick: number, good: GoodId): number {
  const from = tick + handlingOf(good).lower;
  const wait = (owner - from) % MATCH_INTERVAL;
  return from + (wait < 0 ? wait + MATCH_INTERVAL : wait);
}
