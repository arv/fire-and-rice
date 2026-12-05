import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {expect, it} from 'vitest';
import {parseUiArt, type UiPicture} from './uiArt';

/**
 * The interface's cuts of the art (tools/art/cutUi.py, synty/ui/ui.bin) and
 * the style sheets that wear them, held to each other, and the paper to the
 * rule that its inks keep 4.5:1 (docs/rebuild/hud.md).
 */

const root = join(import.meta.dirname, '../..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

const pictures = new Map<string, UiPicture>(
  parseUiArt(
    new Uint8Array(inflateSync(readFileSync(join(root, 'synty/ui/ui.bin')))),
  ).map(picture => [picture.name, picture]),
);

type Rgb = readonly [number, number, number];

/** WCAG's relative luminance of an sRGB colour. */
function luminance([r, g, b]: Rgb): number {
  const linear = (c: number): number =>
    c <= 10 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light! + 0.05) / (dark! + 0.05);
}

/** `over`, `share` of it, on `under`. */
const mix = (over: Rgb, share: number, under: Rgb): Rgb =>
  [0, 1, 2].map(i => over[i]! * share + under[i]! * (1 - share)) as [
    number,
    number,
    number,
  ];

const theme = read('src/ui/theme.css');

function token(name: string): Rgb {
  const hex = new RegExp(`--${name}: #([0-9a-f]{6});`).exec(theme)?.[1];
  if (!hex) throw new Error(`no --${name} in theme.css`);
  const n = parseInt(hex, 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

const INKS = ['ink', 'faint', 'warn', 'danger', 'good'].map(
  name => [name, token(`paper-${name}`)] as const,
);

/** The least contrast any ink on paper has with any pixel of `picture`, once
 * `ground` has said what that pixel looks like on the page. */
function leastContrast(
  picture: UiPicture,
  ground: (pixel: Rgb) => Rgb,
): number {
  let least = Infinity;
  const {pixels} = picture;
  for (let i = 0; i < pixels.length; i += 4) {
    const seen = ground([pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]);
    for (const [, ink] of INKS) least = Math.min(least, contrast(seen, ink));
  }
  return least;
}

it('cuts every picture a style sheet wears, and no other', () => {
  const worn = new Set<string>();
  for (const folder of ['src/ui', 'src/editor']) {
    for (const file of readdirSync(join(root, folder))) {
      if (!file.endsWith('.css')) continue;
      for (const [, name] of read(`${folder}/${file}`).matchAll(
        /var\(--art-([a-z]+)/g,
      )) {
        worn.add(name!);
      }
    }
  }
  expect([...worn].sort()).toEqual([...pictures.keys()].sort());
});

it('keeps every ink on the paper legible, creases and all', () => {
  // The paper rule darkens the sheet most at its foot, by this much.
  const foot: Rgb = [120, 85, 30];
  expect(theme).toContain('rgb(120 85 30 / 0.1)');
  const washi = pictures.get('washi')!;
  expect(leastContrast(washi, pixel => mix(foot, 0.1, pixel))).toBeGreaterThan(
    4.5,
  );
  // And the check sees a sheet that is too dark: the texture as it came,
  // before cutUi.py laid its creases on --paper, was this much darker.
  expect(
    leastContrast(washi, ([r, g, b]) =>
      mix(foot, 0.1, [r - 17, g - 13, b - 4]),
    ),
  ).toBeLessThan(4.5);
});

it('keeps them legible over the painting behind a mission’s orders', () => {
  // The wash over the painting where it is thinnest (endScreen.css).
  const paper = token('paper');
  expect(read('src/ui/endScreen.css')).toContain(
    `rgb(${paper.join(' ')} / 0.88))`,
  );
  const fusuma = pictures.get('fusuma')!;
  expect(
    leastContrast(fusuma, pixel => mix(paper, 0.88, pixel)),
  ).toBeGreaterThan(4.5);
  // A thinner wash is seen to fail.
  expect(leastContrast(fusuma, pixel => mix(paper, 0.8, pixel))).toBeLessThan(
    4.5,
  );
});
