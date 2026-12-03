/**
 * Puts the finished art into a production build: compressed files under
 * /art/, named by the hash of what they are made from, and that name to the
 * page (src/render/art/shippedArt.ts). `pnpm build` makes them first when they
 * are not there (tools/art/shipArt.mjs).
 *
 * The files hold licensed art, so a build that has them may only go where
 * docs/rebuild/asset-licence.md allows. Without the art folder, or with
 * SERF_ART=off, the build has none and the game draws its stand-in shapes.
 */
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin, ResolvedConfig} from 'vite';
import {packFolder, packKey} from './artPackPlugin.ts';
import {artHome} from './privateArtPlugin.ts';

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

/** What a build of the checkout at `root` carries; null for no art. */
export function shippedArt(root: string): ShippedArt | null {
  if (process.env['SERF_ART'] === 'off') return null;
  const art = resolve(
    process.env['SERF_ART_DIR'] ?? join(artHome(root), 'glb'),
  );
  if (!existsSync(join(art, 'manifest.json'))) return null;
  const assembled = packKey(root, art);
  const hash = createHash('sha256').update(assembled);
  for (const file of CODEC) hash.update(readFileSync(join(root, file)));
  const key = hash.digest('hex').slice(0, 24);
  const folder = packFolder(root);
  const raw = (part: string): string =>
    join(folder, `${assembled}.ship.${part}`);
  const sent = (part: string): string => join(folder, `${key}.${part}.bin`);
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

export function shipArtPlugin(): Plugin {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const art = {current: null as ShippedArt | null};
  let config: ResolvedConfig;
  return {
    name: 'serf-ship-art',
    apply: 'build',
    config() {
      art.current = shippedArt(root);
      if (art.current && !PARTS.every(p => existsSync(art.current!.files[p]))) {
        throw new Error(
          'The art for this build is not made yet: run `node tools/art/shipArt.mjs`, ' +
            'as `pnpm build` does, or build without it with SERF_ART=off.',
        );
      }
      return {define: {__ART_KEY__: JSON.stringify(art.current?.key ?? '')}};
    },
    configResolved(resolved) {
      config = resolved;
    },
    writeBundle() {
      if (!art.current) return;
      const {key, files} = art.current;
      const folder = join(config.root, config.build.outDir, 'art');
      mkdirSync(folder, {recursive: true});
      for (const part of PARTS) {
        copyFileSync(files[part], join(folder, `${key}.${part}.bin`));
      }
    },
  };
}
