// Named here, as projects that reach this file by a type alone do not look.
// oxlint-disable-next-line typescript/triple-slash-reference
/// <reference path="./zstddec.d.ts" />
/**
 * Fetches one packed file of a build's art and unpacks it (shipCodec.ts), off
 * the page's thread. A worker for each file, ended once it has answered, which
 * gives back the decoder's memory.
 */
import {ZSTDDecoder} from 'three/examples/jsm/libs/zstddec.module.js';
import {readKeptArt, type KeptArt} from '../../platform/artCache.ts';
import {restore, unframe} from './shipCodec.ts';

export type ArtMessage =
  /** The file is here, and the unpacking begins. */
  {fetched: true} | {buffer: ArrayBuffer} | {error: string};

const post = (message: ArtMessage, transfer: Transferable[] = []): void =>
  (self as unknown as Worker).postMessage(message, transfer);

/** One file, kept on the device for play offline (artCache.ts): a kept copy
 * that will not unpack is let go and the server asked. */
const unpack = (url: string): Promise<void> =>
  readKeptArt(url, art => unpackFrom(url, art));

async function unpackFrom(
  url: string,
  {response, kept}: KeptArt,
): Promise<void> {
  if (!response.ok) throw new Error(`no art at ${url}: ${response.status}`);
  const decoder = new ZSTDDecoder();
  const ready = decoder.init();
  const file = new Uint8Array(await response.arrayBuffer());
  post({fetched: true});
  const {header, compressed} = unframe(file);
  await ready;
  const data = decoder.decode(compressed, header.size);
  restore(data, header.rewrites);
  // Answering ends this worker (shippedArt.ts), and the copy with it.
  await kept;
  post({buffer: data.buffer as ArrayBuffer}, [data.buffer as ArrayBuffer]);
}

self.onmessage = (event: MessageEvent<string>) => {
  unpack(event.data).catch((error: unknown) => post({error: String(error)}));
};
