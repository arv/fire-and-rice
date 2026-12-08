/**
 * Puts the finished art into a production build: compressed files under
 * /art/, each named by the hash of its own bytes, and those names to the page
 * (src/render/art/shippedArt.ts). They are in `synty/built`, one file
 * for each part, committed in the art's own private repository
 * (synty.lock.json); `node tools/art/shipArt.mjs --make` makes them, which
 * needs a Chrome.
 *
 * A name says what a file holds, not what it was made from: art that comes
 * out the same keeps its name, whatever source changed, so it needs no new
 * commit and a browser that has it keeps it. Whether the committed files are
 * what the sources make is asked by making them again (`--remake`, which CI
 * runs); the same sources make the same bytes.
 *
 * The interface's cuts of the art (tools/art/cutUi.py, src/ui/uiArt.ts) go
 * with them, one small file named by the hash of itself.
 *
 * The files hold licensed art, so a build that has them may only go where
 * docs/rebuild/asset-licence.md allows. There is no build without them: the
 * game has nothing else to draw.
 */
import {createHash} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin, ResolvedConfig} from 'vite';
import {packFolder, packKey} from './artPackPlugin.ts';
import {artHome, uiArtFile} from './privateArtPlugin.ts';

export const PARTS = ['pack', 'low', 'rest', 'atlas'] as const;
export type Part = (typeof PARTS)[number];

/** The names of the files a build carries, by part. */
export type ArtNames = Record<Part, string>;

/** The name a part's file goes by: the hash of its bytes. */
export function partName(part: Part, bytes: Uint8Array): string {
  const hash = createHash('sha256').update(bytes).digest('hex');
  return `${hash.slice(0, 24)}.${part}.bin`;
}

/** Where the files a build carries are kept: with the art they are made
 * from, and committed like it in the art's repository (Erik, 2026-12-04), so
 * that a builder with no Chrome to make them, such as Railway's, can fetch
 * them and build what is checked out (tools/art/fetchArt.mjs). */
export function builtFolder(root: string): string {
  return join(artHome(root), 'built');
}

/**
 * The art committed for the checkout at `root`: the name of each part's file,
 * and everything that is wrong with the folder (nothing, if it is whole). A
 * folder is whole when it holds one file for each part and nothing else, each
 * under the name its bytes give it.
 */
export function committedArt(root: string): {
  names: Partial<ArtNames>;
  wrong: string[];
} {
  const folder = builtFolder(root);
  const there = existsSync(folder)
    ? readdirSync(folder).filter(name => name.endsWith('.bin'))
    : [];
  const names: Partial<ArtNames> = {};
  const wrong: string[] = [];
  for (const part of PARTS) {
    const files = there.filter(name => name.endsWith(`.${part}.bin`));
    if (files.length !== 1) {
      wrong.push(
        files.length === 0
          ? `no ${part}`
          : `${files.length} files for ${part}: ${files.join(', ')}`,
      );
      continue;
    }
    const [file] = files as [string];
    const named = partName(part, readFileSync(join(folder, file)));
    if (file === named) names[part] = file;
    else wrong.push(`${file} holds the bytes of ${named}`);
  }
  const stray = there.filter(
    name => !PARTS.some(part => name.endsWith(`.${part}.bin`)),
  );
  if (stray.length > 0) wrong.push(`of no part: ${stray.join(', ')}`);
  return {names, wrong};
}

/** What the browser assembles for the checkout at `root`, kept by the dev
 * server under the key of its sources (artPackPlugin.ts), before it is
 * compressed. */
export function rawArt(root: string): {pack: string; atlas: string} {
  const art = resolve(
    process.env['SERF_ART_DIR'] ?? join(artHome(root), 'glb'),
  );
  if (!existsSync(join(art, 'manifest.json'))) {
    throw new Error(
      `The game cannot be built without its art: none in ${art}.`,
    );
  }
  const raw = (part: string): string =>
    join(packFolder(root), `${packKey(root, art)}.ship.${part}`);
  return {pack: raw('pack'), atlas: raw('atlas')};
}

/** The interface's file as a build names it under /art/. */
export function shippedUiArt(root: string): {file: string; name: string} {
  const file = uiArtFile(root);
  if (!existsSync(file)) {
    throw new Error(
      `The interface's art is not cut yet: run \`python3 tools/art/cutUi.py\`.`,
    );
  }
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
  return {file, name: `ui.${hash.slice(0, 24)}.bin`};
}

export function shipArtPlugin(): Plugin {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let names: ArtNames;
  let ui: {file: string; name: string};
  let config: ResolvedConfig;
  return {
    name: 'serf-ship-art',
    apply: 'build',
    config() {
      const art = committedArt(root);
      if (art.wrong.length > 0) {
        throw new Error(
          `The art in synty/built is not whole (${art.wrong.join('; ')}): ` +
            'run `node tools/art/shipArt.mjs --make`.',
        );
      }
      names = art.names as ArtNames;
      ui = shippedUiArt(root);
      return {
        define: {
          __ART__: JSON.stringify(names),
          __UI_ART__: JSON.stringify(ui.name),
        },
      };
    },
    configResolved(resolved) {
      config = resolved;
    },
    writeBundle() {
      const folder = join(config.root, config.build.outDir, 'art');
      mkdirSync(folder, {recursive: true});
      for (const part of PARTS) {
        copyFileSync(
          join(builtFolder(root), names[part]),
          join(folder, names[part]),
        );
      }
      copyFileSync(ui.file, join(folder, ui.name));
    },
  };
}
