import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {ForgeFire} from './art/forgeFire.ts';
import type {Fog} from './fog.ts';
import {printLook} from './printLook.ts';

/** What a renderer offers compileAsync.ts: the materials it compiles, and
 * their programs, ready at once or once `ready` says so. */
function compiling(ready: () => boolean = () => true) {
  return {
    compile: (object: THREE.Object3D) => {
      const materials = new Set<THREE.Material>();
      object.traverse(o => {
        if (o instanceof THREE.Mesh)
          materials.add(o.material as THREE.Material);
      });
      return materials;
    },
    properties: {get: () => ({currentProgram: {isReady: ready}})},
  };
}

/** A scene with one plain material, as the art kit's are. */
function stage() {
  const scene = new THREE.Scene();
  const material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  scene.add(mesh);
  const look = (mode: 'menu' | 'game') =>
    printLook({
      scene,
      renderer: {
        ...compiling(),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode,
      inked: [mesh],
    });
  return {material, look};
}

/** The fragment shader the material is compiled with now. */
function compiled(material: THREE.Material): string {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

const taughtTimes = (source: string): number =>
  source.split('uniform float uPrintRef;').length - 1;

describe('printLook', () => {
  it('gives the art its materials back as they were', () => {
    const {material, look} = stage();
    const key = material.customProgramCacheKey();
    const printed = look('menu');
    expect(taughtTimes(compiled(material))).toBe(1);
    printed.dispose();
    expect(material.customProgramCacheKey()).toBe(key);
    expect(taughtTimes(compiled(material))).toBe(0);
  });

  it('teaches a material handed on once, and the last look keeps it', () => {
    const {material, look} = stage();
    const menu = look('menu');
    const match = look('game');
    expect(taughtTimes(compiled(material))).toBe(1);
    expect(material.customProgramCacheKey()).not.toContain('|print|print');
    // The menu is taken apart after the match is made: the match's lesson
    // stays.
    menu.dispose();
    expect(taughtTimes(compiled(material))).toBe(1);
    match.dispose();
    expect(taughtTimes(compiled(material))).toBe(0);
  });

  it("quiets every pass of a hearth's fire", () => {
    const scene = new THREE.Scene();
    const fire = new ForgeFire({uniforms: {}} as unknown as Fog);
    scene.add(fire.mesh);
    const passes = [fire.mesh, ...fire.mesh.children].map(
      mesh => (mesh as THREE.Mesh).material as THREE.ShaderMaterial,
    );
    expect(passes).toHaveLength(3);
    const own = (material: THREE.ShaderMaterial): string => {
      const shader = {
        uniforms: {},
        vertexShader: material.vertexShader,
        fragmentShader: material.fragmentShader,
      } as unknown as THREE.WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      return shader.fragmentShader;
    };
    const look = printLook({
      scene,
      renderer: {
        ...compiling(),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode: 'menu',
      inked: [],
    });
    for (const material of passes) {
      const source = own(material);
      expect(source).toContain('float strength = 0.6;');
      // Not in what the depth pass hides by: a quieter flame is no thinner.
      const depthEnds = source.indexOf(
        '#endif',
        source.indexOf('#ifdef DEPTH'),
      );
      expect(source.indexOf('float strength = 0.6;')).toBeGreaterThan(
        depthEnds,
      );
    }
    look.dispose();
    for (const material of passes) {
      expect(own(material)).not.toContain('strength = 0.6');
    }
    fire.dispose();
  });

  it('takes a line away with the mesh it was drawn round', () => {
    const scene = new THREE.Scene();
    const layer = new THREE.Group();
    scene.add(layer);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshLambertMaterial(),
    );
    layer.add(mesh);
    const look = printLook({
      scene,
      renderer: {
        ...compiling(),
        getDrawingBufferSize: (v: THREE.Vector2) => v.set(800, 600),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode: 'game',
      inked: [layer],
    });
    look.scan();
    expect(linesIn(scene)).toHaveLength(1);
    // A pool grown into a bigger mesh: the old one's line goes, and the new
    // one is inked in the same frame (the first is not one that scans).
    const bigger = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshLambertMaterial(),
    );
    layer.remove(mesh);
    layer.add(bigger);
    look.frame(0);
    expect(linesIn(scene).map(round)).toEqual([bigger]);
    // A site finished: its line goes too, and a mesh put back is inked again.
    layer.remove(bigger);
    layer.add(mesh);
    look.frame(1);
    expect(linesIn(scene).map(round)).toEqual([mesh]);
    look.dispose();
    /** The mesh a line is drawn round: its hull shares the positions. */
    function round(line: THREE.Mesh): THREE.Mesh | undefined {
      const position = line.geometry.getAttribute('position');
      return [mesh, bigger].find(
        m => m.geometry.getAttribute('position') === position,
      );
    }
  });

  it('lets a line go only once three has compiled it', async () => {
    const scene = new THREE.Scene();
    const layer = new THREE.Group();
    scene.add(layer);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshLambertMaterial(),
    );
    layer.add(mesh);
    let ready = false;
    const compiled = (): void => {
      ready = true;
    };
    const look = printLook({
      scene,
      renderer: {
        ...compiling(() => ready),
        getDrawingBufferSize: (v: THREE.Vector2) => v.set(800, 600),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode: 'game',
      inked: [layer],
    });
    look.scan();
    const [line] = linesIn(scene);
    let disposed = false;
    (line!.material as THREE.Material).addEventListener('dispose', () => {
      disposed = true;
    });
    // Taken away while three still asks after its program, which a
    // disposed material no longer has.
    layer.remove(mesh);
    look.frame(0);
    expect(linesIn(scene)).toHaveLength(0);
    await Promise.resolve();
    expect(disposed).toBe(false);
    compiled();
    // compileAsync.ts asks again every 10 ms.
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(disposed).toBe(true);
    look.dispose();
  });

  it("cuts a site's line where the site is cut, as it rises", () => {
    const scene = new THREE.Scene();
    const top = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.5);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshLambertMaterial({
        clippingPlanes: [top],
        side: THREE.DoubleSide,
      }),
    );
    scene.add(mesh);
    const look = printLook({
      scene,
      renderer: {
        ...compiling(),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode: 'game',
      inked: [mesh],
    });
    look.scan();
    const [line] = linesIn(scene);
    const material = line!.material as THREE.MeshLambertMaterial;
    top.constant = 1.5;
    expect(material.clippingPlanes?.map(p => p.constant)).toEqual([1.5]);
    // Seen through the cut, the hollow inside is the mesh's, not the ink's.
    expect(material.polygonOffset).toBe(true);
    expect(material.polygonOffsetFactor).toBeGreaterThan(0);
    look.dispose();
  });
});

/** The ink lines a print look has drawn in a scene. */
function linesIn(scene: THREE.Scene): THREE.Mesh[] {
  const lines: THREE.Mesh[] = [];
  scene.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (
      mesh.isMesh &&
      (mesh.material as THREE.Material).side === THREE.BackSide &&
      (mesh.material as THREE.Material)
        .customProgramCacheKey()
        .endsWith('|print-line')
    ) {
      lines.push(mesh);
    }
  });
  return lines;
}
