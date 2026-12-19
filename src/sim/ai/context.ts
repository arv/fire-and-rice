/**
 * What one think reads, and what the brain remembers between thinks. The
 * memory only saves it from repeating itself: a brain that starts without it
 * works everything out again from the world.
 */
import {AI_FIRST_GUARD_TICKS, type AiProfile} from '../defs/ai.ts';
import type {Tile} from '../footprint.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {BuildingTypeId, EntityId, Owner} from '../ids/types.ts';
import type {World} from '../world.ts';
import {centreOf, type Census} from './census.ts';
import type {AiSight} from './sight.ts';

export interface AiMemory {
  /** The build asked for last, to see whether the sim took it. */
  asked: {type: BuildingTypeId; x: number; y: number} | null;
  /** Spots (tile indices) the sim turned down, and until when to leave them. */
  badSpots: Map<number, number>;
  /** Types it found no ground for, and when to look again. */
  noGround: Map<BuildingTypeId, number>;
  /** Ground the town wants looked at, to build on. */
  explore: Tile | null;
  /** Rival seat: when a scout was last sent to look at it. */
  looked: Map<Owner, number>;
  /** The tick the last raid set out, or -1. */
  raided: number;
  /** By building: until when enemy soldiers seen there keep new workers
   * away. */
  danger: Map<EntityId, number>;
  /** The tick a worker was last given up for hands to haul with. */
  released: number;
  /** By the tile of a building it had to turn away from: the strength it
   * met there, and until when it remembers. */
  repulsed: Map<number, {strength: number; until: number}>;
  /** The strongest band of rival soldiers lately seen together at its town,
   * and when: they come in a file, the first of them alone. */
  band: {owner: Owner; strength: number; tick: number} | null;
  /** When several of them were last seen together there: one alone may only
   * have come to look. */
  beset: number;
  /** The raid for rice of this year's autumn: the year, the soldiers still
   * on it, and the building they were sent to take from once it was in
   * sight (-1 before). */
  riceRaid: {year: number; party: EntityId[]; target: EntityId} | null;
  /** Rival soldiers last seen with rice on their backs, that one of its own
   * is after: it keeps after them when they draw out of sight. */
  laden: Set<EntityId>;
  /** The castle it has camped before, and where, since when, and whether
   * it has turned to storming it. */
  siege: {
    target: EntityId;
    camp: Tile;
    since: number;
    storm: boolean;
  } | null;
}

export function newMemory(): AiMemory {
  return {
    asked: null,
    badSpots: new Map(),
    noGround: new Map(),
    explore: null,
    looked: new Map(),
    raided: -1,
    danger: new Map(),
    released: -Infinity,
    repulsed: new Map(),
    band: null,
    beset: -Infinity,
    riceRaid: null,
    laden: new Set(),
    siege: null,
  };
}

export interface AiContext {
  world: World;
  owner: Owner;
  profile: AiProfile;
  sight: AiSight;
  census: Census;
  memory: AiMemory;
  /** Where a brain says what holds it up, for whoever is measuring it. */
  note: (text: string) => void;
}

/** Whether the seat has submitted to another: it defends its town and goes
 * on with everything else, but sends nobody out to fight. The sim would let
 * its soldiers march, and then not let them strike. */
export function isVassal(ctx: AiContext): boolean {
  return ctx.world.players[ctx.owner]!.lord !== NO_ID;
}

/** The middle of the seat's own start of things. */
export function homeOf(ctx: AiContext): {x: number; y: number} {
  const {home} = ctx.census;
  if (home) return centreOf(home);
  const start = ctx.world.starts[ctx.owner]!;
  return {x: start.x + 1.5, y: start.y + 1.5};
}

/**
 * The way from home towards the nearest rival still in the match, as a unit
 * vector. Where the seats start is no secret.
 */
export function frontOf(ctx: AiContext): {x: number; y: number} {
  const home = homeOf(ctx);
  let best = {x: 0, y: 0};
  let nearest = Infinity;
  for (const player of ctx.world.players) {
    const start = ctx.world.starts[player.id];
    if (player.id === ctx.owner || !player.alive || !start) continue;
    const dx = start.x + 1.5 - home.x;
    const dy = start.y + 1.5 - home.y;
    const far = Math.sqrt(dx * dx + dy * dy);
    if (far < nearest && far > 0) {
      nearest = far;
      best = {x: dx / far, y: dy / far};
    }
  }
  return best;
}

/** The point `distance` tiles from home towards the rivals. */
export function frontPoint(ctx: AiContext, distance: number): Tile {
  const home = homeOf(ctx);
  const front = frontOf(ctx);
  return {
    x: Math.floor(home.x + front.x * distance),
    y: Math.floor(home.y + front.y * distance),
  };
}

/** Whether the match is young enough for a first guard to come before the
 * town. A town short of soldiers later must still be able to rebuild. */
export function isEarly(ctx: AiContext): boolean {
  return ctx.world.tick < AI_FIRST_GUARD_TICKS;
}

/** Whether it has yet to arm its first guard (AiProfile.firstGuard). A warrior
 * class arms none: the rice kept back for so many stipends so early would
 * stop its town from growing, and it would lose to warrior-farmers. */
export function wantsGuard(ctx: AiContext): boolean {
  const {census, profile, world} = ctx;
  if (world.players[ctx.owner]!.warriorPolicy === Policy.warriorClass) {
    return false;
  }
  const guard = Math.min(profile.firstGuard, profile.armyMax);
  return isEarly(ctx) && census.soldiers.length + census.training < guard;
}

/** Whether rival soldiers were at its town within so many ticks: the first of
 * a file is enough. */
export function sawBand(ctx: AiContext, ticks: number): boolean {
  const {band} = ctx.memory;
  return band !== null && ctx.world.tick - band.tick < ticks;
}
