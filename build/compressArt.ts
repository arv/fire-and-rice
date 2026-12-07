/**
 * The art a build carries, from what the browser assembled (the pack and its
 * atlas, tools/art/shipArt.mjs) to what is sent: rewritten to compress
 * (src/render/art/shipCodec.ts) and zstd, the pack in two parts (artSplit.ts)
 * and the atlas small beside it. 300 MB become about 23.
 */
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {availableParallelism} from 'node:os';
import {join} from 'node:path';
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
import {partName, type ArtNames, type Part} from './shipArtPlugin.ts';

/** How much smaller, to a side, the first picture's textures are. */
const SMALL = 4;

/** One part, rewritten and compressed, written to `folder` under the name
 * of its bytes, which is returned. */
async function pack(
  part: Part,
  data: Uint8Array,
  rewrites: Rewrite[],
  folder: string,
): Promise<string> {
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
    throw new Error(`the ${part} did not compress whole`);
  }
  const out = frame({size: data.length, rewrites}, compressed);
  const name = partName(part, out);
  await writeFile(join(folder, `${name}.tmp`), out);
  await rename(join(folder, `${name}.tmp`), join(folder, name));
  return name;
}

/** Writes the files a build carries into `folder`, from the raw two the
 * browser assembled; returns their names. */
export async function compressArt(
  raw: {pack: string; atlas: string},
  folder: string,
): Promise<ArtNames> {
  const [assembled, atlas] = await Promise.all([
    readFile(raw.pack),
    readFile(raw.atlas),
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
  await mkdir(folder, {recursive: true});
  return {
    pack: await pack('pack', packed, planPack(packed), folder),
    low: await pack('low', small, [], folder),
    atlas: await pack('atlas', pixels, [], folder),
    rest: await pack('rest', rest, planPack(rest), folder),
  };
}
