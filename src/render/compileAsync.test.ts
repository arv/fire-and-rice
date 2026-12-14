import * as THREE from 'three';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {compileAsync} from './compileAsync.ts';

/** A renderer that compiles `materials` and keeps its books in `books`. */
function rendererOf(
  materials: THREE.Material[],
  books: Map<THREE.Material, {currentProgram?: {isReady(): boolean | null}}>,
): THREE.WebGLRenderer {
  return {
    compile: () => new Set(materials),
    properties: {get: (m: THREE.Material) => books.get(m) ?? {}},
  } as unknown as THREE.WebGLRenderer;
}

const program = (ready: () => boolean | null) => ({isReady: ready});

describe('compileAsync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('settles once every program is ready, and not before', async () => {
    const material = new THREE.MeshBasicMaterial();
    let ready = false;
    const books = new Map([[material, {currentProgram: program(() => ready)}]]);
    let settled = false;
    void compileAsync(
      rendererOf([material], books),
      new THREE.Object3D(),
      new THREE.Camera(),
    ).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(50);
    expect(settled).toBe(false);
    ready = true;
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(true);
  });

  it('settles when a material is disposed while it compiles', async () => {
    const material = new THREE.MeshBasicMaterial();
    const books = new Map([[material, {currentProgram: program(() => false)}]]);
    let settled = false;
    void compileAsync(
      rendererOf([material], books),
      new THREE.Object3D(),
      new THREE.Camera(),
    ).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(20);
    expect(settled).toBe(false);
    // What a dispose does to three's books, and a restored context to all.
    books.delete(material);
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(true);
  });

  it('settles, and throws nothing, where three keeps its books otherwise', async () => {
    const material = new THREE.MeshBasicMaterial();
    const books = new Map([[material, {currentProgram: {}}]]);
    await expect(
      compileAsync(
        rendererOf([material], books as never),
        new THREE.Object3D(),
        new THREE.Camera(),
      ),
    ).resolves.toBeUndefined();
  });

  it('settles while the context is lost, when no program can answer', async () => {
    const material = new THREE.MeshBasicMaterial();
    let lost = false;
    const books = new Map([
      [material, {currentProgram: program(() => (lost ? null : false))}],
    ]);
    let settled = false;
    void compileAsync(
      rendererOf([material], books),
      new THREE.Object3D(),
      new THREE.Camera(),
    ).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(20);
    expect(settled).toBe(false);
    lost = true;
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(true);
  });
});
