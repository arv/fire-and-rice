import {describe, expect, it} from 'vitest';

/**
 * Which directory of src may import which. Everything points one way, so a
 * part can be read, tested and moved with only what lies under it. A type
 * counts as an import: it is knowledge of the other side all the same.
 *
 * When this fails, the thing imported usually lives too high: move it down
 * to the lowest layer that has what it needs, or have the lower side ask for
 * it (platform/pointer.ts is one that does).
 */
const FOUNDATIONS: Readonly<Record<string, readonly string[]>> = {
  /** Primitives with no opinions. */
  shared: [],
  /** The browser's own services: storage, files, the address, the pointer.
   * Knows nothing of the game. */
  platform: [],
  /** The world and its rules. Node loads it from source. */
  sim: ['shared'],
  /** What the world's owner and a screen say to each other. */
  protocol: ['shared', 'sim'],
};

/** Each may import the foundations and those before it. */
const STACK = [
  'account', // what the player owns, here and on the server
  'net', // the lobby's socket, and prediction
  'render',
  'audio',
  'ui',
  'input',
  'editor',
  'areas',
  'app',
];

function allowed(layer: string): ReadonlySet<string> | undefined {
  const at = STACK.indexOf(layer);
  const under =
    FOUNDATIONS[layer] ??
    (at < 0 ? undefined : [...Object.keys(FOUNDATIONS), ...STACK.slice(0, at)]);
  return under && new Set([layer, ...under]);
}

const SOURCES = import.meta.glob(
  ['/src/**/*.ts', '/src/**/*.tsx', '!/src/**/*.test.*'],
  {query: '?raw', import: 'default', eager: true},
) as Record<string, string>;

const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g;

const layerOf = (path: string): string => path.split('/')[2]!;

/** Every import that climbs, as "file -> what it imports". */
function climbing(sources: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [path, source] of Object.entries(sources)) {
    const may = allowed(layerOf(path));
    for (const [, spec] of source.matchAll(IMPORT)) {
      const target = new URL(spec!, `file://${path}`).pathname;
      // Outside src: the art's designs in tools/.
      if (!target.startsWith('/src/')) continue;
      if (!may?.has(layerOf(target))) out.push(`${path} -> ${target}`);
    }
  }
  return out;
}

describe('the layers of src', () => {
  it('are only ever imported from above', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(300);
    expect(climbing(SOURCES)).toEqual([]);
  });

  it('would catch each way of climbing', () => {
    const climbs = (path: string, source: string): boolean =>
      climbing({[path]: source}).length > 0;
    expect(climbs('/src/sim/a.ts', "import {x} from '../ui/b';")).toBe(true);
    expect(climbs('/src/sim/a.ts', "import type {X} from '../ui/b';")).toBe(
      true,
    );
    expect(climbs('/src/ui/fan/a.ts', "void import('../../app/b');")).toBe(
      true,
    );
    expect(climbs('/src/render/a.ts', "import '../input/b';")).toBe(true);
    expect(climbs('/src/unlisted/a.ts', "import '../sim/b';")).toBe(true);
    expect(climbs('/src/app/a.ts', "import '../sim/b';")).toBe(false);
  });
});
