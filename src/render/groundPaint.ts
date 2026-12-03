/**
 * The three paintings of the ground (groundTexture.ts lays them): grass,
 * soil and stone. They need nothing but paint, so that a worker can make them
 * (groundWorker.ts).
 */
import {Painting, pick, random, rgb} from './paintKit.ts';

const GROUND_PIXELS = 1024;
const STONE_PIXELS = 512;

function paintGrass(): Painting {
  const next = random(0x9a55);
  const size = GROUND_PIXELS;
  const art = new Painting(size, {base: rgb(0x3d5624), wraps: true});
  const at = (): [number, number] => [next() * size, next() * size];
  // Broad unevenness under the blades.
  for (let i = 0; i < 170; i++) {
    const dark = next() < 0.55;
    art.blot(...at(), 24 + next() * 80, rgb(dark ? 0x1f3014 : 0x5c742a), 0.34);
  }
  const roots = [0x1a290f, 0x263a16, 0x31481a].map(rgb);
  const tips = [0x57752a, 0x66852e, 0x7c963a, 0x4a6a28].map(rgb);
  const dry = rgb(0x948a44);
  const blade = (x: number, y: number, long: number, lean: number): void => {
    art.blade(
      x,
      y,
      x + Math.sin(lean) * long,
      y + Math.cos(lean) * long,
      2.4 + next() * 1.4,
      0.6,
      pick(next, roots),
      next() < 0.035 ? dry : pick(next, tips),
      0.95,
      (next() - 0.5) * long * 0.4,
    );
  };
  for (let i = 0; i < 17000; i++) {
    blade(...at(), 9 + next() * 15, (next() - 0.5) * 2.2);
  }
  // Tussocks: a knot of longer blades over its own shadow.
  for (let i = 0; i < 380; i++) {
    const [x, y] = at();
    art.blot(x, y - 3, 12 + next() * 12, rgb(0x0f1a08), 0.5);
    const lean = (next() - 0.5) * 0.9;
    const blades = 7 + ((next() * 8) | 0);
    for (let k = 0; k < blades; k++) {
      blade(
        x + (next() - 0.5) * 14,
        y + (next() - 0.5) * 6,
        18 + next() * 22,
        lean + (next() - 0.5) * 1.5,
      );
    }
  }
  for (let i = 0; i < 1400; i++) {
    const light = next() < 0.4;
    art.disc(
      ...at(),
      1 + next(),
      1 + next(),
      rgb(light ? 0x97a94c : 0x101c08),
      0.8,
    );
  }
  return art;
}

function paintSoil(): Painting {
  const next = random(0x5011);
  const size = GROUND_PIXELS;
  const art = new Painting(size, {base: rgb(0x5c4527), wraps: true});
  const at = (): [number, number] => [next() * size, next() * size];
  for (let i = 0; i < 900; i++) {
    const tone = pick(next, [0x3a2915, 0x453118, 0x785a34, 0x6b4d2a].map(rgb));
    art.blot(...at(), 6 + next() ** 2 * 70, tone, 0.45);
  }
  // Cracks that wander a little way and give up.
  for (let i = 0; i < 90; i++) {
    let [x, y] = at();
    let heading = next() * Math.PI * 2;
    for (let k = 0; k < 7; k++) {
      heading += (next() - 0.5) * 1.3;
      const nx = x + Math.cos(heading) * 16;
      const ny = y + Math.sin(heading) * 16;
      art.blade(
        x,
        y,
        nx,
        ny,
        2.2 - k * 0.25,
        1.9 - k * 0.25,
        rgb(0x241709),
        rgb(0x241709),
        0.65,
      );
      x = nx;
      y = ny;
    }
  }
  for (let i = 0; i < 7000; i++) {
    const tone = pick(next, [0x2a1d0e, 0x7a5f3b, 0x4a3820, 0x82694a].map(rgb));
    art.disc(...at(), 1 + next() * 1.6, 1 + next() * 1.4, tone, 0.8);
  }
  // Stones, each throwing a shadow and catching the light on top.
  for (let i = 0; i < 360; i++) {
    const [x, y] = at();
    const r = 2.5 + next() ** 3 * 10;
    const stone = pick(next, [0x6c5e47, 0x57492f, 0x77674a, 0x493c28].map(rgb));
    art.disc(
      x + r * 0.35,
      y - r * 0.45,
      r * 1.15,
      r * 0.85,
      rgb(0x1c1308),
      0.6,
    );
    art.disc(x, y, r, r * 0.74, stone);
    art.disc(
      x - r * 0.25,
      y + r * 0.22,
      r * 0.55,
      r * 0.34,
      rgb(0x8e7b58),
      0.55,
    );
  }
  // Dead grass lying on it.
  for (let i = 0; i < 1500; i++) {
    const [x, y] = at();
    const lean = (next() - 0.5) * 3;
    const long = 7 + next() * 16;
    art.blade(
      x,
      y,
      x + Math.sin(lean) * long,
      y + Math.cos(lean) * long,
      1.7,
      0.5,
      rgb(0x6a5a28),
      pick(next, [0xa58e48, 0x877838, 0x54682a].map(rgb)),
      0.85,
    );
  }
  return art;
}

function paintStone(): Painting {
  const next = random(0x570e);
  const size = STONE_PIXELS;
  const art = new Painting(size, {base: rgb(0x77766a), wraps: true});
  const at = (): [number, number] => [next() * size, next() * size];
  for (let i = 0; i < 420; i++) {
    const tone = pick(next, [0x45453c, 0x56554a, 0x98968a, 0x847d68].map(rgb));
    art.blot(...at(), 5 + next() ** 2 * 54, tone, 0.55);
  }
  // Weathered unevenness, small and large; no cracks, which on a hillside
  // read as twigs lying on it.
  for (let i = 0; i < 700; i++) {
    const tone = pick(next, [0x6a695d, 0x8c8a7c, 0x5a594d].map(rgb));
    art.blot(...at(), 3 + next() ** 2 * 22, tone, 0.35);
  }
  // Broad, soft variation: pale and dark weathering over a wide reach.
  for (let i = 0; i < 160; i++) {
    const tone = pick(next, [0x62615a, 0xa4a295, 0x77766a].map(rgb));
    art.blot(...at(), 30 + next() * 70, tone, 0.4);
  }
  // A few fine specks, gathered in clusters rather than strewn evenly.
  for (let i = 0; i < 26; i++) {
    const [cx, cy] = at();
    for (let k = 0; k < 14; k++) {
      const tone = pick(next, [0x4a4a42, 0xb8b6a8].map(rgb));
      art.disc(
        cx + (next() - 0.5) * 40,
        cy + (next() - 0.5) * 40,
        0.8 + next() * 1.2,
        0.8 + next() * 1.0,
        tone,
        0.4,
      );
    }
  }
  return art;
}

export const PAINTINGS = {
  grass: paintGrass,
  stone: paintStone,
  soil: paintSoil,
};

export type GroundName = keyof typeof PAINTINGS;
