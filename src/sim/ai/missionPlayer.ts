/**
 * A stand-in for a person playing a campaign mission, so that every mission
 * can be shown winnable with nobody watching. It is the computer player
 * (brain.ts) in the player's seat, with a build order for the mission and the
 * few orders the computer never gives: policies, market sales, a tea garden.
 * It sees and orders only what a player could. Nothing in the game uses it.
 */
import {AiSeats} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {createWorldAsync} from '../create.ts';
import {aiProfile, type AiPlanStep, type AiProfile} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {MISSION_DEFS, MISSION_SEAT} from '../defs/missions.ts';
import {minutes} from '../defs/time.ts';
import {placementProblem} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Match from '../ids/matchStateEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, TierId} from '../ids/types.ts';
import {tickWorld, type PlayerCommand} from '../tick.ts';
import type {Building, World} from '../world.ts';
import {computerBrain} from './brain.ts';

interface Player {
  profile: AiProfile;
  /** What it orders beside the computer player's own orders. */
  also?: (world: World) => SimCommand[];
}

/** How often the extra orders are thought about, in ticks. */
const EXTRA_BEAT = 100;

const step = (
  building: BuildingTypeId,
  count: number,
  from: TierId = Tier.village,
): AiPlanStep => ({building, count, from});

/** A town that stays at home: the lessons without a rival. */
function homebody(
  buildOrder: readonly AiPlanStep[],
  more: Partial<AiProfile> = {},
): AiProfile {
  return {
    ...aiProfile(0),
    buildOrder,
    earliestAttackTick: Number.MAX_SAFE_INTEGER,
    weirs: false,
    ...more,
  };
}

function mine(world: World, type: BuildingTypeId): Building[] {
  return [...world.buildings.values()].filter(
    b => b.owner === MISSION_SEAT && !b.dead && b.type === type,
  );
}

/** The spot nearest the headquarters where the sim's rules take this. */
function nearestSpot(
  world: World,
  type: BuildingTypeId,
): {x: number; y: number} | undefined {
  const home = world.starts[MISSION_SEAT]!;
  const side = buildingDef(type).size;
  const view = {map: world.map, buildings: [...world.buildings.values()]};
  const {size} = world.map;
  for (let ring = 4; ring <= 40; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = home.x + dx;
        const y = home.y + dy;
        if (x < 1 || y < 1 || x + side >= size || y + side >= size) continue;
        if (!placementProblem(view, MISSION_SEAT, type, x, y)) return {x, y};
      }
    }
  }
  return undefined;
}

/** The road to Kyoto's own work: policies at once, then a market, and from
 * tier III a tea garden and a tea house. */
function courtly(world: World): SimCommand[] {
  const seat = world.players[MISSION_SEAT]!;
  if (seat.tier < Tier.domain) return [];
  const out: SimCommand[] = [];
  if (!seat.economyPolicy) {
    out.push({kind: K.choosePolicy, policy: Policy.guilds});
  }
  if (!seat.warriorPolicy) {
    out.push({kind: K.choosePolicy, policy: Policy.warriorFarmers});
  }
  const wanted: BuildingTypeId[] = [B.market];
  if (seat.tier >= Tier.province) {
    wanted.push(B.teaPlantation, B.teaHouse);
  }
  // One new site at a time.
  const next = wanted.find(type => mine(world, type).length === 0);
  if (next !== undefined) {
    const spot = nearestSpot(world, next);
    if (spot) {
      out.push({kind: K.build, building: next, ...spot, facing: 0});
    }
  }
  for (const market of mine(world, B.market)) {
    if (market.state === State.built && market.sales.length === 0) {
      out.push({
        kind: K.setMarketSales,
        buildingId: market.id,
        // What a domain has more of than it uses.
        goods: [Good.straw, Good.charcoal],
      });
    }
  }
  return out;
}

/** By mission key. */
const PLAYERS: Readonly<Record<string, () => Player>> = {
  valley: () => ({
    profile: homebody(
      [
        step(B.woodcutter, 2),
        step(B.quarry, 1),
        step(B.charcoalKiln, 1),
        step(B.charcoalKiln, 2),
      ],
      {armyMax: 0, fortFromTick: Number.MAX_SAFE_INTEGER, maxForts: 0},
    ),
  }),
  lean: () => ({
    profile: homebody(
      [
        step(B.ricePaddy, 3),
        step(B.woodcutter, 2),
        step(B.fishery, 1),
        step(B.quarry, 1),
        step(B.watchtower, 1),
        step(B.fort, 1),
      ],
      {armyMax: 0, fortFromTick: 0, maxForts: 1},
    ),
  }),
  iron: () => ({
    profile: homebody(
      [
        step(B.forester, 1, Tier.domain),
        step(B.charcoalKiln, 1, Tier.domain),
        step(B.ironSandPit, 1, Tier.domain),
        step(B.charcoalKiln, 2, Tier.domain),
        step(B.tatara, 1, Tier.domain),
        step(B.smithy, 1, Tier.domain),
        step(B.forester, 2, Tier.domain),
        step(B.woodcutter, 4, Tier.domain),
        step(B.ricePaddy, 4, Tier.domain),
        step(B.fishery, 2, Tier.domain),
      ],
      {armyMax: 14, maxForts: 1, castleFromTick: Number.MAX_SAFE_INTEGER},
    ),
  }),
  // The computer player as it comes, against a rival set to Easy.
  harvest: () => ({
    profile: {...aiProfile(0), earliestAttackTick: minutes(20)},
  }),
  road: () => ({
    profile: {...aiProfile(0), castleFromTick: minutes(8)},
    also: courtly,
  }),
};

export interface MissionRun {
  world: World;
  /** When each objective was met, in ticks; undefined if never. */
  metAt: (number | undefined)[];
  /** One tick of everybody's orders and the sim. */
  step(): void;
}

export async function playMission(id: number): Promise<MissionRun> {
  const def = MISSION_DEFS[id]!;
  const world = await createWorldAsync({
    seed: def.seed,
    players: def.players.map(p => ({...p})),
    mission: id,
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
    adminEnabled: false,
  });
  const player = PLAYERS[def.key]!();
  const brain = computerBrain(world.players[MISSION_SEAT]!, {
    profile: player.profile,
  });
  const rivals = new AiSeats(world);
  const metAt: (number | undefined)[] = def.objectives.map(() => undefined);
  return {
    world,
    metAt,
    step() {
      if (world.outcome.state === Match.over) return;
      const commands: PlayerCommand[] = rivals.decide(world);
      const own = brain.decide(world);
      if (player.also && world.tick % EXTRA_BEAT === 0) {
        own.push(...player.also(world));
      }
      for (const cmd of own) commands.push({playerId: MISSION_SEAT, cmd});
      tickWorld(world, commands);
      world.objectivesDone.forEach((done, i) => {
        if (done) metAt[i] ??= world.tick;
      });
      // Nobody reads the outboxes here.
      world.pendingEvents.length = 0;
      world.pendingDeltas.length = 0;
    },
  };
}
