/**
 * What the computer seat knows of its rivals: the only way its brain learns
 * anything about them, and so the place that keeps it honest. The rules are
 * the ones the server holds a human seat to (server/src/sync.ts):
 *
 * - the land and what lies on it are known from the start;
 * - a rival's people are seen while they stand in the seat's sight, and not
 *   at all inside a building;
 * - a rival's buildings are remembered as last seen, with the rice stacked
 *   outside and without what is behind their walls (who is inside, what is
 *   in store);
 * - a rival's policy is public, and so is the weather;
 * - a rival soldier seen to fall is known to be gone: it was watched, and
 *   its body lies in sight.
 *
 * It is the brain's memory and no part of the world. A brain that starts in
 * the middle of a match, after a server restart, begins with what its people
 * see right then and learns the rest again.
 */
import {AI_LOSS_MEMORY_TICKS} from '../defs/ai.ts';
import {goodCount} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import {footprintOf, forEachFootprintTile, type Facing} from '../footprint.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {
  BuildingState,
  BuildingTypeId,
  EntityId,
  Owner,
  UnitTypeId,
} from '../ids/types.ts';
import {strengthOf} from '../strength.ts';
import {atPeace} from '../systems/peace.ts';
import {SeatVision} from '../visibility.ts';
import {isDead, isLaden, type World} from '../world.ts';

export interface RivalBuilding {
  id: EntityId;
  type: BuildingTypeId;
  owner: Owner;
  x: number;
  y: number;
  facing: Facing;
  angle: number;
  state: BuildingState;
  hp: number;
  maxHp: number;
  /** Rice stacked outside its door, which is in the open. */
  rice: number;
}

export interface RivalSoldier {
  id: EntityId;
  kind: UnitTypeId;
  owner: Owner;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  rank: number;
  /** It has goods on its back, which is in plain view: rice taken in a
   * raid. */
  laden: boolean;
}

/** A rival soldier it has watched: whose, and what it was worth whole. */
interface Watched {
  owner: Owner;
  strength: number;
}

/** One it saw fall, and when. */
interface Fallen {
  owner: Owner;
  strength: number;
  tick: number;
}

export class AiSight {
  readonly #owner: Owner;
  readonly #vision: SeatVision;
  readonly #seen = new Map<EntityId, RivalBuilding>();
  readonly #watched = new Map<EntityId, Watched>();
  #fallen: Fallen[] = [];

  constructor(world: World, owner: Owner) {
    this.#owner = owner;
    this.#vision = new SeatVision(world.map.size);
  }

  /** Look around from where the seat's people and buildings stand now. */
  look(world: World): void {
    this.#vision.recompute(world, this.#owner);
    for (const b of world.buildings.values()) {
      if (b.dead || b.owner === this.#owner || !this.#inSight(b)) continue;
      const {id, type, owner, x, y, facing, angle, state, hp, maxHp} = b;
      this.#seen.set(id, {
        id,
        type,
        owner,
        x,
        y,
        facing,
        angle,
        state,
        hp,
        maxHp,
        rice: goodCount(b.outputs, Good.rice),
      });
    }
    // Looking right at the spot, and it is gone. Destroyed out of sight,
    // it is remembered until somebody looks.
    for (const [id, b] of this.#seen) {
      const live = world.buildings.get(id);
      if ((!live || live.dead) && this.#inSight(b)) this.#seen.delete(id);
    }
    this.#watch(world);
  }

  /** Soldiers it watched that now lie dead out in the open and in sight are
   * counted as fallen. Those that died out of sight or inside a building
   * are only forgotten, so a body come upon later is not taken for a death
   * it saw. */
  #watch(world: World): void {
    const horizon = world.tick - AI_LOSS_MEMORY_TICKS;
    this.#fallen = this.#fallen.filter(f => f.tick >= horizon);
    for (const [id, w] of this.#watched) {
      const u = world.units.get(id);
      if (u && !isDead(u)) continue;
      this.#watched.delete(id);
      if (u && !u.inside && this.#vision.canSee(u.x, u.y)) {
        this.#fallen.push({...w, tick: world.tick});
      }
    }
    for (const r of this.rivalSoldiers(world)) {
      this.#watched.set(r.id, {
        owner: r.owner,
        strength: strengthOf({kind: r.kind, hp: r.maxHp, rank: r.rank}),
      });
    }
  }

  /** The strength of a rival's soldiers it has seen fall since a tick (no
   * further back than AI_LOSS_MEMORY_TICKS). */
  losses(owner: Owner, since: number): number {
    let sum = 0;
    for (const f of this.#fallen) {
      if (f.owner === owner && f.tick >= since) sum += f.strength;
    }
    return sum;
  }

  #inSight(b: {type: BuildingTypeId; x: number; y: number}): boolean {
    let seen = false;
    forEachFootprintTile(footprintOf(b), (x, y) => {
      seen ||= this.#vision.canSee(x, y);
    });
    return seen;
  }

  /** Rival buildings it knows of, of seats still in the match. Seats at
   * peace with this one (a lord and its vassal) are no rivals. */
  rivalBuildings(world: World): RivalBuilding[] {
    return [...this.#seen.values()].filter(
      b =>
        world.players[b.owner]?.alive === true &&
        !atPeace(world, this.#owner, b.owner),
    );
  }

  /** Whether the building is in sight as of the last look: an order may only
   * name what the seat sees. */
  seesNow(b: RivalBuilding): boolean {
    return this.#inSight(b);
  }

  /** The rival soldiers in sight and out in the open. */
  rivalSoldiers(world: World): RivalSoldier[] {
    const out: RivalSoldier[] = [];
    for (const u of world.units.values()) {
      if (atPeace(world, this.#owner, u.owner) || isDead(u) || u.inside) {
        continue;
      }
      if (!unitDef(u.kind).soldier || !this.#vision.canSee(u.x, u.y)) continue;
      const {id, kind, owner, x, y, hp, maxHp, rank} = u;
      out.push({id, kind, owner, x, y, hp, maxHp, rank, laden: isLaden(u)});
    }
    return out;
  }

  /** Whether a rival is under the warrior-farmers' policy. Policies are
   * public (server/src/sync.ts), as is the season. */
  isWarriorFarmer(world: World, owner: Owner): boolean {
    return world.players[owner]?.warriorPolicy === PolicyId.warriorFarmers;
  }

  /** Whether the seat has ever had this tile in sight (since this brain
   * began). */
  explored(x: number, y: number): boolean {
    return this.#vision.hasExplored(x, y);
  }
}
