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

/** The characters a WOFF2 file has glyphs for, by its `cmap` table, which
 * the format leaves as it is in a font (https://www.w3.org/TR/WOFF2/). */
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
  return cmapCharacters(
    new DataView(tables.buffer, tables.byteOffset + found.start, found.length),
  );
}

/** The characters a `cmap` table gives a glyph to. Its subtables are
 * segments of code points (format 4); a code point inside a segment may
 * still have no glyph, which is glyph 0. */
function cmapCharacters(cmap: DataView): Set<string> {
  const characters = new Set<string>();
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const table = cmap.getUint32(4 + i * 8 + 4);
    if (cmap.getUint16(table) !== 4) throw new Error('a cmap not of format 4');
    const segments = cmap.getUint16(table + 6) / 2;
    const ends = table + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const offsets = deltas + segments * 2;
    for (let s = 0; s < segments; s++) {
      const start = cmap.getUint16(starts + s * 2);
      const delta = cmap.getUint16(deltas + s * 2);
      // Where the segment's glyphs are listed, from this very field; or 0,
      // and the glyph is the code point moved by the delta.
      const listed = cmap.getUint16(offsets + s * 2);
      for (let c = start; c <= cmap.getUint16(ends + s * 2); c++) {
        const named = listed
          ? cmap.getUint16(offsets + s * 2 + listed + (c - start) * 2)
          : c;
        const glyph = listed && !named ? 0 : (named + delta) & 0xffff;
        if (glyph) characters.add(String.fromCodePoint(c));
      }
    }
  }
  return characters;
}

it('reads a hole in a segment of the font as a character not held', () => {
  // One subtable: A to C with their glyphs listed as 5, none, 7; then the
  // segment that ends every such table.
  const words = [
    0, 1, 3, 1, 0, 12, 4, 38, 0, 4, 0, 0, 0, 0x43, 0xffff, 0, 0x41, 0xffff, 0,
    1, 4, 0, 5, 0, 7,
  ];
  const cmap = new DataView(new ArrayBuffer(words.length * 2));
  words.forEach((word, i) => cmap.setUint16(i * 2, word));
  expect([...cmapCharacters(cmap)]).toEqual(['A', 'C']);
});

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
