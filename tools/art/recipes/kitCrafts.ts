/**
 * Shared parts for the iron and craft workshops: the tatara, the smithy, the
 * swordsmith and the powder mill. A workshop's walls are the kit's pack
 * modules, its roof the pack's own tiles in the tier's colour, and the fire
 * that the pack has no piece for is drawn here once.
 */
import {block, house, piece} from './kit.ts';
import type {HouseSpec} from './kit.ts';
import {eaveY, tileGable, type RoofColour} from './roofKit.ts';
import type {Part, Surface, Vec3} from './types.ts';

/**
 * Walls and posts without the kit's code roof, under a gable of the pack's
 * tiles, brown unless it names another colour. `run` is how far each slope reaches from the ridge, `rise` how
 * high the ridge stands over the eaves; `along` is how far the roof runs past
 * the gable walls. The eave line is set by `eaveY`, so no wall top or post
 * comes through the tiles.
 */
export function tiledHouse(
  spec: Omit<HouseSpec, 'rise' | 'roof' | 'eaves' | 'gable'>,
  roof: {
    run: number;
    rise: number;
    along: number;
    overhang?: number;
    colour?: RoofColour;
  },
): Part[] {
  const [x, y, z] = spec.at;
  const [width, depth] = spec.size;
  const turned = spec.ridge === 'z';
  const half = (turned ? width : depth) / 2;
  const length = (turned ? depth : width) + roof.along * 2;
  return [
    ...house({...spec, rise: 1}).filter(part => !('roof' in part)),
    ...tileGable({
      at: [x, eaveY(y + spec.height, half, roof.run, roof.rise), z],
      turn: turned ? 90 : 0,
      length,
      run: roof.run,
      rise: roof.rise,
      overhang: roof.overhang ?? 0.7,
      colour: roof.colour ?? 'red',
    }),
  ];
}

/** The top of a `tiledHouse` roof's ridge. */
export function ridgeY(
  wallTop: number,
  half: number,
  run: number,
  rise: number,
): number {
  return eaveY(wallTop, half, run, rise) + rise;
}

/**
 * Tongues of fire: [east, north-south] from `at`, then width, height and
 * lean in degrees, in the fire's own colours. The pack has no fire.
 */
export type Flame = readonly [Surface, number, number, number, number, number];

export function flames(at: Vec3, tongues: readonly Flame[]): Part[] {
  return tongues.map(([surface, x, z, wide, high, lean]): Part => ({
    block: 'point',
    surface,
    at: [at[0] + x, at[1], at[2] + z],
    tilt: [0, lean],
    size: [wide, high, wide],
  }));
}

/** Lumps of charcoal: the pack's gravel, blackened. */
export function charcoal(at: Vec3, scale: number | Vec3, turn = 0): Part {
  return {
    ...piece('SM_Env_Gravel_Pile_01', at, turn, scale),
    surface: 'charred',
  };
}

/** A basket of charcoal, heaped over its rim. */
export function charcoalBasket(x: number, z: number, scale = 1): Part[] {
  return [
    piece('SM_Prop_Basket_01', [x, 0, z], 0, scale),
    charcoal([x, 0.57 * scale, z], [0.4 * scale, 0.8, 0.42 * scale]),
  ];
}

/** The pack's pail, full of water. */
export function waterBucket(x: number, z: number, turn = 0, scale = 1): Part[] {
  return [
    piece('SM_Prop_Bucket_01', [x, 0, z], turn, scale),
    block(
      'drum',
      'water',
      [x, 0.3 * scale, z],
      [0.42 * scale, 0.03, 0.42 * scale],
    ),
  ];
}
