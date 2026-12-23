/**
 * What the interface wears from the art pack: paper, the seats' crests, a
 * door's painting (tools/art/cutUi.py cuts them,
 * docs/rebuild/hud.md says where they go). They come as one file of packed
 * pixels, never as pictures, and are handed to the style sheets as custom
 * properties: `--art-washi` and so on, each a `url()`. A sheet names its own
 * stand-in, `var(--art-washi, none)`, for the moment before they are here
 * and for a page that never has them.
 */

import {claimBuildArt, readKeptArt} from '../platform/artCache.ts';

declare const __UI_ART__: string;

/** A build's file under /art/ (build/shipArtPlugin.ts), or the dev server's
 * own (build/privateArtPlugin.ts). */
const FILE =
  typeof __UI_ART__ === 'string' ? `/art/${__UI_ART__}` : '/uiart/ui.bin';

export interface UiPicture {
  name: string;
  width: number;
  height: number;
  /** RGBA, row by row. */
  pixels: Uint8Array;
}

/** The file, inflated: a 4-byte little-endian length, that many bytes of
 * JSON naming the pictures and their sizes, then their pixels in that
 * order. */
export function parseUiArt(bytes: Uint8Array): UiPicture[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headLength = view.getUint32(0, true);
  const head = JSON.parse(
    new TextDecoder().decode(bytes.subarray(4, 4 + headLength)),
  ) as Omit<UiPicture, 'pixels'>[];
  let at = 4 + headLength;
  const pictures = head.map(picture => {
    const length = picture.width * picture.height * 4;
    const pixels = bytes.subarray(at, at + length);
    at += length;
    return {...picture, pixels};
  });
  if (at !== bytes.byteLength) {
    throw new Error(
      `the interface's art is ${bytes.byteLength} bytes, not ${at}`,
    );
  }
  return pictures;
}

async function pictureUrl(picture: UiPicture): Promise<string> {
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const image = new ImageData(picture.width, picture.height);
  image.data.set(picture.pixels);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return URL.createObjectURL(await canvas.convertToBlob());
}

/** Fetches the pictures and names them to the style sheets, once for the
 * page. They are ornament: without them the interface wears its stand-ins,
 * so a failure is only logged. */
export async function loadUiArt(): Promise<void> {
  const read = async (response: Response): Promise<UiPicture[]> => {
    if (!response.ok || !response.body) {
      throw new Error(`${response.status}`);
    }
    const inflated = await new Response(
      response.body.pipeThrough(new DecompressionStream('deflate')),
    ).arrayBuffer();
    return parseUiArt(new Uint8Array(inflated));
  };
  try {
    // A build's file is named by its bytes, and kept for play offline
    // (artCache.ts), a kept copy that will not read let go, once the build
    // has claimed the kept art; the dev server's is not, and would go stale.
    const build = typeof __UI_ART__ === 'string' ? claimBuildArt() : null;
    await build?.claimed;
    const pictures =
      typeof __UI_ART__ === 'string'
        ? await readKeptArt(FILE, art => read(art.response))
        : await read(await fetch(FILE));
    for (const picture of pictures) {
      document.documentElement.style.setProperty(
        `--art-${picture.name}`,
        `url(${await pictureUrl(picture)})`,
      );
    }
  } catch (err) {
    console.warn('[uiArt] none:', err);
  }
}
