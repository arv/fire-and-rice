/**
 * Puts the finished art into a production build: compressed files under
 * /art/, named by the hash of what they are made from, and that name to the
 * page (src/render/art/shippedArt.ts). They are committed in `synty/built`;
 * `pnpm build` makes them first when the ones for this checkout's sources are
 * not there (tools/art/shipArt.mjs), which needs a Chrome.
 *
 * The interface's cuts of the art (tools/art/cutUi.py, src/ui/uiArt.ts) go
 * with them, one small file named by the hash of itself.
 *
 * The files hold licensed art, so a build that has them may only go where
 * docs/rebuild/asset-licence.md allows. There is no build without them: the
 * game has nothing else to draw.
 */
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin, ResolvedConfig} from 'vite';
import {packFolder, packKey} from './artPackPlugin.ts';
import {artHome, uiArtFile} from './privateArtPlugin.ts';

export const PARTS = ['pack', 'low', 'rest', 'atlas'] as const;

export interface ShippedArt {
  /** The name of what a build sends. */
  key: string;
  /** What the browser assembles, kept by the dev server's key. */
  raw: {pack: string; atlas: string};
  /** The files a build carries, where they are or should be. */
  files: Record<(typeof PARTS)[number], string>;
}

/** What turns the one into the other: a change here is a new name. */
const CODEC = [
  'src/render/art/shipCodec.ts',
  'build/compressArt.ts',
  // How the pack is cut in two, and by what.
  'src/render/art/artSplit.ts',
  'src/render/menuVillage.ts',
  'src/render/town.ts',
];

/** Where the files a build carries are kept: with the art they are made
 * from, and committed like it (Erik, 2026-12-04), so that a builder with no
 * Chrome to make them, such as Railway's, can build what is checked out.
 * Making them anew (tools/art/shipArt.mjs) drops the ones of other names; a
 * change to the art's sources is not built there until that is committed. */
export function builtFolder(root: string): string {
  return join(artHome(root), 'built');
}

/** What a build of the checkout at `root` carries. */
export function shippedArt(root: string): ShippedArt {
  const art = resolve(
    process.env['SERF_ART_DIR'] ?? join(artHome(root), 'glb'),
  );
  if (!existsSync(join(art, 'manifest.json'))) {
    throw new Error(
      `The game cannot be built without its art: none in ${art}.`,
    );
  }
  const assembled = packKey(root, art);
  const hash = createHash('sha256').update(assembled);
  for (const file of CODEC) hash.update(readFileSync(join(root, file)));
  const key = hash.digest('hex').slice(0, 24);
  const raw = (part: string): string =>
    join(packFolder(root), `${assembled}.ship.${part}`);
  const sent = (part: string): string =>
    join(builtFolder(root), `${key}.${part}.bin`);
  return {
    key,
    raw: {pack: raw('pack'), atlas: raw('atlas')},
    files: {
      pack: sent('pack'),
      low: sent('low'),
      rest: sent('rest'),
      atlas: sent('atlas'),
    },
  };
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
  let art: ShippedArt;
  let ui: {file: string; name: string};
  let config: ResolvedConfig;
  return {
    name: 'serf-ship-art',
    apply: 'build',
    config() {
      art = shippedArt(root);
      if (!PARTS.every(p => existsSync(art.files[p]))) {
        throw new Error(
          'The art for this build is not made yet: run `node tools/art/shipArt.mjs`, ' +
            'as `pnpm build` does.',
        );
      }
      ui = shippedUiArt(root);
      return {
        define: {
          __ART_KEY__: JSON.stringify(art.key),
          __UI_ART__: JSON.stringify(ui.name),
        },
      };
    },
    configResolved(resolved) {
      config = resolved;
    },
    writeBundle() {
      const {key, files} = art;
      const folder = join(config.root, config.build.outDir, 'art');
      mkdirSync(folder, {recursive: true});
      for (const part of PARTS) {
        copyFileSync(files[part], join(folder, `${key}.${part}.bin`));
      }
      copyFileSync(ui.file, join(folder, ui.name));
    },
  };
}
