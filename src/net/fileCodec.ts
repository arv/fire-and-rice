/**
 * How a saved game travels to the account and is kept there
 * (docs/login.md, "Compression"): compressed with zstd at level 9, and
 * known by the SHA-256 of the compressed bytes, which are what the server
 * stores, checks and counts on the quota. The copy on the device stays
 * plain JSON, so the shelf reads a file's head and drags it out as is.
 *
 * zstd, not gzip: on real saves it is 11 to 24% smaller than the browser's
 * own gzip for about the same time (13 to 21 ms for a late-game save), and
 * smaller than brotli at a speed a page can afford mid-match. Browsers
 * compress neither brotli nor zstd themselves, so the codec is a small
 * WebAssembly build, loaded the first time a file is synced.
 */
import type {FileCodec} from '../protocol/files';

/** The codec this build writes with. */
export const CODEC: FileCodec = 'zstd';
const LEVEL = 9;

type Zstd = typeof import('@bokuweb/zstd-wasm');
let zstd: Promise<Zstd> | undefined;

function loaded(): Promise<Zstd> {
  zstd ??= import('@bokuweb/zstd-wasm').then(async z => {
    await z.init();
    return z;
  });
  // A load that failed (offline) is tried again next time.
  zstd.catch(() => {
    zstd = undefined;
  });
  return zstd;
}

/** SHA-256, as 64 lowercase hex digits. */
export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), b =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/** A file's text as it travels: compressed, and the hash of that. */
export async function encodeFile(
  text: string,
): Promise<{bytes: Uint8Array; hash: string}> {
  const bytes = (await loaded()).compress(
    new TextEncoder().encode(text),
    LEVEL,
  );
  return {bytes, hash: await sha256(bytes)};
}

/** A file's text back from its bytes, or null where they are not what
 * `hash` names or will not decompress: a damaged copy is never kept. */
export async function decodeFile(
  bytes: Uint8Array,
  codec: string,
  hash: string,
): Promise<string | null> {
  if (codec !== CODEC || (await sha256(bytes)) !== hash) return null;
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(
      (await loaded()).decompress(bytes),
    );
  } catch {
    return null;
  }
}
