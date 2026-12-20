import {exactDist} from '../../shared/math.ts';
import type {SimCommand} from '../commands.ts';
import {aiProfile, type AiPlanStep, type AiProfile} from '../defs/ai.ts';
import {goodCount} from '../defs/goods.ts';
import {MISSION_SEAT} from '../defs/missions.ts';
import {SEASON_TICKS} from '../defs/seasons.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, TierId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {seesBuilding} from '../systems/sight.ts';
import {
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
/**
 * Stand-ins for a person playing the story's chapters (defs/crow.ts), as
 * missionPlayer.ts is for the lessons: the computer player in the player's
 * seat with a plan for the chapter, and the few orders the computer never
 * gives. They show a chapter can be won; how it feels is for a person to
 * say. They give only orders a player could. Nothing in the game uses them.
 */
import {computerBrain} from './brain.ts';

export type StandIn = (world: World) => SimCommand[];

const NEVER = Number.MAX_SAFE_INTEGER;
const BEAT = 40;

const step = (
  building: BuildingTypeId,
  count: number,
  from: TierId = Tier.village,
): AiPlanStep => ({building, count, from});

function town(more: Partial<AiProfile>): AiProfile {
  return {
    ...aiProfile(0),
    earliestAttackTick: NEVER,
    // Nobody is sent for a neighbour's rice: no chapter's town is won that
    // way, and one is lost by it.
    riceRaiders: 0,
    weirs: 'never',
    policyOdds: {warriorClass: 0, freeMarkets: 0},
    stipendShare: Infinity,
    ...more,
  };
}

function band(world: World): Unit[] {
  const out: Unit[] = [];
  for (const u of world.units.values()) {
    if (u.owner !== MISSION_SEAT || isDead(u) || u.inside) continue;
    if (unitDef(u.kind).soldier) out.push(u);
  }
  return out;
}

const idle = (u: Unit): boolean =>
  u.order === Order.none && u.action !== Action.fight;

/** Chapter 1: every man with empty hands raids the nearer granary that has
 * rice, and the game walks him home with it. Nobody is kept back to guard
 * the road, no spear wall is set and no volley fired: whoever does will lose
 * fewer. */
function raider(world: World): SimCommand[] {
  if (world.tick % BEAT !== 0) return [];
  const men = band(world).filter(u => idle(u) && !isLaden(u));
  if (men.length === 0) return [];
  const at = men[0]!;
  const far = (b: Building): number => {
    const c = footprintCentre(footprintOf(b));
    return exactDist(c.x - at.x, c.y - at.y);
  };
  let target: Building | undefined;
  for (const b of world.buildings.values()) {
    if (b.owner !== 1 || b.dead || b.type !== B.granary) continue;
    if (goodCount(b.stock, Good.rice) === 0) continue;
    if (!target || far(b) < far(target)) target = b;
  }
  if (!target) return [];
  const unitIds = men.map(u => u.id);
  if (seesBuilding(world, MISSION_SEAT, target)) {
    return [{kind: K.plunder, unitIds, buildingId: target.id}];
  }
  const c = footprintCentre(footprintOf(target));
  return [
    {
      kind: K.attackMove,
      unitIds,
      x: Math.floor(c.x),
      y: Math.floor(c.y),
      queue: false,
      half: false,
    },
  ];
}

/** The computer player in the player's seat, and what else is ordered. */
function governor(
  world: World,
  profile: AiProfile,
  also?: (world: World) => SimCommand[],
): StandIn {
  const brain = computerBrain(world.players[MISSION_SEAT]!, {profile});
  return w => {
    const out = brain.decide(w);
    if (also && w.tick % BEAT === 0) out.push(...also(w));
    return out;
  };
}

/** Chapter 4: six men stand at Hinoki from the start, the rest stay home,
 * and the oath is taken when it is offered. */
function warden(world: World): SimCommand[] {
  const out: SimCommand[] = [];
  for (const from of world.players[MISSION_SEAT]!.offers) {
    out.push({kind: K.answerSubmission, from, accept: true});
  }
  // Half the army stands at Hinoki, the other half at home.
  const hinoki = world.starts[1]!;
  const men = band(world);
  const there = men.filter(u => exactDist(u.x - hinoki.x, u.y - hinoki.y) < 9);
  const want = Math.ceil(men.length / 2) - there.length;
  if (want > 0) {
    const going = men.filter(u => !there.includes(u) && idle(u)).slice(0, want);
    if (going.length > 0) {
      out.push({
        kind: K.attackMove,
        unitIds: going.map(u => u.id),
        x: hinoki.x + 1,
        y: hinoki.y - 3,
        queue: false,
        half: false,
      });
    }
  }
  return out;
}

/** How many it takes the field against the band's camp with. */
const STORM_WITH = 20;

/** Chapter 5: whoever is free goes for the raiders at the granaries, and
 * once the town has soldiers enough and no raiders are about, every one of
 * them marches on the camp in the hills and stays at it until it falls. */
function harvestGeneral(): (world: World) => SimCommand[] {
  let storming = false;
  return world => {
    const granaries = [...world.buildings.values()].filter(
      b => b.owner === MISSION_SEAT && !b.dead && b.type === B.granary,
    );
    let raider: Unit | undefined;
    for (const u of world.units.values()) {
      if (u.owner !== 2 || isDead(u)) continue;
      const near = granaries.some(g => exactDist(g.x - u.x, g.y - u.y) < 16);
      if (near && (!raider || u.id < raider.id)) raider = u;
    }
    const camp = [...world.buildings.values()].find(
      b => b.owner === 1 && !b.dead && b.type === B.headquarters,
    );
    const all = [...world.units.values()].filter(
      u => u.owner === MISSION_SEAT && !isDead(u) && unitDef(u.kind).soldier,
    );
    storming =
      !!camp &&
      (storming ? all.length >= 6 : !raider && all.length >= STORM_WITH);
    const free = band(world).filter(u => u.action !== Action.fight);
    if (storming && camp) {
      const out: SimCommand[] = [{kind: K.ungarrisonAll}];
      const idle = free.filter(u => u.order === Order.none);
      if (idle.length === 0) return out;
      const unitIds = idle.map(u => u.id);
      const near = idle.every(u => exactDist(camp.x - u.x, camp.y - u.y) < 9);
      out.push(
        near
          ? {kind: K.attackTarget, unitIds, targetId: camp.id}
          : {
              kind: K.attackMove,
              unitIds,
              x: camp.x,
              y: camp.y,
              queue: false,
              half: false,
            },
      );
      return out;
    }
    if (!raider || free.length === 0) return [];
    return [
      {
        kind: K.attackMove,
        unitIds: free.map(u => u.id),
        x: Math.floor(raider.x),
        y: Math.floor(raider.y),
        queue: false,
        half: false,
      },
    ];
  };
}

export function standIn(key: string, world: World): StandIn | null {
  switch (key) {
    case 'crow-raid':
      return raider;
    case 'crow-hollow':
      return governor(
        world,
        town({
          buildOrder: [
            step(B.ricePaddy, 3),
            step(B.woodcutter, 1),
            step(B.fort, 1),
            step(B.fishery, 1),
            step(B.quarry, 1),
            step(B.ricePaddy, 4),
          ],
          armyMax: 6,
          fortFromTick: 0,
          maxForts: 1,
          castleFromTick: NEVER,
        }),
      );
    case 'crow-pass':
      return governor(
        world,
        town({
          buildOrder: [step(B.watchtower, 3), step(B.ricePaddy, 3)],
          armyMax: 40,
          fortFromTick: 0,
          maxForts: 1,
          castleFromTick: NEVER,
        }),
      );
    case 'crow-hinoki':
      return governor(
        world,
        town({
          buildOrder: [
            step(B.ricePaddy, 6),
            step(B.woodcutter, 3),
            step(B.fishery, 2),
            step(B.forester, 1, Tier.domain),
            step(B.ironSandPit, 1, Tier.domain),
            step(B.tatara, 1, Tier.domain),
            step(B.smithy, 1, Tier.domain),
          ],
          armyMax: 24,
          fortFromTick: 0,
          maxForts: 2,
          castleFromTick: NEVER,
        }),
        warden,
      );
    case 'crow-harvest':
      return governor(
        world,
        {
          ...aiProfile(D.hard),
          earliestAttackTick: world.tick + 3 * SEASON_TICKS,
          policyOdds: {warriorClass: 0, freeMarkets: 0},
        },
        harvestGeneral(),
      );
    default:
      return null;
  }
}
