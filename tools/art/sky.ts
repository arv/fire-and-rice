/**
 * Bakes the sky's two pictures (src/render/sky/) from a photographed one:
 *
 *   node --experimental-strip-types tools/art/sky.ts [the .hdr, if at hand]
 *
 * `strip.webp` is what the menu's village stands before. `dome.webp` is what
 * water mirrors: the upper half of the sky as a map, straight up in the middle,
 * the horizon a circle touching its sides, north up and east right. It is
 * stereographic, so a shader finds a direction in it with one division and it
 * has no seam. It goes on a little under the horizon, into the corners.
 *
 * Both are divided by the dome's mean colour. The scene's own light says what
 * colour the sky is on the whole, and so follows the winter and the rain; the
 * pictures say only how it differs from place to place.
 */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FloatType} from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {SUN_FROM} from '../../src/render/palette.ts';
import {
  SKY_PEAK,
  STRIP_HIGH,
  STRIP_SHRINK,
  STRIP_WIDE,
} from '../../src/render/sky/shape.ts';

/** Kloppenheim 06 (Pure Sky), by Greg Zaal and Jarod Guest: CC0. */
const SOURCE =
  'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/kloppenheim_06_puresky_4k.hdr';
const SHA256 =
  '1bebd7cbbfb5c48a642f03d93bffbabb2c42d0b109061f37a72259d1cbdb3053';
const DOME = 256;
const CHROME =
  process.env.CHROME_PATH ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = join(import.meta.dirname, '../../src/render/sky');

type Rgb = [number, number, number];

/** A panorama: its rows go down from straight up, its columns to the right. */
interface Panorama {
  width: number;
  height: number;
  /** Four floats a pixel. */
  data: Float32Array;
}

async function source(): Promise<Panorama> {
  const given = process.argv[2];
  let bytes: Uint8Array<ArrayBuffer>;
  if (given) {
    bytes = new Uint8Array(readFileSync(given));
  } else {
    const response = await fetch(SOURCE);
    if (!response.ok) throw new Error(`${SOURCE}: ${response.status}`);
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sum !== SHA256) throw new Error(`Not the sky this was made for: ${sum}`);
  const {width, height, data} = new HDRLoader()
    .setDataType(FloatType)
    .parse(bytes.buffer);
  if (!width || !height) throw new Error('The sky has no size.');
  return {width, height, data: data as Float32Array};
}

/** The panorama `by` times smaller each way, each pixel the mean of those it
 * stands for. */
function shrunk(from: Panorama, by: number): Panorama {
  const width = from.width / by;
  const height = from.height / by;
  const data = new Float32Array(width * height * 4);
  for (let y = 0; y < from.height; y++) {
    for (let x = 0; x < from.width; x++) {
      const to = (Math.floor(y / by) * width + Math.floor(x / by)) * 4;
      const at = (y * from.width + x) * 4;
      for (let c = 0; c < 3; c++) data[to + c]! += from.data[at + c]! / by ** 2;
    }
  }
  return {width, height, data};
}

/** The panorama's column its sun is in, as a share of the way across. */
function sunAcross({width, height, data}: Panorama): number {
  let brightest = 0;
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 1]! > data[brightest * 4 + 1]!) brightest = i;
  }
  return ((brightest % width) + 0.5) / width;
}

/** Reads a panorama in the scene's directions: `bearing` clockwise from north,
 * `up` from the horizon, both in radians. */
function looking(sky: Panorama, sun: number) {
  const {width, height, data} = sky;
  const turn = sun - Math.atan2(SUN_FROM.x, -SUN_FROM.z) / (2 * Math.PI);
  return (bearing: number, up: number): Rgb => {
    const x = (bearing / (2 * Math.PI) + turn + 2) * width - 0.5;
    const y = Math.min(
      Math.max((0.5 - up / Math.PI) * height - 0.5, 0),
      height - 1.001,
    );
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - x0, y - y0];
    const at = (dx: number, dy: number, c: number): number =>
      data[((y0 + dy) * width + ((x0 + dx) % width)) * 4 + c]!;
    return [0, 1, 2].map(
      c =>
        (at(0, 0, c) * (1 - fx) + at(1, 0, c) * fx) * (1 - fy) +
        (at(0, 1, c) * (1 - fx) + at(1, 1, c) * fx) * fy,
    ) as Rgb;
  };
}

/** The mean colour of the sky over the horizon, by how much of it each row
 * covers. */
function meanOf({width, height, data}: Panorama): Rgb {
  const mean: Rgb = [0, 0, 0];
  let whole = 0;
  for (let y = 0; y < height / 2; y++) {
    const share = Math.sin(((y + 0.5) / height) * Math.PI);
    whole += share * width;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        mean[c]! += data[(y * width + x) * 4 + c]! * share;
      }
    }
  }
  return mean.map(m => m / whole) as Rgb;
}

/** A picture of `colour` at each pixel, as the bytes of a canvas. */
function painted(
  width: number,
  height: number,
  mean: Rgb,
  colour: (x: number, y: number) => Rgb,
): Buffer {
  const out = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = colour(x + 0.5, y + 0.5);
      for (let c = 0; c < 3; c++) {
        const v = Math.min(rgb[c]! / mean[c]! / SKY_PEAK, 1);
        const srgb =
          v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
        out[(y * width + x) * 4 + c] = Math.round(srgb * 255);
      }
    }
  }
  return out;
}

/** Writes a picture as WebP, which Chrome knows how to make. */
function write(name: string, width: number, height: number, rgba: Buffer) {
  const dir = mkdtempSync(join(tmpdir(), 'sky-'));
  try {
    const page = join(dir, 'page.html');
    writeFileSync(
      page,
      `<body><script>
const bytes = Uint8ClampedArray.from(atob('${rgba.toString('base64')}'), c => c.charCodeAt(0));
const drawn = Object.assign(document.createElement('canvas'), {width: ${width}, height: ${height}});
drawn.getContext('2d').putImageData(new ImageData(bytes, ${width}, ${height}), 0, 0);
document.body.textContent = drawn.toDataURL('image/webp', 0.9);
</script>`,
    );
    const dom = execFileSync(
      CHROME,
      [
        '--headless',
        '--no-sandbox',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--dump-dom',
        pathToFileURL(page).href,
      ],
      {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    const webp = /data:image\/webp;base64,([^<]+)/.exec(dom)?.[1];
    if (!webp) throw new Error(`Chrome made no picture of ${name}.`);
    const file = Buffer.from(webp, 'base64');
    writeFileSync(join(OUT, name), file);
    console.log(`${name}: ${width}x${height}, ${file.length} bytes`);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

const sky = await source();
const sun = sunAcross(sky);
// A dome's pixel is as wide as eight of the source's.
const soft = shrunk(sky, 8);
const mean = meanOf(soft);

const inFull = looking(sky, sun);
// As many pixels as the source has for it.
const perRadian = (sky.width / (2 * Math.PI)) * STRIP_SHRINK;
const wide = Math.round(STRIP_WIDE * perRadian);
const high = Math.round(STRIP_HIGH * perRadian);
write(
  'strip.webp',
  wide,
  high,
  painted(wide, high, mean, (x, y) =>
    inFull(
      (x / wide - 0.5) * STRIP_WIDE * STRIP_SHRINK,
      (1 - y / high) * STRIP_HIGH * STRIP_SHRINK,
    ),
  ),
);

const inSoft = looking(soft, sun);
write(
  'dome.webp',
  DOME,
  DOME,
  painted(DOME, DOME, mean, (x, y) => {
    const east = (x / DOME) * 2 - 1;
    const north = 1 - (y / DOME) * 2;
    const out = Math.hypot(east, north);
    return inSoft(
      Math.atan2(east, north),
      // The horizon's own colour carries on under it.
      Math.max(Math.PI / 2 - 2 * Math.atan(out), 0),
    );
  }),
);
