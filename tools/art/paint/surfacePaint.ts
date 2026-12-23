/**
 * The painted village surfaces approved on the `japan` branch
 * (src/render/buildingPaint.ts there): straw, grain, boards and mortar.
 * Here each is painted straight over a color and used as a plain map.
 */
import * as THREE from 'three';
import {Painting, pick, random, rgb} from '../../../src/render/paintKit.ts';

const PIXELS = 256;
type Paint = (art: Painting, next: () => number) => void;

const at = (next: () => number): [number, number] => [
  next() * PIXELS,
  next() * PIXELS,
];

function mottle(
  art: Painting,
  next: () => number,
  count: number,
  tones: number[],
  radius: number,
  alpha: number,
): void {
  const colors = tones.map(rgb);
  for (let i = 0; i < count; i++) {
    art.blot(...at(next), 3 + next() ** 2 * radius, pick(next, colors), alpha);
  }
}

function speckle(
  art: Painting,
  next: () => number,
  count: number,
  tones: number[],
): void {
  const colors = tones.map(rgb);
  for (let i = 0; i < count; i++) {
    art.disc(...at(next), 0.6 + next(), 0.6 + next(), pick(next, colors), 0.75);
  }
}

/** Straw lying down the slope (along v), in overlapping courses. */
const thatch: Paint = (art, next) => {
  const dark = [0x3b2710, 0x4e3517, 0x2a1b0a].map(rgb);
  const light = [0xb89152, 0xd2ae6c, 0x92703a, 0xe6c888].map(rgb);
  mottle(art, next, 90, [0x4a3216, 0xa8844a], 30, 0.45);
  const strands = (count: number, from: number, deep: number): void => {
    for (let i = 0; i < count; i++) {
      const x = next() * PIXELS;
      const y = from + next() * deep;
      const long = 12 + next() * 34;
      const slant = (next() - 0.5) * 9;
      art.blade(
        x,
        y,
        x + slant,
        y + long,
        1.1,
        2.6,
        pick(next, light),
        pick(next, dark),
        0.85,
        (next() - 0.5) * 6,
      );
    }
  };
  strands(1500, 0, PIXELS);
  // Each course ends in a ragged lip over the shadow it throws.
  const course = PIXELS / 3;
  for (let row = 0; row < 3; row++) {
    const y = row * course;
    for (let x = 0; x < PIXELS; x += 4) {
      art.blot(x, y - 5 + next() * 4, 9, rgb(0x140c04), 0.5);
    }
    for (let i = 0; i < 190; i++) {
      const x = next() * PIXELS;
      const long = 7 + next() * 17;
      art.blade(
        x,
        y + 3 + next() * 7,
        x + (next() - 0.5) * 7,
        y + 5 + long,
        1,
        2.4,
        pick(next, light),
        pick(next, light),
        0.95,
      );
    }
  }
};

const timber: Paint = (art, next) => {
  mottle(art, next, 70, [0x4a2f18, 0x9a7048], 40, 0.4);
  const tones = [0x2c1a0c, 0x442913, 0x9c744a, 0xb48c5c, 0x5a3a20].map(rgb);
  for (let i = 0; i < 520; i++) {
    const [x, y] = at(next);
    const long = 24 + next() * 90;
    art.blade(
      x,
      y,
      x + long,
      y + (next() - 0.5) * 5,
      0.8 + next() * 2.2,
      0.6,
      pick(next, tones),
      pick(next, tones),
      0.7,
      (next() - 0.5) * 7,
    );
  }
  for (let i = 0; i < 7; i++) {
    const [x, y] = at(next);
    art.disc(x, y, 7 + next() * 7, 3 + next() * 2, rgb(0x2a180a), 0.85);
    art.disc(x, y, 3, 1.5, rgb(0x120a04));
  }
};

const planks: Paint = (art, next) => {
  timber(art, next);
  const board = PIXELS / 6;
  for (let i = 0; i < 6; i++) {
    const y = i * board;
    // Each board its own shade, with a lit edge beside the dark gap.
    const shade = next() < 0.5 ? rgb(0x2a1808) : rgb(0xc29a68);
    for (let x = 0; x < PIXELS; x += 3) {
      art.blot(x, y + board / 2, board * 0.5, shade, 0.07);
    }
    art.blade(
      0,
      y + 1,
      PIXELS,
      y + 1,
      5,
      5,
      rgb(0x0e0703),
      rgb(0x0e0703),
      0.95,
    );
    art.blade(
      0,
      y + 5.5,
      PIXELS,
      y + 5.5,
      2,
      2,
      rgb(0xc8a272),
      rgb(0xc8a272),
      0.7,
    );
    const joint = next() * PIXELS;
    art.blade(
      joint,
      y + 3,
      joint,
      y + board - 1,
      3,
      3,
      rgb(0x140b04),
      rgb(0x140b04),
      0.85,
    );
    for (const dx of [-9, 9])
      art.disc(joint + dx, y + board * 0.5, 2.4, 2.4, rgb(0x1a120a));
  }
};

const plaster: Paint = (art, next) => {
  mottle(art, next, 150, [0x9c8a64, 0xe4d8b8, 0x7d6c4a], 42, 0.3);
  speckle(art, next, 1600, [0x6e5e40, 0xf0e6cc, 0x948260]);
  for (let i = 0; i < 16; i++) {
    let [x, y] = at(next);
    let heading = next() * Math.PI * 2;
    for (let k = 0; k < 5; k++) {
      heading += (next() - 0.5) * 1.4;
      const nx = x + Math.cos(heading) * 11;
      const ny = y + Math.sin(heading) * 11;
      art.blade(x, y, nx, ny, 1.4, 1, rgb(0x4c3e28), rgb(0x4c3e28), 0.6);
      x = nx;
      y = ny;
    }
  }
};

const PAINTS = {thatch, timber, planks, plaster};

export type PaintName = keyof typeof PAINTS;

/** A painting over `base`, as a repeating color map. */
export function paintedMap(
  paint: PaintName,
  base: number,
  seed = 1,
): THREE.DataTexture {
  const art = new Painting(PIXELS, {base: rgb(base), wraps: true});
  PAINTS[paint](art, random(seed));
  return art.texture();
}

/** A painting as detail to multiply over a color already there. */
export function paintedDetail(
  paint: PaintName,
  base: number,
  seed = 1,
): THREE.DataTexture {
  const art = new Painting(PIXELS, {base: rgb(base), wraps: true});
  PAINTS[paint](art, random(seed));
  return art.detail();
}
