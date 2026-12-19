/**
 * What makes one generated match unlike the last: the lie of the land round
 * every headquarters (a home layout) and the omens of the years ahead. Both
 * are the match's, the same for every seat, so a match stays fair. A match
 * that names neither is the classic valley under no omen, as before.
 *
 * A prototype (2026-12-18): every number here is a first guess.
 */
import * as Gen from './mapGen.ts';

/** A home spot with its share of something: trees in a wood, nodes in a
 * pile of rocks. */
export type HomeWood = Gen.HomeSpot & {trees: number};

export interface HomeLayout {
  key: string;
  name: string;
  /** One line for the menu and the match's opening news. */
  about: string;
  /** The ground near home as a player sums it up: what a computer seat
   * plans by (sim/ai/adapt.ts). Unsaid is neither. */
  lie: {farmland?: 'wet' | 'dry'; woods?: 'thin' | 'deep'};
  woods: readonly HomeWood[];
  /** The pond, and the wet meadow round it where the first paddies go. */
  pond: Gen.HomeSpot & {meadow: number};
  pondFish: number;
  rocks: Gen.HomeSpot & {nodes: number};
  /** Iron sand on the pond's meadow, and sulfur vents by the rocks. */
  iron: number;
  sulfur: number;
  hill: Gen.HomeSpot;
}

/** The order is the id. The first is the classic home every match had. */
export const HOME_LAYOUTS: readonly HomeLayout[] = [
  {
    key: 'valley',
    name: 'Valley',
    about: 'Wood, water, stone and iron, each a short walk away.',
    lie: {},
    woods: Gen.HOME_WOODS,
    pond: Gen.HOME_POND,
    pondFish: Gen.HOME_POND_FISH,
    rocks: Gen.HOME_ROCKS,
    iron: Gen.HOME_IRON_NODES,
    sulfur: Gen.HOME_SULFUR_NODES,
    hill: Gen.HOME_HILL,
  },
  {
    key: 'marsh',
    name: 'Reed marsh',
    about: 'Wide wet meadows for paddies; only scattered trees near home.',
    lie: {farmland: 'wet', woods: 'thin'},
    woods: [{forward: 15, side: -12, radius: 5, trees: 55}],
    pond: {forward: 1, side: 14, radius: 5, meadow: 12},
    pondFish: 7,
    rocks: {forward: 12, side: -6, radius: 3, nodes: 7},
    iron: 5,
    sulfur: 1,
    hill: {forward: 16, side: -9, radius: 6},
  },
  {
    key: 'upland',
    name: 'Hill country',
    about: 'Stone and sulfur at the door, but little wet ground to farm.',
    lie: {farmland: 'dry'},
    woods: [
      {forward: -2, side: -13, radius: 5, trees: 60},
      {forward: 12, side: 8, radius: 5, trees: 50},
    ],
    pond: {forward: 3, side: 12, radius: 3, meadow: 6.5},
    pondFish: 3,
    rocks: {forward: 7, side: -9, radius: 4, nodes: 10},
    iron: 3,
    sulfur: 2,
    hill: {forward: 6, side: -11, radius: 9},
  },
  {
    key: 'forest',
    name: 'Deep forest',
    about: 'Timber all round; the stone and the hill lie far out.',
    lie: {woods: 'deep'},
    woods: [
      {forward: -1, side: -12, radius: 7, trees: 90},
      {forward: 10, side: 7, radius: 6, trees: 70},
      {forward: -7, side: 10, radius: 5, trees: 50},
    ],
    pond: {forward: 2, side: 13, radius: 3, meadow: 7},
    pondFish: 4,
    rocks: {forward: 12, side: -4, radius: 3, nodes: 7},
    iron: 3,
    sulfur: 1,
    hill: {forward: 16, side: -11, radius: 6},
  },
];

export interface OmenDef {
  key: string;
  name: string;
  about: string;
  /** Typhoons each summer, in place of TYPHOONS_PER_SUMMER. */
  typhoons?: {min: number; max: number};
  /** What a paddy gives, as a share of what it would. */
  paddyYield?: number;
  /** The rice a headquarters opens with, as a share of START_STOCK's. */
  startRice?: number;
  /** Iron sand by each home, beyond its layout's. */
  homeIron?: number;
  /** Omens that cannot share a match with this one. */
  excludes?: readonly string[];
}

/** The order is the id. */
export const OMENS: readonly OmenDef[] = [
  {
    key: 'storms',
    name: 'Year of storms',
    about: 'Two or three typhoons every summer.',
    typhoons: {min: 2, max: 3},
  },
  {
    key: 'plenty',
    name: 'Fat years',
    about: 'Every paddy gives a quarter more.',
    paddyYield: 1.25,
    excludes: ['lean'],
  },
  {
    key: 'lean',
    name: 'Lean years',
    about: 'Every paddy gives a quarter less.',
    paddyYield: 0.75,
    excludes: ['plenty'],
  },
  {
    key: 'vein',
    name: 'A rich vein',
    about: 'Twice the iron sand by every home.',
    homeIron: 4,
  },
  {
    key: 'granary',
    name: 'An empty granary',
    about: 'Every headquarters opens with little rice.',
    startRice: 0.4,
  },
];

/** At most this many omens are drawn for a match. */
export const MAX_DRAWN_OMENS = 2;

export function homeLayoutId(key: string): number | undefined {
  const id = HOME_LAYOUTS.findIndex(h => h.key === key);
  return id < 0 ? undefined : id;
}

export function omenId(key: string): number | undefined {
  const id = OMENS.findIndex(o => o.key === key);
  return id < 0 ? undefined : id;
}

/** The layout by id; the classic valley for an unknown one. */
export function homeLayout(id: number): HomeLayout {
  return HOME_LAYOUTS[id] ?? HOME_LAYOUTS[0]!;
}

export function omenDef(id: number): OmenDef | undefined {
  return OMENS[id];
}

/** What a paddy gives under these omens, as a share of what it would. */
export function paddyYieldShare(ids: readonly number[]): number {
  return ids.reduce((y, id) => y * (OMENS[id]?.paddyYield ?? 1), 1);
}

/** Whether these omens may share a match. */
export function omensAgree(ids: readonly number[]): boolean {
  const keys = ids.map(id => OMENS[id]?.key);
  return ids.every(
    (id, i) =>
      OMENS[id] !== undefined &&
      keys.indexOf(keys[i]) === i &&
      !(OMENS[id].excludes ?? []).some(k => keys.includes(k)),
  );
}
