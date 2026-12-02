import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {decodePack, encodePack, isPack} from './pack.ts';

function geometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  g.setAttribute(
    'aArt',
    new THREE.BufferAttribute(new Uint8Array([3, 0, 1]), 1, true),
  );
  g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

describe('the art pack', () => {
  it('reads back what was written, geometry and all', () => {
    const shadow = geometry();
    const model = geometry();
    model.userData['shadow'] = shadow;
    model.userData['darkRoom'] = 6;
    const tree = {
      models: new Map([['a', {geometry: model, height: 2.5}]]),
      handAt: new THREE.Vector3(1, 2, 3),
      bone: new THREE.Matrix4().makeTranslation(4, 5, 6),
      none: null,
    };
    const bytes = encodePack(tree);
    expect(isPack(bytes.buffer as ArrayBuffer)).toBe(true);
    const back = decodePack(bytes.buffer as ArrayBuffer) as typeof tree;
    const got = back.models.get('a')!;
    expect(got.height).toBe(2.5);
    expect(got.geometry.getAttribute('position').array).toEqual(
      model.getAttribute('position').array,
    );
    const art = got.geometry.getAttribute('aArt');
    expect(art.normalized).toBe(true);
    expect(art.array).toBeInstanceOf(Uint8Array);
    expect(Array.from(got.geometry.index!.array)).toEqual([0, 1, 2]);
    expect(got.geometry.boundingBox!.max.y).toBe(1);
    expect(got.geometry.boundingSphere!.radius).toBeCloseTo(
      model.boundingSphere!.radius,
    );
    expect(got.geometry.userData['darkRoom']).toBe(6);
    expect(
      (got.geometry.userData['shadow'] as THREE.BufferGeometry).getAttribute(
        'position',
      ).count,
    ).toBe(3);
    expect(back.handAt.toArray()).toEqual([1, 2, 3]);
    expect(back.bone.elements[13]).toBe(5);
    expect(back.none).toBeNull();
  });

  it('keeps one object that was held twice as one', () => {
    const shared = new THREE.DataTexture(
      new Float32Array(8),
      1,
      2,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    const tree = {a: {bake: shared}, b: {bake: shared}};
    const back = decodePack(
      encodePack(tree).buffer as ArrayBuffer,
    ) as typeof tree;
    expect(back.a.bake).toBe(back.b.bake);
    expect(back.a.bake.type).toBe(THREE.FloatType);
    expect(back.a.bake.image.height).toBe(2);
  });

  it('keeps a texture with its mip levels and settings', () => {
    const t = new THREE.DataTexture(new Uint8Array(16), 2, 2);
    t.mipmaps = [{data: new Uint8Array(4), width: 1, height: 1}];
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    const back = decodePack(encodePack({t}).buffer as ArrayBuffer) as {
      t: THREE.DataTexture;
    };
    expect(back.t.mipmaps).toHaveLength(1);
    expect(back.t.generateMipmaps).toBe(false);
    expect(back.t.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(back.t.wrapS).toBe(THREE.RepeatWrapping);
  });

  it('refuses what it cannot keep, and a file that is not a pack', () => {
    expect(() => encodePack({f: () => 1})).toThrow();
    expect(() => encodePack({d: new Date()})).toThrow();
    expect(isPack(new ArrayBuffer(32))).toBe(false);
    expect(() => decodePack(new ArrayBuffer(32))).toThrow();
  });
});
