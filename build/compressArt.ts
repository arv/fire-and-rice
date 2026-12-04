/**
 * The art a build carries, from what the browser assembled (the pack and its
 * atlas, tools/art/shipArt.mjs) to what is sent: rewritten to compress
 * (src/render/art/shipCodec.ts) and zstd, the pack in two parts (artSplit.ts)
 * and the atlas small beside it. 300 MB become about 23.
 */
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {dirname} from 'node:path';
import {constants, zstdCompressSync, zstdDecompressSync} from 'node:zlib';
import {castOf, splitKits} from '../src/render/art/artSplit.ts';
import {LAYER_SIZE} from '../src/render/art/atlas.ts';
import {decodePack, encodePack} from '../src/render/art/pack.ts';
import {
  frame,
  planPack,
  rewrite,
  smallAtlas,
  type Rewrite,
} from '../src/render/art/shipCodec.ts';
import {menuVillage} from '../src/render/menuVillage.ts';
import type {ShippedArt} from './shipArtPlugin.ts';

/** How much smaller, to a side, the first picture's textures are. */
const SMALL = 4;

async function pack(
  data: Uint8Array,
  rewrites: Rewrite[],
  file: string,
): Promise<number> {
  rewrite(data, rewrites);
  // Not the promised zstdCompress: with threads of its own it answers with
  // nothing (node 26.14).
  const compressed = zstdCompressSync(data, {
    params: {
      [constants.ZSTD_c_compressionLevel]: 19,
      // The same walls and the same poses turn up megabytes apart. The
      // decoder takes windows up to 2^27.
      [constants.ZSTD_c_enableLongDistanceMatching]: 1,
      [constants.ZSTD_c_windowLog]: 27,
      [constants.ZSTD_c_nbWorkers]: availableParallelism(),
    },
  });
  if (zstdDecompressSync(compressed).length !== data.length) {
    throw new Error(`${file} did not compress whole`);
  }
  const out = frame({size: data.length, rewrites}, compressed);
  await writeFile(`${file}.tmp`, out);
  await rename(`${file}.tmp`, file);
  return out.length;
}

/** Writes the files of `art` from its raw two; returns their bytes in all. */
export async function compressArt(art: ShippedArt): Promise<number> {
  const [assembled, atlas] = await Promise.all([
    readFile(art.raw.pack),
    readFile(art.raw.atlas),
  ]);
  const village = menuVillage();
  const {first, later} = splitKits(
    decodePack(new Uint8Array(assembled).buffer) as Parameters<
      typeof splitKits
    >[0],
    castOf(village.world.buildings.values(), village.step(0)),
  );
  // Copies of their own, so that their floats sit on whole addresses.
  const packed = new Uint8Array(encodePack(first));
  const rest = new Uint8Array(encodePack(later));
  const pixels = new Uint8Array(atlas);
  const small = smallAtlas(pixels, LAYER_SIZE, SMALL);
  await mkdir(dirname(art.files.pack), {recursive: true});
  const sizes = [
    await pack(packed, planPack(packed), art.files.pack),
    await pack(small, [], art.files.low),
    await pack(pixels, [], art.files.atlas),
    await pack(rest, planPack(rest), art.files.rest),
  ];
  return sizes.reduce((a, b) => a + b);
}
