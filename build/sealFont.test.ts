import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {brotliDecompressSync} from 'node:zlib';
import {expect, it} from 'vitest';

/**
 * The seals' Japanese is written with a brush: Yuji Boku, cut down to the
 * characters the interface sets (public/fonts/yuji-boku-seals.woff2). A
 * character the file does not hold falls to a system Mincho, in another
 * hand and not on every machine. index.html names what the file holds, as
 * the face's unicode-range; this holds the interface to that list, and the
 * list to the file.
 */

const root = join(import.meta.dirname, '..');
const ui = join(root, 'src/ui');

/** Kana and kanji. */
const JAPANESE = /[぀-ヿ一-鿿]/gu;

function fontHolds(): Set<string> {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const face = /@font-face\s*\{[^}]*'Yuji Boku'[^}]*\}/.exec(html)?.[0] ?? '';
  const range = /unicode-range:([^;]*);/.exec(face)?.[1] ?? '';
  return new Set(
    [...range.matchAll(/U\+([0-9A-Fa-f]+)/g)].map(m =>
      String.fromCodePoint(parseInt(m[1]!, 16)),
    ),
  );
}

/** The characters a WOFF2 file has glyphs for: its `cmap` table, which the
 * format leaves as it is in a font (https://www.w3.org/TR/WOFF2/). */
function woff2Characters(file: Uint8Array): Set<string> {
  let at = 48;
  const number = (): number => {
    let n = 0;
    for (;;) {
      const byte = file[at++]!;
      n = n * 128 + (byte & 127);
      if (byte < 128) return n;
    }
  };
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  // The directory: each table's tag, its length, and its length as stored
  // when the format has changed it (glyf, loca and hmtx).
  const CMAP = 0;
  const [HMTX, GLYF, LOCA, OTHER_TAG] = [3, 10, 11, 63];
  let before = 0;
  let found: {start: number; length: number} | undefined;
  for (let i = view.getUint16(12); i > 0; i--) {
    const flags = file[at++]!;
    const tag = flags & 63;
    const version = flags >> 6;
    if (tag === OTHER_TAG) at += 4;
    const length = number();
    const changed =
      tag === GLYF || tag === LOCA
        ? version !== 3
        : tag === HMTX
          ? version === 1
          : version !== 0;
    const stored = changed ? number() : length;
    if (tag === CMAP) found = {start: before, length};
    before += stored;
  }
  if (!found) throw new Error('no cmap in the font');
  const tables = brotliDecompressSync(
    file.subarray(at, at + view.getUint32(20)),
  );
  const cmap = new DataView(
    tables.buffer,
    tables.byteOffset + found.start,
    found.length,
  );
  const characters = new Set<string>();
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const table = cmap.getUint32(4 + i * 8 + 4);
    // Segments of code points, each with a first and a last (format 4).
    if (cmap.getUint16(table) !== 4) throw new Error('a cmap not of format 4');
    const segments = cmap.getUint16(table + 6) / 2;
    const ends = table + 14;
    const starts = ends + segments * 2 + 2;
    for (let s = 0; s < segments; s++) {
      const end = cmap.getUint16(ends + s * 2);
      if (end === 0xffff) continue;
      for (let c = cmap.getUint16(starts + s * 2); c <= end; c++) {
        characters.add(String.fromCodePoint(c));
      }
    }
  }
  return characters;
}

it('names in the face what the font file holds, and nothing else', () => {
  const file = readFileSync(join(root, 'public/fonts/yuji-boku-seals.woff2'));
  expect([...fontHolds()].sort()).toEqual([...woff2Characters(file)].sort());
});

it('writes no Japanese the brush font does not hold', () => {
  const holds = fontHolds();
  expect(holds.size).toBeGreaterThan(0);
  const set = new Set<string>();
  for (const file of readdirSync(ui)) {
    if (!file.endsWith('.tsx')) continue;
    for (const ch of readFileSync(join(ui, file), 'utf8').match(JAPANESE) ?? [])
      set.add(ch);
  }
  expect(set.size).toBeGreaterThan(0);
  expect([...set].filter(ch => !holds.has(ch))).toEqual([]);
});
