/**
 * Whole ways to play for the computer player, made at random and changed at
 * random: a build order with its timings, policies and habits of war. The
 * search (buildSearch.ts) looks among them for opponents that differ.
 */
import type {Rng} from '../../src/shared/rng.ts';
import {
  aiProfile,
  type AiPlanStep,
  type AiProfile,
} from '../../src/sim/defs/ai.ts';
import {BUILDING_DEFS} from '../../src/sim/defs/buildings.ts';
import {minutes} from '../../src/sim/defs/time.ts';
import * as D from '../../src/sim/ids/difficultyEnum.ts';
import * as Tier from '../../src/sim/ids/tierIdEnum.ts';

/** A quarry that is to stand by a sulfur vent. */
export const SULFUR = 'sulfurQuarry';

/** The numbers of a build: the range each is drawn from. */
export const KNOBS = {
  maxSites: [1, 4],
  carriersVillage: [3, 9],
  carriersDomain: [5, 16],
  /** Minutes. */
  fortFrom: [0, 7],
  castleFrom: [3, 22],
  attackFrom: [3, 22],
  maxForts: [1, 8],
  armyMax: [12, 60],
  attackRatio: [0.8, 2.2],
  retreatShare: [0.3, 0.7],
  raidStrength: [3, 12],
  assaultStrength: [5, 20],
  headquartersStrength: [8, 26],
  homeGuard: [0, 8],
  /** Soldiers it assumes it cannot see, at a headquarters and elsewhere. */
  headquartersGuard: [0, 6],
  unseenGuard: [0, 3],
  riceRaiders: [0, 5],
  winterRice: [0, 50],
  lossBelief: [0, 1],
} as const satisfies Record<string, readonly [number, number]>;
export type Knob = keyof typeof KNOBS;
const KNOB_NAMES = Object.keys(KNOBS) as Knob[];
/** The knobs that are no whole numbers. */
const FINE: ReadonlySet<Knob> = new Set([
  'fortFrom',
  'castleFrom',
  'attackFrom',
  'attackRatio',
  'retreatShare',
  'lossBelief',
]);

export const SWITCHES = [
  'warriorClass',
  'freeMarkets',
  'muskets',
  'siege',
  'autumnStrike',
  /** The smithy makes matchlocks before spears. No profile can ask for this:
   * buildPlay.ts changes the order the computer gives. */
  'gunsFirst',
] as const;
export type Switch = (typeof SWITCHES)[number];

export interface Build {
  /** What to put up, one building a step, in order. The first fort parts the
   * village from what comes after it. */
  steps: string[];
  knobs: Record<Knob, number>;
  switches: Record<Switch, boolean>;
}

type Pool = Readonly<Record<string, number>>;
/** How often each building is drawn, before the fort... */
const VILLAGE: Pool = {
  woodcutter: 4,
  ricePaddy: 4,
  fishery: 2,
  quarry: 1.5,
  watchtower: 1,
  charcoalKiln: 0.5,
  market: 0.5,
  shrine: 0.5,
  fort: 0.3,
};
/** ...and after it. */
const DOMAIN: Pool = {
  woodcutter: 3,
  ricePaddy: 3,
  forester: 2.5,
  charcoalKiln: 2,
  fort: 2,
  ironSandPit: 1.5,
  fishery: 1.5,
  smithy: 1.2,
  tatara: 1,
  watchtower: 1,
  quarry: 1,
  market: 0.7,
  stable: 0.5,
  scribeHouse: 0.5,
  shrine: 0.5,
  sakeBrewery: 0.5,
  granary: 0.4,
  temple: 0.3,
};
/** What no soldier can be armed without. */
const IRON = ['ironSandPit', 'charcoalKiln', 'tatara', 'smithy'];
/** The lines of the third tier: each is of no use in part. */
const LINES = {
  samurai: ['stable', 'swordsmith', 'market', 'castleTown'],
  muskets: ['market', SULFUR, 'powderMill', 'harbour'],
  tea: ['market', 'teaPlantation', 'teaPlantation', 'teaHouse'],
} as const;
const LINE_NAMES = Object.keys(LINES) as (keyof typeof LINES)[];

const TIERS = new Map<string, number>(BUILDING_DEFS.map(d => [d.key, d.tier]));
TIERS.set(SULFUR, Tier.province);
const IDS = new Map(BUILDING_DEFS.map(d => [d.key, d.id]));

const chance = (rng: Rng, p: number): boolean => rng.next() < p;
const below = (rng: Rng, n: number): number => Math.floor(rng.next() * n);
const pick = <T>(rng: Rng, from: readonly T[]): T =>
  from[below(rng, from.length)]!;

function draw(rng: Rng, pool: Pool): string {
  const all = Object.entries(pool);
  let at = rng.next() * all.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, weight] of all) if ((at -= weight) < 0) return key;
  return all[0]![0];
}

function drawKnob(rng: Rng, knob: Knob): number {
  const [low, high] = KNOBS[knob];
  return rounded(knob, low + rng.next() * (high - low));
}

function rounded(knob: Knob, value: number): number {
  const [low, high] = KNOBS[knob];
  const at = Math.min(high, Math.max(low, value));
  return FINE.has(knob) ? Math.round(at * 100) / 100 : Math.round(at);
}

function insertAt(rng: Rng, steps: string[], step: string, from: number): void {
  steps.splice(from + below(rng, steps.length - from + 1), 0, step);
}

/** Puts right what would leave a town unable to start: every build has wood,
 * food and stone before its fort, and the iron line after it. */
function whole(rng: Rng, steps: string[]): string[] {
  const out = [...steps];
  if (!out.includes('fort'))
    insertAt(rng, out, 'fort', Math.min(5, out.length));
  for (const need of ['woodcutter', 'ricePaddy', 'quarry']) {
    if (!out.slice(0, out.indexOf('fort')).includes(need)) {
      out.splice(below(rng, out.indexOf('fort') + 1), 0, need);
    }
  }
  for (const need of IRON) {
    if (!out.includes(need)) insertAt(rng, out, need, out.indexOf('fort') + 1);
  }
  return out;
}

export function randomBuild(rng: Rng): Build {
  const steps: string[] = [];
  for (let n = 4 + below(rng, 11); n > 0; n--) steps.push(draw(rng, VILLAGE));
  if (!steps.includes('fort')) steps.push('fort');
  const town = steps.length;
  for (let n = 8 + below(rng, 18); n > 0; n--) steps.push(draw(rng, DOMAIN));
  const lines = LINE_NAMES.filter(() => chance(rng, 0.35));
  for (const line of lines) {
    for (const step of LINES[line]) insertAt(rng, steps, step, town);
  }
  return {
    steps: whole(rng, steps),
    knobs: Object.fromEntries(
      KNOB_NAMES.map(k => [k, drawKnob(rng, k)]),
    ) as Record<Knob, number>,
    switches: {
      // Only a warrior class arms samurai.
      warriorClass: lines.includes('samurai') || chance(rng, 0.25),
      freeMarkets: chance(rng, 0.5),
      muskets: lines.includes('muskets'),
      siege: chance(rng, 0.4),
      autumnStrike: chance(rng, 0.5),
      gunsFirst: lines.includes('muskets') && chance(rng, 0.5),
    },
  };
}

const inOrder = (text: string): string[] =>
  text.split(' ').flatMap(word => {
    const [key, times] = word.split('*');
    return Array<string>(Number(times ?? 1)).fill(key!);
  });

/** Ways to play that chance hardly ever comes upon whole, made by hand for
 * the search to start from. */
export const ARCHETYPES = {
  /** Spears before a town, and out with them before the second harvest. */
  early: {
    steps: inOrder(
      'woodcutter*2 ricePaddy*2 quarry woodcutter fishery fort ironSandPit ' +
        'charcoalKiln*2 tatara smithy ricePaddy woodcutter forester fort ' +
        'watchtower charcoalKiln smithy woodcutter*2 ricePaddy*2',
    ),
    knobs: {
      maxSites: 3,
      carriersVillage: 5,
      carriersDomain: 6,
      fortFrom: 0,
      castleFrom: 22,
      attackFrom: 3,
      maxForts: 3,
      armyMax: 40,
      attackRatio: 1,
      retreatShare: 0.5,
      raidStrength: 3,
      assaultStrength: 5,
      headquartersStrength: 8,
      homeGuard: 0,
      headquartersGuard: 0,
      unseenGuard: 0,
      riceRaiders: 0,
      winterRice: 0,
      lossBelief: 0.5,
    },
    switches: {
      warriorClass: false,
      freeMarkets: false,
      muskets: false,
      siege: false,
      autumnStrike: true,
      gunsFirst: false,
    },
  },
  /** An early castle, and coin for saltpetre before anything else. */
  muskets: {
    steps: inOrder(
      'woodcutter*3 ricePaddy*3 quarry fishery*2 fort ironSandPit ' +
        'charcoalKiln*2 tatara smithy forester market woodcutter*2 forester ' +
        'ricePaddy*2 sulfurQuarry powderMill harbour fort ironSandPit tatara ' +
        'charcoalKiln smithy stable woodcutter*2 forester ricePaddy*2',
    ),
    knobs: {
      maxSites: 3,
      carriersVillage: 6,
      carriersDomain: 10,
      fortFrom: 0,
      castleFrom: 5,
      attackFrom: 22,
      maxForts: 5,
      armyMax: 40,
      attackRatio: 1.5,
      retreatShare: 0.5,
      raidStrength: 6,
      assaultStrength: 12,
      headquartersStrength: 16,
      homeGuard: 3,
      headquartersGuard: 4,
      unseenGuard: 2,
      riceRaiders: 0,
      winterRice: 20,
      lossBelief: 0.5,
    },
    switches: {
      warriorClass: false,
      freeMarkets: true,
      muskets: true,
      siege: false,
      autumnStrike: true,
      gunsFirst: true,
    },
  },
} satisfies Record<string, Build>;

/** A build a few changes away from this one. */
export function mutated(rng: Rng, from: Build): Build {
  const steps = [...from.steps];
  const knobs = {...from.knobs};
  const switches = {...from.switches};
  for (let n = 1 + below(rng, 5); n > 0; n--) {
    const at = below(rng, steps.length);
    const roll = rng.next();
    if (roll < 0.25) {
      const [step] = steps.splice(at, 1);
      insertAt(rng, steps, step!, 0);
    } else if (roll < 0.4) {
      const pool = at < steps.indexOf('fort') ? VILLAGE : DOMAIN;
      steps.splice(at, 0, draw(rng, pool));
    } else if (roll < 0.52) {
      steps.splice(at, 1);
    } else if (roll < 0.57) {
      for (const step of LINES[pick(rng, LINE_NAMES)]) {
        insertAt(rng, steps, step, steps.indexOf('fort') + 1);
      }
    } else if (roll < 0.95) {
      const knob = pick(rng, KNOB_NAMES);
      const [low, high] = KNOBS[knob];
      const by = (rng.next() - 0.5) * 0.5 * (high - low);
      knobs[knob] = rounded(knob, knobs[knob] + by);
    } else {
      const which = pick(rng, SWITCHES);
      switches[which] = !switches[which];
    }
  }
  return {steps: whole(rng, steps), knobs, switches};
}

/** One build's village and another's domain. */
export function crossed(rng: Rng, a: Build, b: Build): Build {
  const knobs = {...a.knobs};
  for (const k of KNOB_NAMES) if (chance(rng, 0.5)) knobs[k] = b.knobs[k];
  return {
    steps: whole(rng, [
      ...a.steps.slice(0, a.steps.indexOf('fort') + 1),
      ...b.steps.slice(b.steps.indexOf('fort') + 1),
    ]),
    knobs,
    // What the domain is built for goes with its policies.
    switches: {...b.switches},
  };
}

/** The build as the computer player's own kind of plan. It thinks as often
 * as Normal and Hard do, and gets nothing they do not. */
export function profileOfBuild({steps, knobs, switches}: Build): AiProfile {
  const counts = new Map<string, number>();
  const fort = steps.indexOf('fort');
  const buildOrder = steps.map((key, i): AiPlanStep => {
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    const sulfur = key === SULFUR;
    const tier = Math.max(
      TIERS.get(key)!,
      i > fort ? Tier.domain : Tier.village,
    ) as AiPlanStep['from'];
    return {
      building: IDS.get(sulfur ? 'quarry' : key)!,
      count,
      from: tier,
      ...(sulfur ? {sulfur} : {}),
    };
  });
  return {
    ...aiProfile(D.normal),
    buildOrder,
    maxSites: knobs.maxSites,
    carriersVillage: knobs.carriersVillage,
    carriersDomain: knobs.carriersDomain,
    fortFromTick: minutes(knobs.fortFrom),
    // Its plan alone says what it makes first.
    firstGuard: 0,
    castleFromTick: minutes(knobs.castleFrom),
    earliestAttackTick: minutes(knobs.attackFrom),
    maxForts: knobs.maxForts,
    armyMax: knobs.armyMax,
    attackRatio: knobs.attackRatio,
    retreatRatio: knobs.attackRatio * knobs.retreatShare,
    raidStrength: knobs.raidStrength,
    assaultStrength: knobs.assaultStrength,
    headquartersStrength: knobs.headquartersStrength,
    homeGuard: knobs.homeGuard,
    headquartersGuard: knobs.headquartersGuard,
    unseenGuard: knobs.unseenGuard,
    riceRaiders: knobs.riceRaiders,
    winterRice: knobs.winterRice,
    lossBelief: knobs.lossBelief,
    muskets: switches.muskets,
    siege: switches.siege,
    autumnStrike: switches.autumnStrike,
    policyOdds: {
      warriorClass: switches.warriorClass ? 1 : 0,
      freeMarkets: switches.freeMarkets ? 1 : 0,
    },
  };
}

/** What a side did in a match, as far as its style goes. */
export interface Played {
  /** 1 won, 0 lost, and between them for a match left open, by its share of
   * the strength. */
  score: number;
  result: 'won' | 'lost' | 'open';
  minutes: number;
  samurai: number;
  musketeers: number;
  /** Shots its musketeers fired. */
  shots: number;
  ashigaru: number;
  /** When it first set out to attack, in minutes. */
  firstAttack: number | undefined;
  /** Prestige that came from no castle: tea, and samurai of rank. */
  honours: number;
  /** Whether it ever had a tea house at work. */
  teaHouse: boolean;
}

/** The style of a side, by what it did and not by what it planned: how it
 * fights or earns, and when it first attacks. */
export function styleOf(played: readonly Played[]): string {
  const mean = (of: (p: Played) => number): number =>
    played.reduce((sum, p) => sum + of(p), 0) / played.length;
  const way =
    mean(p => (p.teaHouse ? p.honours : 0)) >= 15
      ? 'tea'
      : mean(p => p.musketeers) >= 4
        ? 'muskets'
        : mean(p => p.samurai) >= 3
          ? 'samurai'
          : 'spears';
  const attacks = played.map(p => p.firstAttack ?? 45).sort((a, b) => a - b);
  const first = attacks[Math.floor(attacks.length / 2)]!;
  // The second harvest starts at minute 12, and the third at 20.
  return `${way} ${first < 12 ? 'early' : first < 20 ? 'middle' : 'late'}`;
}
