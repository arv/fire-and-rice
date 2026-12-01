/**
 * Smoke, after the old game's (`main`, src/render/buildingSync.ts): a short
 * column of a few low-poly balls off each flue, each a flat warm grey, born
 * narrower than the flue, swaying and leaning downwind as it rises, swelling
 * as it thins. A fire lights and banks: the column climbs out puff by puff,
 * thickens quickly when work starts and trails off slowly when it ends.
 *
 * One instanced mesh holds every puff in view, filled again each frame, and
 * only what is asked for costs anything. Nothing picks a puff: picking never
 * casts at this mesh.
 */
import * as THREE from 'three';
import {hash2} from '../../shared/math.ts';
import {fogged, type Fog} from '../fog.ts';

/** Main's puffs, sized for this view. The old game measured in tiles too, but
 * it drew a tile 36 pixels wide at its default zoom and this view draws one
 * about 71 wide at its own (distance 20, 900 pixels tall), so a puff in
 * main's numbers comes out twice as big on screen: big, solid hexagons.
 * A halving would keep main's pixels but read as a thin wisp (Erik), so it
 * is 0.7. The lean and sway go with it. */
const SIZE = 0.7;

/** How many puffs stand in one column at a time. */
const PUFFS = 6;
/** One puff's life, seconds: a fresh one leaves the flue about twice a
 * second. */
const LIFE = 2.6;
/** How fast the smoke thickens as a fire lights, and thins as it banks, as
 * shares of what is left, a second. */
const LIGHTS = 1.6;
const BANKS = 0.55;
/** Below this the fire is cold, and its next smoke starts from the flue. */
const COLD = 0.02;
/** The most puffs drawn at once. */
const MOST = 1536;
/** The longest step the clock takes: a hidden page does not jump. */
const LONGEST_STEP = 0.1;

export interface PlumeLook {
  /** A shade for each puff, so that the column reads as puffs and not as
   * one wobbling blob. */
  shades: readonly THREE.Color[];
  /** How far a puff rises over its life, in tiles (main's). */
  rise: number;
  /** Its radius in tiles at birth, and how much it gains. */
  born: number;
  grows: number;
  /** How thick it is at its thickest, 0..1. */
  thick: number;
}

function shades(of: (n: number) => THREE.Color): THREE.Color[] {
  return Array.from({length: PUFFS}, (_, i) => of(hash2(i, 27)));
}

/** From the chimney of a building at work: pale warm greys. The numbers are
 * the old game's. */
export const CHIMNEY: PlumeLook = {
  shades: shades(n => {
    const grey = 0.76 + n * 0.14;
    return new THREE.Color(grey, grey, grey * 1.02);
  }),
  rise: 0.95,
  born: 0.07 * SIZE,
  grows: 0.17 * SIZE,
  thick: 0.5,
};

/** The fumes of a sulfur vent: the same puffs, yellowed and smaller. */
export const FUMES: PlumeLook = {
  shades: shades(n => {
    const light = 0.7 + n * 0.14;
    return new THREE.Color(light, light * 0.93, light * 0.38);
  }),
  rise: 0.55,
  born: 0.05 * SIZE,
  grows: 0.12 * SIZE,
  thick: 0.45,
};

interface Fire {
  /** How thick its smoke is, 0..1, easing toward lit or banked. */
  level: number;
  /** Seconds since it last lit from cold. */
  age: number;
  /** The last frame that asked after it. */
  frame: number;
}

export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  #fade: THREE.InstancedBufferAttribute;
  #count = 0;
  /** The fires that are not cold, by building. */
  #fires = new Map<number, Fire>();
  #frame = 0;
  #seconds = 0;
  #step = 0;
  #last: number | null = null;
  #view: THREE.Frustum | null = null;
  #sphere = new THREE.Sphere();
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();

  constructor(fog: Fog) {
    const geometry = new THREE.IcosahedronGeometry(1, 0);
    this.#fade = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    this.#fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aFade', this.#fade);
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
    });
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aFade;\nvarying float vFade;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvFade = aFade;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.a *= vFade;',
        );
    };
    material.customProgramCacheKey = () => 'landscape-smoke';
    this.mesh = new THREE.InstancedMesh(geometry, fogged(material, fog), MOST);
    this.mesh.setColorAt(0, CHIMNEY.shades[0]!);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Start a frame; columns outside `view` are not drawn. */
  begin(nowMs: number, view: THREE.Frustum | null): void {
    this.#step =
      this.#last === null
        ? 0
        : Math.max(0, Math.min(LONGEST_STEP, (nowMs - this.#last) / 1000));
    this.#last = nowMs;
    this.#seconds = nowMs / 1000;
    this.#view = view;
    this.#frame++;
    this.#count = 0;
  }

  /** A building's flue at (x, y, z), its fire lit or not: asked once a frame
   * for each one in sight, working or not, so that its smoke can trail off. */
  chimney(id: number, x: number, y: number, z: number, lit: boolean): void {
    let fire = this.#fires.get(id);
    if (!fire) {
      if (!lit) return;
      fire = {level: 0, age: 0, frame: this.#frame};
      this.#fires.set(id, fire);
    }
    fire.frame = this.#frame;
    fire.age += this.#step;
    const rate = lit ? LIGHTS : BANKS;
    fire.level += ((lit ? 1 : 0) - fire.level) * Math.min(1, this.#step * rate);
    if (!lit && fire.level < COLD) {
      this.#fires.delete(id);
      return;
    }
    this.#column(x, y, z, fire.age / LIFE, id, fire.level, CHIMNEY);
  }

  /** A column that has always been there, as over a vent. `seed` sets it
   * apart from its neighbours. */
  fume(x: number, y: number, z: number, seed: number): void {
    // Old enough that every puff has been born.
    const lives = this.#seconds / LIFE + 1 + (seed % 17) / 17;
    this.#column(x, y, z, lives, seed, 1, FUMES);
  }

  end(): void {
    // A fire nobody asked after has gone from sight, or from the world.
    for (const [id, fire] of this.#fires) {
      if (fire.frame !== this.#frame) this.#fires.delete(id);
    }
    const n = this.#count;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    for (const a of [
      this.mesh.instanceMatrix,
      this.mesh.instanceColor!,
      this.#fade,
    ]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }

  /** The puffs of one column, `lives` puff lifetimes after it began. Births
   * are staggered, so a young column has not yet reached the top. */
  #column(
    x: number,
    y: number,
    z: number,
    lives: number,
    id: number,
    level: number,
    look: PlumeLook,
  ): void {
    if (this.#view) {
      this.#sphere.center.set(x, y + look.rise / 2, z);
      this.#sphere.radius = look.rise;
      if (!this.#view.intersectsSphere(this.#sphere)) return;
    }
    for (let i = 0; i < PUFFS; i++) {
      const born = lives - i / PUFFS;
      if (born < 0 || this.#count >= MOST) continue;
      const t = born % 1;
      const seed = hash2(i, 31 + id);
      // A light sway that loosens with age, and a lean downwind, east, the
      // way every chimney in a village leans together.
      const loose = 0.4 + t;
      this.#at.set(
        x + (t * 0.14 + Math.sin(t * 5.1 + seed * 9.4) * 0.05 * loose) * SIZE,
        y + t * look.rise,
        z + Math.cos(t * 4.3 + seed * 6.3) * 0.04 * loose * SIZE,
      );
      this.#turn.setFromAxisAngle(
        THREE.Object3D.DEFAULT_UP,
        seed * 7 + t * 1.4,
      );
      this.#scale.setScalar(look.born + t * look.grows);
      this.mesh.setMatrixAt(
        this.#count,
        this.#matrix.compose(this.#at, this.#turn, this.#scale),
      );
      this.mesh.setColorAt(this.#count, look.shades[i]!);
      this.#fade.array[this.#count] =
        look.thick * level * Math.min(1, t * 6) * (1 - t);
      this.#count++;
    }
  }
}
