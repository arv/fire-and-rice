/**
 * The match's home layout and omens (defs/variety.ts), chosen as the world
 * is made and read by the systems they change: the weather, the paddies.
 */
import {Rng} from '../../shared/rng.ts';
import {TYPHOONS_PER_SUMMER} from '../defs/seasons.ts';
import {
  HOME_LAYOUTS,
  homeLayoutId,
  MAX_DRAWN_OMENS,
  omenDef,
  type OmenDef,
  omenId,
  OMENS,
  omensAgree,
} from '../defs/variety.ts';
import {int, list, record, type Infer} from '../schema.ts';
import type {World} from '../world.ts';
import {defineSlice, getSlice, type System} from './system.ts';

const VARIETY = record({
  /** defs/variety.ts HOME_LAYOUTS, by id. */
  home: int(0),
  /** defs/variety.ts OMENS, by id. */
  omens: list(int(0)),
});

export type Variety = Infer<typeof VARIETY>;

export const varietySlice = defineSlice(
  'variety',
  VARIETY,
  (): Variety => ({home: 0, omens: []}),
  {addedLater: true},
);

/** What a match asks for: a key from defs/variety.ts, or "random" to draw
 * from the seed. */
export interface VarietyRequest {
  home?: string;
  omens?: readonly string[] | 'random';
}

/**
 * The layout and omens a request comes to. "random" draws from the seed with
 * its own generator, so the world's own draws are those of a match that asked
 * for nothing. Unknown keys are dropped, as are omens that disagree with one
 * named before them.
 */
export function resolveVariety(seed: number, req: VarietyRequest): Variety {
  const rng = new Rng((seed ^ 0x6f6d656e) | 0);
  const home =
    req.home === 'random'
      ? rng.int(HOME_LAYOUTS.length)
      : (homeLayoutId(req.home ?? '') ?? 0);
  const omens: number[] = [];
  const take = (id: number | undefined): void => {
    if (id !== undefined && omensAgree([...omens, id])) omens.push(id);
  };
  if (req.omens === 'random') {
    // One omen always, a second half the time.
    const count = rng.next() < 0.5 ? 1 : MAX_DRAWN_OMENS;
    for (let tries = 0; omens.length < count && tries < 20; tries++) {
      take(rng.int(OMENS.length));
    }
  } else {
    for (const key of req.omens ?? []) take(omenId(key));
  }
  return {home, omens};
}

/** A request read from somewhere hand-editable (a URL, a replay file):
 * only known keys and "random" cross over. */
export function screenVariety(home: unknown, omens: unknown): VarietyRequest {
  const known = (key: unknown, find: (k: string) => number | undefined) =>
    typeof key === 'string' && (key === 'random' || find(key) !== undefined);
  const keys = Array.isArray(omens)
    ? omens.filter((k): k is string => known(k, omenId) && k !== 'random')
    : [];
  return {
    ...(known(home, homeLayoutId) ? {home: home as string} : {}),
    ...(omens === 'random'
      ? {omens: 'random' as const}
      : keys.length > 0
        ? {omens: keys}
        : {}),
  };
}

export function varietyOf(world: World): Variety {
  return getSlice(world, varietySlice);
}

/** The omens this match is under. */
export function omensOf(world: World): OmenDef[] {
  return varietyOf(world).omens.flatMap(id => omenDef(id) ?? []);
}

/** Typhoons each summer, under this match's omens. */
export function typhoonsPerSummer(world: World): {min: number; max: number} {
  return omensOf(world).find(o => o.typhoons)?.typhoons ?? TYPHOONS_PER_SUMMER;
}

/** What a paddy gives, as a share of what it would, under the omens. */
export function paddyYieldOf(world: World): number {
  return omensOf(world).reduce((y, o) => y * (o.paddyYield ?? 1), 1);
}

export function varietySystem(): System {
  return {name: 'variety', slices: [varietySlice]};
}
