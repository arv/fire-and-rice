/**
 * What blows, hooves and builders throw into the air: chips and sparks
 * (flecks.ts) and dust (dust.ts). The layers that draw people and buildings
 * say what happened and where; what flies, and how much of it, is decided
 * here. All of it is drawing: the sim hears of none, and only what the viewer
 * is shown throws anything, so that nothing in the fog is given away.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {hash2, lerp, smoothstep} from '../../shared/math.ts';
import type {Fog} from '../fog.ts';
import {Dust, type BurstStyle} from './dust.ts';
import {Flecks} from './flecks.ts';

type Tone = readonly [number, number, number];
type Range = readonly [number, number];

/** What a blow throws off. */
export type Spray =
  | 'wood'
  | 'stone'
  | 'sand'
  | 'earth'
  | 'sawdust'
  | 'anvil'
  | 'blade'
  | 'powder'
  | 'steel'
  | 'cloth'
  | 'splinters';

/** In metres and seconds; a range is from the least to the most. */
interface FleckLook {
  /** How many, and the colours they are picked from. */
  count: number;
  tones: readonly Tone[];
  size: Range;
  /** How fast they go up, and how fast back at whoever struck, spreading to
   * either side by up to `wide`. */
  up: Range;
  back: Range;
  wide: number;
  life: Range;
  spark?: boolean;
}

interface DustLook {
  puffs: number;
  tone: Tone;
  thick: number;
  size: number;
}

interface Look {
  flecks?: FleckLook;
  dust?: DustLook;
}

const WOOD: readonly Tone[] = [
  [0.72, 0.5, 0.27],
  [0.6, 0.38, 0.19],
  [0.26, 0.16, 0.09],
];
const STONE: readonly Tone[] = [
  [0.5, 0.49, 0.46],
  [0.34, 0.33, 0.32],
];
const EARTH: readonly Tone[] = [
  [0.2, 0.13, 0.075],
  [0.13, 0.085, 0.05],
];
/** Light, not colour: over 1, the middle of a spark burns out to yellow. */
const HOT: readonly Tone[] = [
  [1.6, 0.45, 0.06],
  [1.3, 0.3, 0.03],
];
const FLINT: readonly Tone[] = [
  [1.7, 0.65, 0.13],
  [1.4, 0.42, 0.06],
];

const SPRAYS: Readonly<Record<Spray, Look>> = {
  wood: {
    flecks: {
      count: 6,
      tones: WOOD,
      size: [0.03, 0.07],
      up: [1.2, 2.8],
      back: [0.3, 1.6],
      wide: 1.4,
      life: [1.2, 2.2],
    },
  },
  stone: {
    flecks: {
      count: 6,
      tones: STONE,
      size: [0.025, 0.06],
      up: [1, 2.6],
      back: [0.3, 1.8],
      wide: 1.6,
      life: [1, 2],
    },
    dust: {puffs: 2, tone: [0.5, 0.48, 0.44], thick: 0.5, size: 0.14},
  },
  sand: {
    flecks: {
      count: 7,
      tones: [
        [0.06, 0.055, 0.055],
        [0.16, 0.08, 0.045],
      ],
      size: [0.02, 0.04],
      up: [0.8, 1.8],
      back: [-0.5, 0.6],
      wide: 0.8,
      life: [0.7, 1.3],
    },
  },
  earth: {
    flecks: {
      count: 5,
      tones: EARTH,
      size: [0.025, 0.045],
      up: [0.6, 1.4],
      back: [-0.4, 0.5],
      wide: 0.6,
      life: [0.8, 1.5],
    },
  },
  sawdust: {
    flecks: {
      count: 3,
      tones: WOOD.slice(0, 2),
      size: [0.02, 0.045],
      up: [0.8, 2],
      back: [-0.6, 0.8],
      wide: 1,
      life: [0.8, 1.6],
    },
    dust: {puffs: 1, tone: [0.68, 0.55, 0.36], thick: 0.4, size: 0.1},
  },
  anvil: {
    flecks: {
      count: 14,
      tones: HOT,
      size: [0.03, 0.07],
      up: [0.6, 3],
      back: [-1.6, 1.6],
      wide: 2.4,
      life: [0.25, 0.7],
      spark: true,
    },
  },
  blade: {
    flecks: {
      count: 5,
      tones: HOT,
      size: [0.025, 0.05],
      up: [0.4, 1.8],
      back: [-1, 1],
      wide: 1.4,
      life: [0.2, 0.45],
      spark: true,
    },
  },
  powder: {
    dust: {puffs: 2, tone: [0.07, 0.07, 0.075], thick: 0.6, size: 0.14},
  },
  steel: {
    flecks: {
      count: 8,
      tones: FLINT,
      size: [0.035, 0.08],
      up: [0.4, 2.6],
      back: [0.2, 2.4],
      wide: 2,
      life: [0.18, 0.45],
      spark: true,
    },
    dust: {puffs: 2, tone: [0.52, 0.45, 0.35], thick: 0.4, size: 0.18},
  },
  cloth: {
    dust: {puffs: 2, tone: [0.55, 0.48, 0.38], thick: 0.5, size: 0.16},
  },
  splinters: {
    flecks: {
      count: 7,
      tones: WOOD,
      size: [0.03, 0.09],
      up: [0.8, 2.6],
      back: [0.4, 2],
      wide: 1.6,
      life: [1, 2],
    },
    dust: {puffs: 2, tone: [0.55, 0.47, 0.35], thick: 0.5, size: 0.18},
  },
};

const DUST: Tone = [0.56, 0.45, 0.31];
const SNOW: Tone = [0.86, 0.9, 0.97];
const MUD: readonly Tone[] = [
  [0.11, 0.075, 0.045],
  [0.07, 0.05, 0.03],
];
/** How much of a dry step's dust turf still gives. */
const TURF = 0.12;

/** How much bigger than life a fleck is drawn: true to size it is lost from
 * the game's camera, as an arrow is (peopleLayer.ts). */
const SEEN = 1.8;

const tiles = (metres: number): number => metres / METRES_PER_TILE;

export class Effects {
  readonly group = new THREE.Group();
  #dust: Dust;
  #flecks: Flecks;
  /** Thrown so far: what makes each unlike the last. */
  #n = 0;
  #snow = 0;
  #wet = 0;

  /** `puff` is the smoke's painted puffs, which stay the smoke's. */
  constructor(fog: Fog, puff: THREE.Texture) {
    this.#dust = new Dust(fog, puff);
    this.#flecks = new Flecks(fog);
    this.group.add(this.#dust.mesh, this.#flecks.mesh);
  }

  /** The game's clock. What is thrown before the next is thrown now. */
  time(nowMs: number): void {
    this.#dust.time(nowMs / 1000);
    this.#flecks.time(nowMs / 1000);
  }

  /** The ground's weather, 0..1: snow lying, and how wet it is. */
  setWeather({snow, wet}: {snow: number; wet: number}): void {
    this.#snow = smoothstep(0.25, 0.6, snow);
    this.#wet = smoothstep(0.1, 0.6, wet);
  }

  /** A blow landing at (x, y, z), over ground at `floor`, struck by one
   * facing `heading`: what it throws comes back at them. */
  spray(
    kind: Spray,
    x: number,
    y: number,
    z: number,
    heading: number,
    floor: number,
  ): void {
    const {flecks, dust} = SPRAYS[kind];
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    for (let i = 0; flecks && i < flecks.count; i++) {
      const r = this.#random();
      const back = tiles(lerp(...flecks.back, r(1)));
      const side = tiles(flecks.wide * (r(2) * 2 - 1));
      this.#flecks.throw({
        x,
        y,
        z,
        goX: fx * back + fz * side,
        goY: tiles(lerp(...flecks.up, r(3))),
        goZ: fz * back - fx * side,
        life: lerp(...flecks.life, r(4)),
        size: tiles(lerp(...flecks.size, r(5))) * SEEN,
        floor,
        seed: r(6),
        tone: flecks.tones[Math.floor(r(7) * flecks.tones.length)]!,
        spark: flecks.spark === true,
      });
    }
    for (let i = 0; dust && i < dust.puffs; i++) {
      const r = this.#random();
      this.#dust.puff({
        x,
        y,
        z,
        outX: tiles(fx * 0.3 + (r(1) - 0.5) * 0.5),
        outZ: tiles(fz * 0.3 + (r(2) - 0.5) * 0.5),
        rise: tiles(0.15 + 0.3 * r(3)),
        life: 0.6 + 0.5 * r(4),
        size: tiles(dust.size * (0.7 + 0.6 * r(5))),
        swell: tiles(dust.size * 2.5),
        thick: dust.thick,
        seed: r(6),
        tone: dust.tone,
      });
    }
  }

  /**
   * A foot or a hoof coming down at (x, y, z), going `heading`, as hard as
   * `force` (0..1) on ground as bare as `earth` (0..1): dust off dry earth,
   * a little off turf, snow where it lies, and mud where it is wet.
   */
  kick(
    x: number,
    y: number,
    z: number,
    heading: number,
    force: number,
    earth: number,
  ): void {
    const r = this.#random();
    const bare = TURF + (1 - TURF) * earth;
    const mud = this.#wet * bare * (1 - this.#snow);
    const powder = Math.max(this.#snow, bare * (1 - this.#wet));
    const bx = -Math.sin(heading);
    const bz = -Math.cos(heading);
    // Not every foot raises any: the lighter, the fewer.
    if (r(1) < lerp(0.3, 1, force) && powder > 0.05) {
      const size = tiles(0.14 + 0.2 * force);
      this.#dust.puff({
        x,
        y: y + size * 0.5,
        z,
        outX: tiles(bx * 0.5 * force + (r(2) - 0.5) * 0.3),
        outZ: tiles(bz * 0.5 * force + (r(3) - 0.5) * 0.3),
        rise: tiles(0.12 + 0.4 * force * r(4)),
        life: 0.7 + 0.8 * force * r(5) + 0.2,
        size,
        swell: tiles(0.35 + 0.9 * force),
        thick: (0.18 + 0.2 * force) * powder,
        seed: r(6),
        tone: this.#snow > 0.5 ? SNOW : DUST,
      });
    }
    const thrown = Math.max(mud, this.#snow) * (1 + 3 * force);
    for (let i = 0; i + r(7) < thrown; i++) {
      const q = this.#random();
      const back = tiles((0.3 + 1.6 * q(1)) * lerp(0.4, 1, force));
      const side = tiles((q(2) - 0.5) * 1.2);
      this.#flecks.throw({
        x,
        y,
        z,
        goX: bx * back + bz * side,
        goY: tiles(lerp(0.6, 2.2, q(3)) * lerp(0.6, 1, force)),
        goZ: bz * back - bx * side,
        life: 0.5 + 0.5 * q(4),
        size: tiles(lerp(0.02, 0.05, q(5))) * SEEN,
        floor: y,
        seed: q(6),
        tone: this.#snow > 0.5 ? SNOW : MUD[q(7) < 0.5 ? 0 : 1]!,
        spark: false,
      });
    }
  }

  /** A building's cloud, `side` tiles across round (x, z), its feet at `y`:
   * as it comes down, or is finished. */
  burst(
    x: number,
    y: number,
    z: number,
    side: number,
    style: BurstStyle,
    seed: number,
  ): void {
    this.#dust.burst(x, y, z, side, style, seed);
  }

  dispose(): void {
    this.#dust.dispose();
    this.#flecks.dispose();
  }

  #random(): (k: number) => number {
    const n = this.#n++;
    return k => hash2(n, k);
  }
}
