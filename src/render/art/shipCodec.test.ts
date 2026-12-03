import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {decodePack, encodePack} from './pack.ts';
import {
  frame,
  planPack,
  restore,
  rewrite,
  smallAtlas,
  unframe,
} from './shipCodec.ts';

interface Kit {
  shape: THREE.BufferGeometry;
  bake: THREE.DataTexture;
  counts: Uint32Array;
}

/** A shape, a baked pose and some whole numbers, as a pack holds them. */
function kit(): Kit {
  const shape = new THREE.BoxGeometry(1.3, 2.7, 0.9, 3, 3, 3);
  shape.setAttribute(
    'aUv',
    new THREE.BufferAttribute(
      (shape.getAttribute('uv').array as Float32Array).slice(),
      2,
    ),
  );
  const poses = Float32Array.from(
    {length: 4 * 6 * 5},
    (_, i) => Math.sin(i * 0.37) * 1.9,
  );
  const bake = new THREE.DataTexture(
    poses,
    6,
    5,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  return {shape, bake, counts: Uint32Array.from({length: 40}, (_, i) => i * 7)};
}

const trip = (pack: Uint8Array): Uint8Array => {
  const data = pack.slice();
  const rewrites = planPack(data);
  rewrite(data, rewrites);
  const file = frame({size: data.length, rewrites}, data);
  const {header, compressed} = unframe(file);
  const back = compressed.slice(0, header.size);
  restore(back, header.rewrites);
  return back;
};

describe('the form the art travels in', () => {
  it('brings a pack back to within a fraction of a millimetre', () => {
    const made = kit();
    const read = decodePack(
      trip(encodePack(made)).buffer as ArrayBuffer,
    ) as Kit;
    const close = (a: ArrayLike<number>, b: ArrayLike<number>): number =>
      Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i]!)));
    for (const name of ['position', 'normal', 'aUv']) {
      expect(
        close(
          made.shape.getAttribute(name).array,
          read.shape.getAttribute(name).array,
        ),
      ).toBeLessThan(2 ** -12);
    }
    expect(
      close(
        made.bake.image.data as Float32Array,
        read.bake.image.data as Float32Array,
      ),
    ).toBeLessThan(2 ** -14);
  });

  it('keeps whole numbers and what it does not round exactly', () => {
    const made = kit();
    const read = decodePack(
      trip(encodePack(made)).buffer as ArrayBuffer,
    ) as Kit;
    expect(read.counts).toEqual(made.counts);
    expect(read.shape.index!.array).toEqual(made.shape.index!.array);
    expect(read.shape.getAttribute('uv').array).toEqual(
      made.shape.getAttribute('uv').array,
    );
  });

  it('refuses a file that is not packed art', () => {
    expect(() => unframe(new Uint8Array(32))).toThrow(/not packed art/);
  });

  it('shrinks each layer of the atlas to the mean of its texels', () => {
    // Two layers of 2 by 2, to a texel each.
    const pixels = new Uint8Array([
      0, 0, 0, 0, 4, 4, 4, 4, 8, 8, 8, 8, 12, 12, 12, 12, 200, 0, 0, 255, 200,
      0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255,
    ]);
    expect([...smallAtlas(pixels, 2, 2)]).toEqual([6, 6, 6, 6, 200, 0, 0, 255]);
  });
});
