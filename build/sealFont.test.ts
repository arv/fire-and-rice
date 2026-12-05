import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect, it} from 'vitest';

/**
 * The seals' Japanese is written with a brush: Yuji Boku, cut down to the
 * characters the interface sets (public/fonts/yuji-boku-seals.woff2). A
 * character the file does not hold falls to a system Mincho, in another
 * hand and not on every machine. index.html names what the file holds, as
 * the face's unicode-range; this holds the interface to that list.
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
