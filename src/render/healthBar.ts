/**
 * Health bars. The rule for what a bar shows and in what colour is one for
 * the people and the buildings alike; the buildings' bars are drawn here, one
 * draw call for all of them.
 */
import * as THREE from 'three';
import {PITCH} from './camera.ts';
import {Instances} from './instances.ts';

export type HealthBand = 'plenty' | 'half' | 'little';

/** How much of its health is left, 0 to 1, when that is less than all of it;
 * null when nothing is lost, and so there is no bar. */
export function healthFill(hp: number, maxHp: number): number | null {
  if (maxHp <= 0 || hp >= maxHp) return null;
  return Math.max(0, hp / maxHp);
}

/** Plenty is green, half amber, little red. */
export function healthBand(left: number): HealthBand {
  return left > 0.5 ? 'plenty' : left > 0.25 ? 'half' : 'little';
}

/** Copied as --health-* in ui/hud.css, for the selection's boxes: change
 * both together. */
export const HEALTH_COLOURS: Record<HealthBand, THREE.Color> = {
  plenty: new THREE.Color(0x7fc34a),
  half: new THREE.Color(0xe8b13a),
  little: new THREE.Color(0xd9432f),
};
export const BAR_BACK = new THREE.Color(0x15110d);

/** How thick a building's bar is, in tiles: a line, not a plate. */
const THICK = 0.05;

/** A bar's shape: a unit square from its left edge, leant back to face a
 * camera that looks north. `barMatrix` turns it to the camera's heading. */
export function barGeometry(): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-PITCH);
}

const size = new THREE.Vector3();

/** Into `out`, where a bar of barGeometry goes: `wide` along the screen from
 * `from` tiles to the right of (x, y, z), `high` high, faced to a camera
 * looking `heading` (Camera.heading). The tilt gave the square depth, which
 * shrinks with its height. */
export function barMatrix(
  out: THREE.Matrix4,
  x: number,
  y: number,
  z: number,
  from: number,
  wide: number,
  high: number,
  heading: number,
): THREE.Matrix4 {
  // The screen's right on the ground, turned as the camera is.
  const rightX = Math.cos(heading);
  const rightZ = Math.sin(heading);
  out.makeRotationY(-heading).scale(size.set(wide, high, high));
  return out.setPosition(x + rightX * from, y, z + rightZ * from);
}

/** What a bar needs to know of a building. */
interface Hurt {
  hp: number;
  maxHp: number;
}

/**
 * The bars over the buildings that are hurt, as long as the footprint is
 * wide. Refilled each frame (`begin`, `add`, `end`); a back and a fill for
 * each, in one instanced mesh, drawn over whatever stands in front.
 */
export class BuildingBars {
  #bars: Instances;
  #matrix = new THREE.Matrix4();

  constructor() {
    this.#bars = new Instances(
      barGeometry(),
      new THREE.MeshBasicMaterial({
        depthTest: false,
        depthWrite: false,
        // Transparent at full opacity, for the queue: the ground's decals
        // are transparent too, and an opaque bar would be drawn under them.
        transparent: true,
        toneMapped: false,
      }),
      {shadows: false, colours: true},
    );
    for (const mesh of this.#bars.object.children) mesh.renderOrder = 1;
  }

  get object(): THREE.Group {
    return this.#bars.object;
  }

  /** Instances drawn: two for each bar. */
  get count(): number {
    return this.#bars.count;
  }

  /** Which way the camera looks (Camera.heading), for the bars to face it. */
  heading = 0;

  begin(): void {
    this.#bars.begin();
  }

  /** A bar over `b`, `width` tiles wide and centred on `at`, if it is hurt
   * and `seen`: not what a viewer cannot see now. */
  add(b: Hurt, seen: boolean, at: THREE.Vector3, width: number): void {
    if (!seen) return;
    const left = healthFill(b.hp, b.maxHp);
    if (left === null) return;
    const m = this.#matrix;
    const {x, y, z} = at;
    const from = -width / 2;
    barMatrix(m, x, y, z, from, width, THICK, this.heading);
    this.#bars.add(m, BAR_BACK);
    barMatrix(m, x, y, z, from, width * left, THICK, this.heading);
    this.#bars.add(m, HEALTH_COLOURS[healthBand(left)]);
  }

  end(): void {
    this.#bars.end();
  }

  dispose(): void {
    this.#bars.dispose();
  }
}
