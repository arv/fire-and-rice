/**
 * A stand-in model for every building type: enough of an outline to be told
 * apart from far above. Modelled about the middle of the footprint with the
 * door to the south; the walls stop short of the front edge, which is where
 * the goods in hand are stacked. The roof says the tier (thatch, shingle,
 * tile) and the flag says whose it is.
 */
import type * as THREE from 'three';
import {buildingDef} from '../sim/defs/buildings.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types.ts';
import {bar, box, drum, gable, lump, merge} from './geometry.ts';

const WOOD = 0x7a5636;
const DARK_WOOD = 0x4d3624;
const PLASTER = 0xd8cbb0;
const STONE = 0x9d9a92;
const CLAY = 0xb57a52;
const SOOT = 0x38322e;
const RED = 0xb0382c;
const ROOF_BY_TIER = [0, 0xc4a15a, 0x8a6240, 0x56616d];

/** The one-tile buildings are drawn this much taller than modelled, so that
 * a hut stands over the people beside it. */
const SMALL_RISE = 1.4;

export interface Model {
  geometry: THREE.BufferGeometry;
  /** The model's top, in tiles above its floor. */
  height: number;
  /** Where smoke leaves it while it works, about the footprint's middle. */
  chimney: {x: number; y: number; z: number} | null;
}

type Parts = THREE.BufferGeometry[];

/** A walled house with a gable roof; returns the top of the ridge. */
function house(
  p: Parts,
  w: number,
  d: number,
  wall: number,
  roof: number,
  x = 0,
  z = 0,
  walls = PLASTER,
  rise = Math.min(w, d) * 0.42,
): number {
  p.push(
    box(walls, w, wall, d, x, 0, z),
    box(DARK_WOOD, w + 0.02, 0.05, d + 0.02, x, wall - 0.05, z),
    gable(roof, w * 1.16, rise, d * 1.3, x, wall, z),
    // A doorway in the front wall.
    box(DARK_WOOD, Math.min(0.26, w * 0.3), wall * 0.7, 0.03, x, 0, z + d / 2),
  );
  return wall + rise;
}

/** A nobori: a pole with a tall banner in the seat's colour. */
function flag(
  p: Parts,
  colour: number,
  x: number,
  z: number,
  tall = 1.25,
): void {
  p.push(
    box(DARK_WOOD, 0.04, tall, 0.04, x, 0, z),
    box(colour, 0.24, tall * 0.5, 0.03, x + 0.13, tall * 0.48, z),
  );
}

function posts(
  p: Parts,
  w: number,
  d: number,
  h: number,
  colour = DARK_WOOD,
  x = 0,
  z = 0,
): void {
  for (const dx of [-w / 2, w / 2]) {
    for (const dz of [-d / 2, d / 2]) {
      p.push(box(colour, 0.07, h, 0.07, x + dx, 0, z + dz));
    }
  }
}

/** A keep: stacked houses, each smaller than the one under it. */
function keep(
  p: Parts,
  base: number,
  floors: number,
  roof: number,
  from: number,
): number {
  let y = from;
  for (let f = 0; f < floors; f++) {
    const w = base * (1 - f * 0.24);
    p.push(
      box(PLASTER, w, 0.42, w * 0.8, 0, y, -0.15),
      box(roof, w * 1.3, 0.09, w * 1.1, 0, y + 0.42, -0.15),
    );
    y += 0.51;
  }
  p.push(gable(roof, base * 0.5, 0.35, base * 0.5, 0, y, -0.15));
  return y + 0.35;
}

/** How a paddy's field looks (paddyLook.ts says which, and when). */
export interface PaddyLook {
  field: 'water' | 'seedlings' | 'green' | 'ripe' | 'stubble' | 'frozen';
  /** How far the green rice has grown, 0..1. */
  grown: number;
  /** The share of the field's tufts that stand, 0..1. */
  standing: number;
  /** Upgrades installed, and the scribe's survey: the art shows them. */
  weir?: boolean;
  ash?: boolean;
  surveyed?: boolean;
}

const FLOODED: PaddyLook = {field: 'water', grown: 0, standing: 1};

const FIELD_SURFACE: Readonly<Record<PaddyLook['field'], number>> = {
  water: 0x5f8f92,
  seedlings: 0x5f8f92,
  green: 0x5f8272,
  ripe: 0x8a7338,
  stubble: 0x7d6138,
  frozen: 0xaebbca,
};

const PADDY_ROWS = 6;
const PADDY_COLUMNS = 7;

/** The field's tufts. A ripe field is reaped away row by row; a growing one
 * that a typhoon thinned has its gaps all over. */
function paddyField(p: Parts, look: PaddyLook): void {
  const all = PADDY_ROWS * PADDY_COLUMNS;
  const stand = Math.round(all * look.standing);
  for (let n = 0; n < all; n++) {
    const x = -0.72 + (n % PADDY_COLUMNS) * 0.24;
    const z = -0.66 + Math.floor(n / PADDY_COLUMNS) * 0.26;
    const up =
      look.field === 'ripe' ? n >= all - stand : (n * 17) % all < stand;
    if (look.field === 'water') continue;
    if (look.field === 'seedlings' && up) {
      p.push(drum(0x5e9c28, 0, 0.055, 0.1, x, 0.05, z, 4));
    } else if (look.field === 'green' && up) {
      const tall = 0.1 + 0.14 * look.grown;
      p.push(drum(0x8fbf45, 0, 0.07, tall, x, 0.05, z, 4));
    } else if (look.field === 'ripe' && up) {
      p.push(
        drum(0xc98f22, 0.015, 0.075, 0.16, x, 0.05, z, 5),
        drum(0xf2cb4a, 0.085, 0.03, 0.11, x, 0.2, z, 5),
      );
    } else if (look.field !== 'seedlings' && look.field !== 'green') {
      const colour = look.field === 'frozen' ? 0x9b8a63 : 0xc2a35a;
      p.push(drum(colour, 0.03, 0.045, 0.04, x, 0.05, z, 4));
    }
  }
}

export function buildingModel(
  type: BuildingTypeId,
  seat: number,
  paddy: PaddyLook = FLOODED,
): Model {
  const def = buildingDef(type);
  const roof = ROOF_BY_TIER[def.tier]!;
  const side = def.size;
  const p: Parts = [];
  let height = 0.8;
  let chimney: Model['chimney'] = null;
  const smokeAt = (x: number, y: number, z: number): void => {
    chimney = {x, y, z};
  };

  switch (type) {
    case B.headquarters:
      p.push(box(STONE, 2.7, 0.2, 2.2, 0, 0, -0.3));
      house(p, 2.3, 1.6, 0.85, 0x8a6240, 0, -0.35);
      p.push(box(PLASTER, 1.1, 0.4, 0.8, 0, 1.35, -0.35));
      p.push(gable(0x56616d, 1.45, 0.45, 1.15, 0, 1.75, -0.35));
      flag(p, seat, -1.25, 0.55, 2.3);
      flag(p, seat, 1.05, 0.55, 2.3);
      height = 2.3;
      break;
    case B.woodcutter:
      height = house(p, 0.56, 0.4, 0.34, roof, -0.12, -0.2, WOOD);
      p.push(
        bar(0x8a5a2b, 0.07, 0.34, 0.26, 0, -0.34),
        bar(0x8a5a2b, 0.07, 0.34, 0.26, 0, -0.19),
        bar(0xa06b34, 0.07, 0.34, 0.26, 0.12, -0.265),
        drum(0xc79a62, 0.09, 0.1, 0.14, 0.3, 0, 0.08),
        box(0x5d666f, 0.12, 0.09, 0.03, 0.3, 0.2, 0.08),
        box(DARK_WOOD, 0.03, 0.14, 0.03, 0.26, 0.14, 0.08),
      );
      break;
    case B.charcoalKiln:
      p.push(
        lump(CLAY, 0.36, -0.04, -0.08, -0.12, 0.95),
        box(SOOT, 0.18, 0.2, 0.1, -0.04, 0, 0.17),
        drum(CLAY, 0.07, 0.1, 0.5, 0.2, 0.3, -0.24),
        drum(SOOT, 0.085, 0.085, 0.08, 0.2, 0.78, -0.24),
        bar(0x8a5a2b, 0.05, 0.24, -0.33, 0, 0.18),
      );
      smokeAt(0.2, 0.9, -0.24);
      height = 0.9;
      break;
    case B.quarry:
      posts(p, 0.5, 0.34, 0.42, DARK_WOOD, -0.1, -0.2);
      p.push(
        gable(roof, 0.66, 0.22, 0.52, -0.1, 0.42, -0.2),
        box(0xb9bab4, 0.2, 0.16, 0.18, 0.3, 0, -0.28),
        box(0xa8a9a3, 0.2, 0.16, 0.18, 0.3, 0, -0.06),
        box(0xc8c9c3, 0.18, 0.15, 0.17, 0.29, 0.16, -0.18),
        lump(0x8e8e8c, 0.14, -0.14, 0, -0.18),
      );
      height = 0.65;
      break;
    case B.ricePaddy: {
      const bank = paddy.field === 'frozen' ? 0x8d98a4 : 0x6b7d54;
      p.push(box(bank, 1.9, 0.05, 1.9));
      p.push(box(FIELD_SURFACE[paddy.field], 1.7, 0.015, 1.7, 0, 0.05));
      paddyField(p, paddy);
      house(p, 0.4, 0.3, 0.28, roof, -0.7, -0.74, WOOD);
      flag(p, seat, 0.86, -0.84, 0.9);
      height = 0.6;
      break;
    }
    case B.fishery:
      height = house(p, 0.5, 0.36, 0.3, roof, -0.2, -0.22, WOOD);
      posts(p, 0.34, 0.02, 0.5, DARK_WOOD, 0.26, -0.14);
      p.push(
        box(DARK_WOOD, 0.4, 0.03, 0.03, 0.26, 0.48, -0.14),
        box(0x6fa8a0, 0.3, 0.26, 0.012, 0.26, 0.2, -0.14),
        box(0x8cc3da, 0.06, 0.12, 0.03, 0.18, 0.32, -0.12),
        box(0x8cc3da, 0.06, 0.12, 0.03, 0.34, 0.32, -0.12),
      );
      break;
    case B.market:
      p.push(box(0xb49a6c, 1.8, 0.06, 1.5, 0, 0, -0.2));
      for (const [x, z, cloth] of [
        [-0.5, -0.6, 0xc9503c],
        [0.45, -0.55, 0xd9a441],
        [-0.45, 0.05, 0x3f7d8c],
        [0.5, 0.08, 0xe9e0c4],
      ] as const) {
        posts(p, 0.5, 0.34, 0.42, DARK_WOOD, x, z);
        p.push(gable(cloth, 0.66, 0.2, 0.5, x, 0.42, z));
        p.push(box(WOOD, 0.4, 0.14, 0.2, x, 0.06, z));
      }
      flag(p, seat, 0.86, 0.5);
      break;
    case B.shrine:
      house(p, 0.38, 0.3, 0.3, roof, 0, -0.26, 0xa8452f);
      // A torii in front.
      p.push(
        box(RED, 0.06, 0.56, 0.06, -0.24, 0, 0.14),
        box(RED, 0.06, 0.56, 0.06, 0.24, 0, 0.14),
        box(RED, 0.7, 0.07, 0.08, 0, 0.54, 0.14),
        box(RED, 0.54, 0.05, 0.05, 0, 0.42, 0.14),
      );
      height = 0.7;
      break;
    case B.watchtower:
      // A tall lookout over a bare yard: it has no walls, which is what
      // tells it from a fort.
      p.push(box(0x9a7f55, 1.75, 0.05, 1.5, 0, 0, -0.2));
      posts(p, 0.82, 0.82, 1.75, WOOD, 0, -0.3);
      // Rails bracing the legs.
      for (const y of [0.55, 1.1]) {
        for (const half of [-0.41, 0.41]) {
          p.push(
            box(DARK_WOOD, 0.82, 0.05, 0.05, 0, y, -0.3 + half),
            box(DARK_WOOD, 0.05, 0.05, 0.82, half, y, -0.3),
          );
        }
      }
      p.push(
        box(DARK_WOOD, 1.12, 0.09, 1.12, 0, 1.72, -0.3),
        box(WOOD, 1.06, 0.26, 1.06, 0, 1.81, -0.3),
        gable(roof, 1.34, 0.46, 1.34, 0, 2.38, -0.3),
      );
      posts(p, 0.92, 0.92, 0.34, DARK_WOOD, 0, -0.3);
      for (const dx of [-0.46, 0.46]) {
        for (const dz of [-0.46, 0.46]) {
          p.push(box(DARK_WOOD, 0.07, 0.34, 0.07, dx, 2.07, -0.3 + dz));
        }
      }
      flag(p, seat, 0.68, 0.38, 1.7);
      height = 2.84;
      break;
    case B.fort:
    case B.castle: {
      const castle = type === B.castle;
      const w = side - 0.2;
      const d = w - 0.25;
      const wall = castle ? STONE : WOOD;
      const rise = castle ? 0.55 : 0.45;
      for (const [bw, bd, x, z] of [
        [w, 0.14, 0, -d / 2 - 0.12],
        [0.14, d, -w / 2, -0.12],
        [0.14, d, w / 2, -0.12],
        [w * 0.34, 0.14, -w * 0.33, d / 2 - 0.12],
        [w * 0.34, 0.14, w * 0.33, d / 2 - 0.12],
      ] as const) {
        p.push(box(wall, bw, rise, bd, x, 0, z));
      }
      if (castle) {
        p.push(box(STONE, 1.8, 0.75, 1.45, 0, 0, -0.18));
        height = keep(p, 1.55, 3, roof, 0.75);
      } else {
        height = house(p, 0.85, 0.65, 0.6, roof, 0, -0.3, WOOD);
      }
      flag(p, seat, -w / 2, d / 2 - 0.12, castle ? 2.2 : 1.5);
      flag(p, seat, w / 2 - 0.2, d / 2 - 0.12, castle ? 2.2 : 1.5);
      break;
    }
    case B.forester:
      height = house(p, 0.46, 0.36, 0.3, roof, -0.2, -0.24, WOOD);
      for (const [x, z] of [
        [0.2, -0.32],
        [0.34, -0.12],
        [0.16, 0.04],
      ] as const) {
        p.push(
          drum(CLAY, 0.08, 0.06, 0.11, x, 0, z),
          drum(0x78b04c, 0, 0.11, 0.22, x, 0.1, z, 6),
        );
      }
      break;
    case B.ironSandPit:
      p.push(
        drum(0x3b2b27, 0.36, 0.4, 0.08, -0.06, 0, -0.14, 10),
        drum(0x7a4a38, 0, 0.18, 0.2, -0.16, 0.06, -0.2),
        box(WOOD, 0.7, 0.05, 0.14, 0.06, 0.24, -0.06),
        box(0x6fb4d8, 0.66, 0.015, 0.09, 0.06, 0.29, -0.06),
        box(DARK_WOOD, 0.05, 0.26, 0.05, -0.24, 0, -0.06),
        box(DARK_WOOD, 0.05, 0.26, 0.05, 0.36, 0, -0.06),
      );
      height = 0.45;
      break;
    case B.tatara:
      p.push(
        box(STONE, 1.6, 0.14, 1.3, 0, 0, -0.25),
        box(CLAY, 0.9, 0.62, 0.6, -0.1, 0.14, -0.25),
        box(0xff8a2a, 0.5, 0.12, 0.04, -0.1, 0.24, 0.06),
        drum(CLAY, 0.16, 0.24, 1.1, 0.55, 0.14, -0.5),
        drum(SOOT, 0.19, 0.19, 0.14, 0.55, 1.18, -0.5),
      );
      posts(p, 1.4, 1.0, 1.0, DARK_WOOD, -0.1, -0.25);
      p.push(gable(roof, 1.2, 0.3, 1.1, -0.2, 1.0, -0.25));
      flag(p, seat, 0.84, 0.4);
      smokeAt(0.55, 1.4, -0.5);
      height = 1.45;
      break;
    case B.smithy:
      house(p, 0.62, 0.4, 0.36, roof, -0.08, -0.24, WOOD);
      p.push(
        box(STONE, 0.17, 0.8, 0.17, 0.28, 0, -0.3),
        box(SOOT, 0.2, 0.09, 0.2, 0.28, 0.76, -0.3),
        box(0x33373d, 0.2, 0.08, 0.1, 0.3, 0.1, 0.08),
        box(0x33373d, 0.09, 0.1, 0.08, 0.3, 0, 0.08),
      );
      smokeAt(0.28, 0.92, -0.3);
      height = 0.9;
      break;
    case B.granary:
      posts(p, 1.4, 1.0, 0.34, DARK_WOOD, 0, -0.25);
      p.push(box(DARK_WOOD, 1.65, 0.08, 1.25, 0, 0.32, -0.25));
      p.push(
        box(PLASTER, 1.45, 0.6, 1.05, 0, 0.4, -0.25),
        box(DARK_WOOD, 0.3, 0.4, 0.03, 0, 0.4, 0.29),
        gable(roof, 1.75, 0.65, 1.45, 0, 1.0, -0.25),
      );
      flag(p, seat, 0.86, 0.4, 1.5);
      height = 1.65;
      break;
    case B.sakeBrewery:
      height = house(p, 0.52, 0.42, 0.42, roof, -0.16, -0.22);
      for (const z of [-0.3, -0.08]) {
        p.push(
          drum(0xc9a15e, 0.11, 0.1, 0.24, 0.3, 0, z),
          drum(DARK_WOOD, 0.12, 0.12, 0.03, 0.3, 0.06, z),
          drum(DARK_WOOD, 0.12, 0.12, 0.03, 0.3, 0.17, z),
        );
      }
      p.push(lump(0x6f8a4a, 0.09, 0.02, 0.26, 0.04));
      break;
    case B.stable:
      height = house(p, 1.6, 0.8, 0.5, roof, 0, -0.45, WOOD);
      for (const x of [-0.45, 0, 0.45]) {
        p.push(
          box(DARK_WOOD, 0.3, 0.36, 0.04, x, 0, -0.04),
          box(0x8b5e3c, 0.12, 0.14, 0.18, x, 0.22, 0.02),
        );
      }
      p.push(bar(0xe0b93e, 0.12, 0.3, 0.65, 0, 0.18));
      flag(p, seat, -0.86, 0.4);
      break;
    case B.scribeHouse:
      height = house(p, 0.64, 0.44, 0.36, roof, 0, -0.22);
      for (const x of [-0.22, 0.22]) {
        p.push(box(0xf6f1df, 0.17, 0.24, 0.02, x, 0.04, 0.01));
      }
      p.push(bar(0xf6f1df, 0.05, 0.26, 0.2, 0, 0.17));
      break;
    case B.temple: {
      p.push(box(STONE, 1.8, 0.16, 1.5, 0, 0, -0.2));
      let y = 0.16;
      for (let f = 0; f < 3; f++) {
        const w = 1.0 - f * 0.22;
        p.push(
          box(RED, w * 0.7, 0.34, w * 0.6, 0, y, -0.3),
          box(roof, w * 1.4, 0.1, w * 1.15, 0, y + 0.34, -0.3),
        );
        y += 0.44;
      }
      p.push(box(0xd9a441, 0.06, 0.45, 0.06, 0, y, -0.3));
      flag(p, seat, 0.86, 0.45);
      height = y + 0.45;
      break;
    }
    case B.swordsmith:
      house(p, 0.62, 0.4, 0.38, roof, -0.08, -0.24);
      p.push(
        box(STONE, 0.15, 0.82, 0.15, -0.3, 0, -0.34),
        box(0xeef3fa, 0.035, 0.46, 0.02, 0.32, 0.12, 0.06),
        box(0x2b2326, 0.14, 0.04, 0.04, 0.32, 0.14, 0.06),
      );
      smokeAt(-0.3, 0.92, -0.34);
      height = 0.9;
      break;
    case B.powderMill:
      height = house(p, 0.54, 0.4, 0.34, roof, -0.15, -0.24, STONE);
      p.push(
        drum(0x2f2a2a, 0.1, 0.1, 0.2, 0.3, 0, -0.28),
        drum(0xc9362c, 0.105, 0.105, 0.05, 0.3, 0.08, -0.28),
        drum(0x2f2a2a, 0.1, 0.1, 0.2, 0.28, 0, -0.04),
        drum(0xc9362c, 0.105, 0.105, 0.05, 0.28, 0.08, -0.04),
      );
      break;
    case B.harbour:
      height = house(p, 1.3, 0.9, 0.55, roof, -0.5, -0.7, WOOD);
      p.push(box(WOOD, 2.6, 0.08, 0.9, 0, 0.1, 0.35));
      posts(p, 2.4, 0.7, 0.16, DARK_WOOD, 0, 0.35);
      p.push(
        box(DARK_WOOD, 0.08, 1.0, 0.08, 0.8, 0.18, 0.35),
        box(DARK_WOOD, 0.7, 0.06, 0.06, 0.56, 1.1, 0.35),
      );
      flag(p, seat, 1.2, -0.9, 1.6);
      break;
    case B.teaPlantation:
      p.push(box(0x8a7a4a, 1.9, 0.05, 1.9));
      for (let row = 0; row < 5; row++) {
        p.push(bar(0x3f7d34, 0.11, 1.65, 0, 0.0, -0.62 + row * 0.36, 6));
      }
      house(p, 0.4, 0.3, 0.28, roof, -0.7, -0.76, WOOD);
      flag(p, seat, 0.86, -0.84, 0.9);
      height = 0.6;
      break;
    case B.teaHouse:
      posts(p, 0.62, 0.4, 0.14, DARK_WOOD, 0, -0.2);
      p.push(box(WOOD, 0.74, 0.06, 0.56, 0, 0.12, -0.2));
      p.push(
        box(PLASTER, 0.52, 0.28, 0.36, 0, 0.18, -0.24),
        gable(roof, 0.82, 0.3, 0.66, 0, 0.46, -0.22),
        drum(RED, 0.015, 0.015, 0.5, 0.34, 0, 0.12),
        drum(RED, 0, 0.19, 0.08, 0.34, 0.48, 0.12, 10),
      );
      height = 0.78;
      break;
    case B.castleTown:
      for (const [x, z, w] of [
        [-0.8, -0.9, 0.9],
        [0.55, -0.8, 1.1],
        [-0.55, 0.15, 1.1],
        [0.85, 0.25, 0.8],
      ] as const) {
        height = Math.max(height, house(p, w, 0.62, 0.45, roof, x, z));
      }
      flag(p, seat, 1.35, 0.9, 1.5);
      break;
  }
  // A footing, for where the ground falls away under the walls.
  p.push(box(0x6e6455, side * 0.86, 0.6, side * 0.66, 0, -0.62, -side * 0.1));
  // The small houses fly a flag too.
  if (side === 1) flag(p, seat, -0.42, 0.14, 0.78);
  const geometry = merge(p);
  if (side === 1) {
    geometry.scale(1.08, SMALL_RISE, 1.08);
    height *= SMALL_RISE;
    if (chimney) {
      const {x, y, z} = chimney as {x: number; y: number; z: number};
      chimney = {x: x * 1.08, y: y * SMALL_RISE, z: z * 1.08};
    }
  }
  return {geometry, height, chimney};
}

/** Scaffolding round a building an upgrade is going into: poles and two
 * rails, open enough that the building inside still reads. */
export function scaffoldModel(side: number): THREE.BufferGeometry {
  const w = side - 0.08;
  const h = [0, 0.8, 1.05, 1.45][side]!;
  const pole = 0xd3ad6b;
  const p: Parts = [];
  posts(p, w, w, h, pole);
  for (const half of [-w / 2, w / 2]) {
    posts(p, side > 1 ? w / 3 : 0, 0, h, pole, 0, half);
    for (const y of [h * 0.5, h - 0.04]) {
      p.push(
        box(pole, w, 0.035, 0.035, 0, y, half),
        box(pole, 0.035, 0.035, w, half, y, 0),
      );
    }
  }
  return merge(p);
}

/** A site: a pad of earth, a frame of posts and beams, and walls as high as
 * the work has got. */
export function siteModel(
  type: BuildingTypeId,
  seat: number,
  build01: number,
): Model {
  const side = buildingDef(type).size;
  const w = side * 0.8;
  const d = side * 0.66;
  const z = -side * 0.09;
  const h = [0, 0.55, 0.8, 1.2][side]!;
  const p: Parts = [box(0x9a7f55, side * 0.96, 0.04, side * 0.96)];
  posts(p, w, d, h, 0xc99f62, 0, z);
  for (const dz of [-d / 2, d / 2]) {
    p.push(box(0xc99f62, w, 0.05, 0.05, 0, h - 0.05, z + dz));
  }
  for (const dx of [-w / 2, w / 2]) {
    p.push(box(0xc99f62, 0.05, 0.05, d, dx, h - 0.05, z));
  }
  if (build01 > 0) {
    p.push(
      box(
        PLASTER,
        w * 0.94,
        Math.max(0.05, h * 0.9 * build01),
        d * 0.94,
        0,
        0,
        z,
      ),
    );
  }
  flag(p, seat, -side * 0.45, side * 0.1, h + 0.35);
  return {geometry: merge(p), height: h + 0.1, chimney: null};
}
