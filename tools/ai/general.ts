/**
 * A seat commanded by a language model. Every few minutes of the match the
 * model reads a report of what its seat knows and answers with orders: what
 * to build, how large an army to keep, when and at what odds to attack. The
 * computer player's own hands (sim/ai/brain.ts) carry them out tick by tick,
 * through a profile made from the orders.
 *
 * The model sees what a player in its seat would: its own town, and of the
 * rival only what AiSight lets any computer seat know.
 */
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {atDoors, inStore, takeCensus} from '../../src/sim/ai/census.ts';
import {newMemory, type AiContext} from '../../src/sim/ai/context.ts';
import type {SeatRecord} from '../../src/sim/ai/match.ts';
import {AiSight} from '../../src/sim/ai/sight.ts';
import type {AiBrain} from '../../src/sim/aiSeats.ts';
import {
  AI_BEAT_TICKS,
  AI_LOSS_MEMORY_TICKS,
  AI_SCOUT_BEFORE_TICKS,
  AI_SCOUT_SOLDIERS,
  aiProfile,
  type AiPlanStep,
  type AiProfile,
} from '../../src/sim/defs/ai.ts';
import {
  BUILDING_DEFS,
  buildingDef,
  type BuildingDef,
} from '../../src/sim/defs/buildings.ts';
import {START_STOCK} from '../../src/sim/defs/economy.ts';
import {
  GOOD_IDS,
  goodDef,
  goodEntries,
  NO_GOOD,
  type GoodAmounts,
} from '../../src/sim/defs/goods.ts';
import {
  PRESTIGE_COUNTDOWN_TICKS,
  PRESTIGE_GOAL,
  PRESTIGE_PER_CASTLE_MINUTE,
  PRESTIGE_PER_CEREMONY,
  PRESTIGE_PER_RANK4_SAMURAI,
} from '../../src/sim/defs/prestige.ts';
import {professionDef} from '../../src/sim/defs/professions.ts';
import {SEASON_NAMES, seasonAt, yearAt} from '../../src/sim/defs/seasons.ts';
import {minutes, TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import * as Status from '../../src/sim/ids/buildingStatusEnum.ts';
import * as B from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as D from '../../src/sim/ids/difficultyEnum.ts';
import * as Policy from '../../src/sim/ids/policyIdEnum.ts';
import * as Tier from '../../src/sim/ids/tierIdEnum.ts';
import type {BuildingStatus, PolicyId} from '../../src/sim/ids/types.ts';
import {strengthOf} from '../../src/sim/strength.ts';
import type {PlayerState, World} from '../../src/sim/world.ts';
import {armingBlock, isTownBeat, spears} from './arming.ts';
import {policyNames} from './policies.ts';

/** A quarry that is to stand by a sulfur vent, as the plan names it. */
const SULFUR_QUARRY = 'sulfurQuarry';
/** The most steps a plan may have, and the most of one building. */
const MAX_STEPS = 40;
const MAX_COUNT = 16;

/** Retreat is called at this share of the attack ratio at most. Any nearer,
 * and an army that turned back sets out again at once, and is worn down
 * between the two. */
const RETREAT_SHARE = 0.6;
/** How long a sighting of the rival's soldiers is reported. */
const SIGHTING_TICKS = minutes(5);
/** The most attacks and retreats one report tells of. */
const MAX_DEEDS = 8;

/** What a plan may name. A castle is made from a fort, by its own order. */
const PLANNABLE: ReadonlyMap<string, BuildingDef> = new Map(
  BUILDING_DEFS.filter(d => d.buildable && d.id !== B.castle).map(d => [
    d.key,
    d,
  ]),
);

const WARRIOR_POLICIES = ['warrior-farmers', 'warrior-class'] as const;
const ECONOMY_POLICIES = ['guilds', 'free-markets'] as const;

/** The orders that are a number: the range, and what the model is told. */
const NUMBERS = {
  army_max: [
    0,
    80,
    'soldiers to keep at most; none are armed past it, however many spears and people there are',
  ],
  attack_ratio: [
    0.3,
    5,
    'attack only with this many times the strength expected at the target',
  ],
  retreat_ratio: [
    0,
    3,
    'call an attack off below this many times the strength met; counts as at most 0.6 of attack_ratio',
  ],
  min_force_tower: [1, 60, 'least strength to send against a watchtower'],
  min_force_fort: [1, 60, 'least strength to send against a fort or castle'],
  min_force_headquarters: [
    1,
    60,
    'least strength to send against a headquarters',
  ],
  home_guard: [0, 40, 'soldiers that stay home when others go out'],
  rice_raiders: [0, 12, 'soldiers sent each autumn to steal rice'],
  carriers: [
    2,
    30,
    'hands to keep free for hauling: no new workplace is begun and no soldier armed that would leave fewer. A floor, not a cap: lowering it puts nobody to work by itself',
  ],
  max_sites: [1, 6, 'building sites under way at once'],
  max_forts: [
    1,
    8,
    'forts and castles to own at most; more are added when room for people runs out',
  ],
  winter_rice: [
    0,
    120,
    'rice to hold back for winter: from summer on no sake is brewed below it. Above 0, two more carriers are kept free in summer and autumn',
  ],
} as const satisfies Record<string, readonly [number, number, string]>;

/** The orders that are yes or no. */
const SWITCHES = {
  may_attack: 'whether soldiers may go out to attack',
  scout: `whether to send a soldier every few minutes to look at the rival while attacks are off (they scout anyway while attacks are on). Takes an army of ${AI_SCOUT_SOLDIERS} or more. It turns back when it meets soldiers, but they often follow it, and the fight can cost several men: switch it on for a look, then off`,
  castle:
    'turn a fort into a castle as soon as it can be paid for (opens tier 3). While a manned tatara stands and the logs or stone for it are short, what is short is saved: only woodcutters and quarries may still use it',
  muskets: 'make matchlocks and arm musketeers (tier 3, needs a powder mill)',
  siege: 'starve a castle out before storming it',
} as const;

type NumberKey = keyof typeof NUMBERS;
type SwitchKey = keyof typeof SWITCHES;

export interface PlanEntry {
  building: string;
  count: number;
}

/** The standing orders of one seat. They hold until they are changed. */
export type Orders = Record<NumberKey, number> &
  Record<SwitchKey, boolean> & {
    build_plan: PlanEntry[];
    warrior_policy: (typeof WARRIOR_POLICIES)[number];
    economy_policy: (typeof ECONOMY_POLICIES)[number];
  };

/** What the model answers: its reading of the match, a word for whoever
 * watches, and the orders it changes. */
export interface Answer {
  assessment: string;
  say: string;
  orders: Partial<Orders>;
}

/** Asks the model, for an answer of the shape the JSON Schema gives. It
 * remembers the conversation; the first message comes with the rules. */
export interface Model {
  ask(message: string, schema: object): Promise<unknown>;
}

const keysOf = <K extends string>(o: Record<K, unknown>): K[] =>
  Object.keys(o) as K[];

/** The JSON Schema of an answer. */
export const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    assessment: {
      type: 'string',
      description: 'Your reading of the match and your plan, in 2-4 sentences.',
    },
    say: {
      type: 'string',
      description:
        'One line in character for the spectators, under 180 characters. Your rival does not hear it.',
    },
    orders: {
      type: 'object',
      description: 'Only the standing orders you change. {} keeps them all.',
      properties: {
        build_plan: {
          type: 'array',
          description:
            'The whole plan, most important first; it replaces the old one.',
          items: {
            type: 'object',
            properties: {
              building: {
                type: 'string',
                enum: [...PLANNABLE.keys(), SULFUR_QUARRY],
              },
              count: {type: 'integer', description: 'Have this many in all.'},
            },
            required: ['building', 'count'],
            additionalProperties: false,
          },
        },
        ...Object.fromEntries(
          keysOf(NUMBERS).map(key => {
            const [min, max, what] = NUMBERS[key];
            return [
              key,
              {type: 'number', description: `${what} (${min} to ${max})`},
            ];
          }),
        ),
        ...Object.fromEntries(
          keysOf(SWITCHES).map(key => [
            key,
            {type: 'boolean', description: SWITCHES[key]},
          ]),
        ),
        warrior_policy: {type: 'string', enum: WARRIOR_POLICIES},
        economy_policy: {type: 'string', enum: ECONOMY_POLICIES},
      },
      additionalProperties: false,
    },
  },
  required: ['assessment', 'say', 'orders'],
  additionalProperties: false,
} as const;

/** What a seat does until it is told otherwise: a village and an iron line,
 * and nobody sent out. */
export function openingOrders(): Orders {
  return {
    build_plan: [
      {building: 'woodcutter', count: 2},
      {building: 'ricePaddy', count: 2},
      {building: 'quarry', count: 1},
      {building: 'ricePaddy', count: 3},
      {building: 'fishery', count: 1},
      {building: 'woodcutter', count: 3},
      {building: 'watchtower', count: 1},
      {building: 'fort', count: 1},
      {building: 'forester', count: 1},
      {building: 'charcoalKiln', count: 2},
      {building: 'ironSandPit', count: 1},
      {building: 'tatara', count: 1},
      {building: 'smithy', count: 1},
    ],
    army_max: 20,
    attack_ratio: 1.5,
    retreat_ratio: 0.8,
    min_force_tower: 6,
    min_force_fort: 10,
    min_force_headquarters: 14,
    home_guard: 3,
    rice_raiders: 0,
    carriers: 7,
    max_sites: 2,
    max_forts: 3,
    winter_rice: 20,
    may_attack: false,
    scout: false,
    castle: true,
    muskets: false,
    siege: false,
    warrior_policy: 'warrior-farmers',
    economy_policy: 'guilds',
  };
}

function readPlan(raw: unknown): PlanEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const plan: PlanEntry[] = [];
  for (const entry of (raw as unknown[]).slice(0, MAX_STEPS)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const {building, count} = entry as {building?: unknown; count?: unknown};
    if (typeof building !== 'string' || typeof count !== 'number') continue;
    if (building !== SULFUR_QUARRY && !PLANNABLE.has(building)) continue;
    const whole = Math.round(count);
    if (!(whole >= 1)) continue;
    plan.push({building, count: Math.min(MAX_COUNT, whole)});
  }
  // A plan of nothing would stop the town: more likely a slip than an order.
  return plan.length > 0 ? plan : undefined;
}

/** A model's answer, screened: what it got wrong is dropped, and numbers
 * are brought into range. Throws where it is no answer at all. */
export function readAnswer(raw: unknown): Answer {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('the model gave no answer');
  }
  const {assessment, say, orders} = raw as Record<string, unknown>;
  if (typeof orders !== 'object' || orders === null) {
    throw new Error('the model gave no orders');
  }
  const given = orders as Record<string, unknown>;
  const out: Partial<Orders> = {};
  const plan = readPlan(given.build_plan);
  if (plan) out.build_plan = plan;
  for (const key of keysOf(NUMBERS)) {
    const value = given[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const [min, max] = NUMBERS[key];
    const ranged = Math.min(max, Math.max(min, value));
    out[key] = key.endsWith('_ratio') ? ranged : Math.round(ranged);
  }
  for (const key of keysOf(SWITCHES)) {
    const value = given[key];
    if (typeof value === 'boolean') out[key] = value;
  }
  const warrior = WARRIOR_POLICIES.find(p => p === given.warrior_policy);
  if (warrior) out.warrior_policy = warrior;
  const economy = ECONOMY_POLICIES.find(p => p === given.economy_policy);
  if (economy) out.economy_policy = economy;
  return {
    assessment: typeof assessment === 'string' ? assessment : '',
    say: typeof say === 'string' ? say : '',
    orders: out,
  };
}

function stepOf({building, count}: PlanEntry): AiPlanStep {
  if (building === SULFUR_QUARRY) {
    return {building: B.quarry, count, from: Tier.province, sulfur: true};
  }
  const def = PLANNABLE.get(building)!;
  return {building: def.id, count, from: def.tier};
}

/** The orders as the profile the computer player's hands work from. */
export function profileOf(orders: Orders): AiProfile {
  return {
    ...aiProfile(D.normal),
    // The plan alone says what it makes first.
    firstGuard: 0,
    buildOrder: orders.build_plan.map(stepOf),
    maxSites: orders.max_sites,
    carriersVillage: orders.carriers,
    carriersDomain: orders.carriers,
    fortFromTick: 0,
    maxForts: orders.max_forts,
    castleFromTick: orders.castle ? 0 : Infinity,
    armyMax: orders.army_max,
    earliestAttackTick: orders.may_attack ? 0 : Infinity,
    attackRatio: orders.attack_ratio,
    retreatRatio: Math.min(
      orders.retreat_ratio,
      orders.attack_ratio * RETREAT_SHARE,
    ),
    raidStrength: orders.min_force_tower,
    assaultStrength: orders.min_force_fort,
    headquartersStrength: orders.min_force_headquarters,
    homeGuard: orders.home_guard,
    economyBeats: 1,
    winterRice: orders.winter_rice,
    autumnStrike: true,
    riceRaiders: orders.rice_raiders,
    muskets: orders.muskets,
    siege: orders.siege,
    policyOdds: {
      warriorClass: orders.warrior_policy === 'warrior-class' ? 1 : 0,
      freeMarkets: orders.economy_policy === 'free-markets' ? 1 : 0,
    },
  };
}

/* What the model is told. */

const STATUS_NAMES: Readonly<Record<BuildingStatus, string>> = {
  [Status.ok]: 'working',
  [Status.noWorker]: 'no worker',
  [Status.noTool]: 'no tool',
  [Status.noMaterials]: 'waits for materials',
  [Status.noInput]: 'no input goods',
  [Status.noFood]: 'no food',
  [Status.outputFull]: 'output full',
  [Status.noResource]: 'nothing left to gather',
  [Status.unreachable]: 'unreachable',
  [Status.paused]: 'resting',
};

const POLICY_KEYS: Readonly<Record<PolicyId, string>> = {
  [Policy.guilds]: 'guilds',
  [Policy.freeMarkets]: 'free-markets',
  [Policy.warriorFarmers]: 'warrior-farmers',
  [Policy.warriorClass]: 'warrior-class',
};

function pile(goods: GoodAmounts): string {
  return (
    goodEntries(goods)
      .map(([good, n]) => `${n} ${goodDef(good).key}`)
      .join(' + ') || 'nothing'
  );
}

/** The tool a building's worker takes up, if any. */
function toolOf(def: BuildingDef): string | undefined {
  if (def.workers === 0) return undefined;
  const {tool} = professionDef(def.worker);
  return tool === NO_GOOD ? undefined : goodDef(tool).key;
}

function buildingLine(def: BuildingDef): string {
  const facts = [`tier ${def.tier}`, `costs ${pile(def.cost)}`];
  const tool = toolOf(def);
  if (tool) facts.push(`its worker needs a ${tool}`);
  for (const r of def.recipes) {
    const made = `${pile(r.outputs)} in ${r.ticks / TICKS_PER_SECOND}s`;
    facts.push(
      goodEntries(r.inputs).length > 0
        ? `${pile(r.inputs)} -> ${made}`
        : `makes ${made}`,
    );
  }
  if (def.crops) {
    facts.push(
      `grows ${def.crops.map(g => goodDef(g).key).join(' and ')} by the year`,
    );
  }
  if (def.popCap > 0) facts.push(`room for ${def.popCap} more people`);
  if (def.garrison > 0) facts.push(`holds ${def.garrison} soldiers`);
  if (def.unlocksTier) facts.push(`opens tier ${def.unlocksTier}`);
  if (def.requiresPolicy) {
    facts.push(`only under ${POLICY_KEYS[def.requiresPolicy]}`);
  }
  return `- ${def.key}: ${facts.join('; ')}`;
}

/** The tools a seat starts with. */
const TOOL_STOCK = goodEntries(START_STOCK)
  .filter(([good]) => goodDef(good).tool)
  .map(([good, n]) => `${n} ${goodDef(good).key}`)
  .join(', ');

/** The rules, and how to answer: the model's system prompt. */
export function rulesText(minutesBetween: number): string {
  return `You command one of two rival domains in Fire and Rice, a real-time economy and war game set in Sengoku-era Japan. Another commander has the same start and the same rules. Win.

# Winning
- A seat with neither a headquarters nor a finished castle is out. Destroy all your rival's.
- Where both headquarters stand is no secret. Your officers can march on your rival's without anyone having seen it, so never wait to find it.
- Or be first to ${PRESTIGE_GOAL} prestige and hold it for ${PRESTIGE_COUNTDOWN_TICKS / minutes(1)} minutes more. Each standing castle earns ${PRESTIGE_PER_CASTLE_MINUTE} a minute, a tea ceremony ${PRESTIGE_PER_CEREMONY}, and a samurai of the highest rank ${PRESTIGE_PER_RANK4_SAMURAI}. Reports say how far your castles alone would get you in time. They will not do it by themselves: either tea ceremonies, many of them and begun early, make up the rest, or only conquest wins.
- The match has a time limit. If nobody has won by then, both sides lose, however strong they are or far ahead: a lead is worth nothing until it wins.

# How you command
The match stops every ${Math.round(minutesBetween * 60)} seconds of game time and you get a report. You answer with changes to your standing orders. Your officers carry them out: they choose the ground, assign workers, arm soldiers when there are spears and people to spare, defend the town, and pick the weakest target your orders allow. You cannot move units yourself.
- The build plan is a list of "have this many", most important first. A step that cannot start yet is passed over, but the materials it waits for are held back from the steps below it. Buildings already standing count. Nothing is pulled down for being left out of the plan.
- Strength is counted in fresh ashigaru: one ashigaru is 1, a samurai about 3.
- With may_attack on, your officers attack as soon as the soldiers beyond the home guard meet both attack_ratio and the least force for a target. They take the cheapest target first, so a headquarters is often left for last; a high least force for towers and forts saves the army for it.
- Under warrior-farmers nobody sets out in autumn.
- The two policies are chosen once, the moment tier 2 opens, and never change. Set them before your first fort stands.

# The economy
- Everyone without a post or a weapon is a carrier. Many idle carriers mean too few workplaces, tools or spears, not a wrong order.
- Every good is carried by a person. Too few carriers stalls everything; too many leaves nobody for work or war.
- A year is 8 minutes, 2 to a season: spring, summer, autumn, winter. Paddies are planted in spring and give their whole crop in autumn. Winter slows hauling and building. Rice feeds workers and new settlers.
- Soldiers need housing like everyone else. Your officers arm nobody unless there is room for him beyond all workers, posts still empty and the carriers kept. Forts and castles add room.
- Tier 2 needs a fort, tier 3 a castle. Both, and watchtowers, also hold soldiers.
- Spears come from a long chain: ironSandPit (iron sand) and charcoalKiln (charcoal, from logs) feed the tatara (pig iron); pig iron and charcoal feed the smithy (spears, tools, armour). An army needs the whole chain, and one kiln does not feed both. Sand pits lie between the two domains, so guards often clash there.
- Most trades need a tool each, as listed below. You start with ${TOOL_STOCK}, and only a working smithy makes more. A building whose tool is all taken stands idle.
- So keep a shovel for the first ironSandPit: put it before a second forester. With every shovel taken there is no iron, so no smithy work, no new tools and no spears, and your officers cannot undo it.
- Trees run out. A forester beside the woodcutters keeps them supplied.
- warrior-farmers: ashigaru cost no stipend and garrisons near paddies raise the crop, but half go home every autumn. warrior-class: soldiers are paid in rice all year, and samurai are not limited.
- guilds: crafted goods sell for more. free-markets: all prices are higher, but shrines and temples help less.

# Buildings
${[...PLANNABLE.values()].map(buildingLine).join('\n')}
- ${SULFUR_QUARRY}: a quarry on a sulfur vent, for gunpowder; tier 3
- castle (by the castle order, from a fort): ${buildingLine(buildingDef(B.castle)).slice(2).replace('castle: ', '')}

Reports show what your seat can see. Rival buildings are as last seen. Change orders when the report gives you a reason to; an empty orders object is a good answer when the plan is working.`;
}

export function clock(tick: number): string {
  const s = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function counted(names: Iterable<string>): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => `${n} ${name}`).join(', ') || 'none';
}

/** One seat's own affairs, as its own screen would show them. */
export function townText(
  world: World,
  seat: number,
  record: SeatRecord,
): string {
  const census = takeCensus(world, seat);
  const built = census.buildings.filter(b => b.state === State.built);
  const sites = census.buildings.filter(b => b.state !== State.built);
  const idle = built.filter(
    b => b.status !== Status.ok && b.status !== Status.paused,
  );
  const stock = GOOD_IDS.map(
    good =>
      [
        goodDef(good).key,
        inStore(census, good) + atDoors(census, good),
      ] as const,
  ).filter(([, n]) => n > 0);
  const strength = census.soldiers.reduce((sum, u) => sum + strengthOf(u), 0);
  const player = world.players[seat]!;
  const name = (b: {type: BuildingDef['id']}): string =>
    buildingDef(b.type).key;
  return [
    `Tier ${census.tier}. Prestige ${player.prestige}. Policies: ${policyNames(player).join(', ') || 'none yet'}.`,
    `People ${census.population} of ${census.cap}: ${census.carriers} carriers (everyone without a post or a weapon), ${census.workers} workers, ${census.soldiers.length} soldiers (strength ${strength.toFixed(1)}), ${census.vacancies} posts empty.`,
    `Soldiers: ${counted(census.soldiers.map(u => unitDef(u.kind).key))}. Lost so far: ${record.soldiersLost} soldiers, ${record.lost} buildings, ${record.famines} famines.`,
    `Built: ${counted(built.map(name))}.`,
    `Under construction: ${counted(sites.map(name))}.`,
    `Not working: ${counted(idle.map(b => `${name(b)} (${b.status === Status.noTool ? `no ${toolOf(buildingDef(b.type)) ?? 'tool'}` : STATUS_NAMES[b.status]})`))}.`,
    `Goods: ${stock.map(([key, n]) => `${n} ${key}`).join(', ') || 'none'}.`,
  ].join('\n');
}

export class General {
  readonly brain: AiBrain;
  readonly #playerId: number;
  readonly #model: Model;
  readonly #sight: AiSight;
  /** The brain holds on to this object and reads it at every think: new
   * orders are written into it. */
  readonly #profile: AiProfile;
  #orders = openingOrders();
  /** What the officers did since the last report, and what each building of
   * the plan waits for. */
  #deeds: string[] = [];
  readonly #waits = new Map<string, string>();
  /** Rival soldiers in sight, by when: the most at once is reported. */
  #sightings: {tick: number; strength: number}[] = [];
  /** While spears lay unused: what kept the officers from arming somebody,
   * and on how many of their rounds since the last report. */
  readonly #unarmed = new Map<string, number>();
  /** What it had lost by then. */
  #lost = {soldiers: 0, buildings: 0};

  constructor(player: PlayerState, world: World, model: Model) {
    this.#playerId = player.id;
    this.#model = model;
    this.#sight = new AiSight(world, player.id);
    this.#sight.look(world);
    this.#profile = profileOf(this.#orders);
    const hands = computerBrain(player, {
      profile: this.#profile,
      note: (tick, text) => this.#note(tick, text),
    });
    this.brain = {
      playerId: player.id,
      decide: now => {
        if (now.tick % AI_BEAT_TICKS === 0) this.#look(now);
        // Scouts set out this long before the first attack may, so with
        // attacks off that first attack is always just so far away.
        if (!this.#orders.may_attack && this.#orders.scout) {
          this.#profile.earliestAttackTick = now.tick + AI_SCOUT_BEFORE_TICKS;
        }
        if (isTownBeat(now.tick, player.id)) this.#watchSpears(now);
        return hands.decide(now);
      },
    };
  }

  get orders(): Readonly<Orders> {
    return this.#orders;
  }

  /** Reports to the model and takes its orders. */
  async consult(
    world: World,
    record: SeatRecord,
    limitTicks: number,
  ): Promise<Answer> {
    const report = this.report(world, record, limitTicks);
    const answer = readAnswer(await this.#model.ask(report, ANSWER_SCHEMA));
    this.#orders = {...this.#orders, ...answer.orders};
    Object.assign(this.#profile, profileOf(this.#orders));
    this.#deeds = [];
    this.#waits.clear();
    this.#unarmed.clear();
    this.#lost = {soldiers: record.soldiersLost, buildings: record.lost};
    return answer;
  }

  #look(world: World): void {
    this.#sight.look(world);
    const {tick} = world;
    const strength = this.#sight
      .rivalSoldiers(world)
      .reduce((sum, u) => sum + strengthOf(u), 0);
    this.#sightings = this.#sightings.filter(
      s => tick - s.tick < SIGHTING_TICKS,
    );
    if (strength > 0) this.#sightings.push({tick, strength});
  }

  /** The seat as its officers see it. */
  #context(world: World): AiContext {
    return {
      world,
      owner: this.#playerId,
      profile: this.#profile,
      sight: this.#sight,
      census: takeCensus(world, this.#playerId),
      memory: newMemory(),
      note: () => {},
    };
  }

  #watchSpears(world: World): void {
    const ctx = this.#context(world);
    if (spears(ctx) === 0) return;
    const why = armingBlock(ctx);
    // The figures in a reason change from round to round: the reason is the
    // part before them.
    const kind = why?.split(':')[0] ?? '';
    this.#unarmed.set(kind, (this.#unarmed.get(kind) ?? 0) + 1);
  }

  /** Why spears lie unused, if any do. */
  #idleSpears(world: World): string[] {
    const ctx = this.#context(world);
    const idle = spears(ctx);
    if (idle === 0) return [];
    const now = armingBlock(ctx);
    const often = [...this.#unarmed]
      .filter(([why]) => why !== '')
      .sort(([, a], [, b]) => b - a);
    const rounds = [...this.#unarmed.values()].reduce((a, b) => a + b, 0);
    return [
      `Spears unused: ${idle}. ${now ? `Right now nobody is armed because ${now}.` : 'The next man is about to be armed.'}${
        often.length > 0
          ? ` Since the last report, of ${rounds} tries: ${often.map(([why, n]) => `${n} failed because ${why}`).join('; ')}.`
          : ''
      }`,
    ];
  }

  #note(tick: number, text: string): void {
    if (/^(attack|retreat) /.test(text)) {
      this.#deeds.push(`${clock(tick)} ${text}`);
      return;
    }
    const [, building, why] = /^(\w+): (.*)$/.exec(text) ?? [];
    if (building === undefined || !PLANNABLE.has(building)) return;
    // The sim's own notes name goods by number.
    const tool = toolOf(PLANNABLE.get(building)!);
    const goods = /^short of ([\d,]+)$/.exec(why!)?.[1]?.split(',');
    this.#waits.set(
      building,
      goods
        ? `short of ${goods
            .map(id => GOOD_IDS.find(g => g === Number(id)))
            .map(id => (id ? goodDef(id).key : '?'))
            .join(', ')}`
        : why === 'no tool' && tool
          ? `no ${tool} to spare`
          : why!,
    );
  }

  /** How far its castles will get it by the end of the match. */
  #prestigePace(world: World, limitTicks: number): string {
    const me = this.#playerId;
    const castles = takeCensus(world, me).buildings.filter(
      b => b.type === B.castle && b.state === State.built,
    ).length;
    const pace = castles * PRESTIGE_PER_CASTLE_MINUTE;
    // The goal has to be held through the countdown as well.
    const left =
      Math.max(0, limitTicks - PRESTIGE_COUNTDOWN_TICKS - world.tick) /
      minutes(1);
    const reach = Math.floor(world.players[me]!.prestige + pace * left);
    return `Prestige pace: ${castles} castles earn ${pace} a minute, which makes ${reach} by the last moment that counts, before tea ceremonies and samurai; ${PRESTIGE_GOAL} are needed.`;
  }

  #mostSeen(): string {
    const within = `in the last ${SIGHTING_TICKS / minutes(1)} minutes`;
    const [first, ...rest] = this.#sightings;
    if (!first) return `No soldiers of theirs seen ${within}.`;
    const most = rest.reduce(
      (a, b) => (b.strength >= a.strength ? b : a),
      first,
    );
    return `Most of their soldiers seen at once ${within}: strength ${most.strength.toFixed(1)} at ${clock(most.tick)}. There may be more out of sight or inside buildings.`;
  }

  /** Everything the seat knows, in words. */
  report(world: World, record: SeatRecord, limitTicks: number): string {
    const me = this.#playerId;
    const {tick} = world;
    const name = (b: {type: BuildingDef['id']}): string =>
      buildingDef(b.type).key;
    const soldiers = takeCensus(world, me).soldiers.length;
    const lines = [
      `# Report at ${clock(tick)} of ${clock(limitTicks)} - year ${yearAt(tick)}, ${SEASON_NAMES[seasonAt(tick)]!.toLowerCase()}`,
      '## Your domain',
      townText(world, me, record),
      this.#prestigePace(world, limitTicks),
      `Army: ${soldiers} of at most ${this.#orders.army_max} soldiers (your army_max)${soldiers >= this.#orders.army_max ? ', so no more are armed until you raise it' : ''}.`,
      ...this.#idleSpears(world),
      `The plan waits: ${[...this.#waits].map(([b, why]) => `${b} (${why})`).join(', ') || 'for nothing'}.`,
      `Since the last report: lost ${record.soldiersLost - this.#lost.soldiers} soldiers and ${record.lost - this.#lost.buildings} buildings; attacks ordered: ${this.#deeds.slice(-MAX_DEEDS).join('; ') || 'none'}.`,
    ];

    const known = this.#sight.rivalBuildings(world);
    const seen = this.#sight.rivalSoldiers(world);
    for (const rival of world.players) {
      if (rival.id === me) continue;
      const theirs = seen.filter(u => u.owner === rival.id);
      lines.push(
        '## Your rival',
        `Prestige ${rival.prestige}. Policies: ${policyNames(rival).join(', ') || 'none yet'}.`,
        `Buildings known: ${counted(known.filter(b => b.owner === rival.id).map(name))}.`,
        `Soldiers in sight now: ${counted(theirs.map(u => unitDef(u.kind).key))}.`,
        this.#mostSeen(),
        `Soldiers of theirs you saw killed in the last ${AI_LOSS_MEMORY_TICKS / minutes(1)} minutes: strength ${this.#sight.losses(rival.id, 0).toFixed(1)}. That is what they lost, not what they have.`,
      );
    }
    lines.push(
      '## Standing orders',
      JSON.stringify(this.#orders),
      'What are your orders?',
    );
    return lines.join('\n');
  }
}
