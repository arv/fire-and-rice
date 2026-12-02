/**
 * Puts the finished art into a production build: two files under /art/, named by
 * the hash of what they are made from, and that name to the page
 * (src/render/art/shippedArt.ts). `pnpm build` makes them first when they are
 * not there (tools/art/shipArt.mjs).
 *
 * The files hold licensed art, so a build that has them may only go where
 * docs/rebuild/asset-licence.md allows. Without the art folder, or with
 * SERF_ART=off, the build has none and the game draws its stand-in shapes.
 */
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
} from 'node:fs';
import {join, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import type {Plugin, ResolvedConfig} from 'vite';
import {packFolder, packKey} from './artPackPlugin.ts';
import {artHome} from './privateArtPlugin.ts';

export interface ShippedArt {
  key: string;
  /** Where the two files are, or should be. */
  pack: string;
  atlas: string;
}

/** What a build of the checkout at `root` carries; null for no art. */
export function shippedArt(root: string): ShippedArt | null {
  if (process.env['SERF_ART'] === 'off') return null;
  const art = resolve(
    process.env['SERF_ART_DIR'] ?? join(artHome(root), 'glb'),
  );
  if (!existsSync(join(art, 'manifest.json'))) return null;
  const key = packKey(root, art);
  const file = (part: string): string =>
    join(packFolder(root), `${key}.ship.${part}`);
  return {key, pack: file('pack'), atlas: file('atlas')};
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
      if (art.current && !existsSync(art.current.pack)) {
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
    async writeBundle() {
      if (!art.current) return;
      const {key, pack, atlas} = art.current;
      const folder = join(config.root, config.build.outDir, 'art');
      mkdirSync(folder, {recursive: true});
      for (const [from, part] of [
        [pack, 'pack'],
        [atlas, 'atlas'],
      ] as const) {
        await pipeline(
          createReadStream(from),
          createWriteStream(join(folder, `${key}.${part}`)),
        );
      }
    },
  };
}
