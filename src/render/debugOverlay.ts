/**
 * The sim's debug overlay (sim/debug/overlay.ts): tile tints laid on the
 * ground, stronger and redder as their value rises, and arrows over
 * everything. The overlay's text lines are the HUD's to show.
 */
import * as THREE from 'three';
import type {DebugOverlay} from '../sim/debug/overlay.ts';
import type {MapView} from '../sim/map.ts';
import {heightAt} from './heights.ts';

const LIFT = 0.07;
const ARROW_LIFT = 0.35;
const COOL = new THREE.Color(0x35d0ff);
const WARM = new THREE.Color(0xffe03a);
const HOT = new THREE.Color(0xff2d6f);

export function heatColour(value: number, out: THREE.Color): THREE.Color {
  const v = Math.max(0, Math.min(1, value));
  return v < 0.5
    ? out.lerpColors(COOL, WARM, v * 2)
    : out.lerpColors(WARM, HOT, v * 2 - 1);
}

export class OverlayLayer {
  readonly group = new THREE.Group();
  #map: MapView;
  #heat: THREE.Mesh;
  #arrows: THREE.Mesh;

  constructor(map: MapView) {
    this.#map = map;
    const material = (): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
    this.#heat = new THREE.Mesh(new THREE.BufferGeometry(), material());
    this.#arrows = new THREE.Mesh(new THREE.BufferGeometry(), material());
    // Arrows show through whatever is in the way.
    (this.#arrows.material as THREE.Material).depthTest = false;
    this.#heat.renderOrder = 5;
    this.#arrows.renderOrder = 6;
    this.group.add(this.#heat, this.#arrows);
    this.set(null);
  }

  set(overlay: DebugOverlay | null): void {
    this.group.visible = overlay !== null;
    if (!overlay) return;
    this.#setHeat(overlay.heat);
    this.#setArrows(overlay.arrows);
  }

  dispose(): void {
    for (const mesh of [this.#heat, this.#arrows]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }

  #setHeat(heat: DebugOverlay['heat']): void {
    const {size} = this.#map;
    const positions: number[] = [];
    const colours: number[] = [];
    const colour = new THREE.Color();
    for (const {tile, value} of heat) {
      const x = tile % size;
      const y = (tile / size) | 0;
      heatColour(value, colour);
      const alpha = 0.3 + 0.35 * Math.max(0, Math.min(1, value));
      for (const [dx, dy] of [
        [0.04, 0.04],
        [0.04, 0.96],
        [0.96, 0.04],
        [0.96, 0.04],
        [0.04, 0.96],
        [0.96, 0.96],
      ]) {
        const px = x + dx!;
        const pz = y + dy!;
        positions.push(px, heightAt(this.#map, px, pz) + LIFT, pz);
        colours.push(colour.r, colour.g, colour.b, alpha);
      }
    }
    replace(this.#heat, positions, colours);
  }

  #setArrows(arrows: DebugOverlay['arrows']): void {
    const positions: number[] = [];
    const colours: number[] = [];
    const put = (x: number, z: number): void => {
      positions.push(x, heightAt(this.#map, x, z) + ARROW_LIFT, z);
      colours.push(1, 1, 1, 0.9);
    };
    for (const {x0, y0, x1, y1} of arrows) {
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (length < 1e-3) continue;
      const dx = (x1 - x0) / length;
      const dz = (y1 - y0) / length;
      const head = Math.min(0.4, length * 0.5);
      const bx = x1 - dx * head;
      const bz = y1 - dz * head;
      const w = 0.05;
      put(x0 - dz * w, y0 + dx * w);
      put(bx - dz * w, bz + dx * w);
      put(bx + dz * w, bz - dx * w);
      put(x0 - dz * w, y0 + dx * w);
      put(bx + dz * w, bz - dx * w);
      put(x0 + dz * w, y0 - dx * w);
      put(x1, y1);
      put(bx + dz * head * 0.55, bz - dx * head * 0.55);
      put(bx - dz * head * 0.55, bz + dx * head * 0.55);
    }
    replace(this.#arrows, positions, colours);
  }
}

function replace(
  mesh: THREE.Mesh,
  positions: number[],
  colours: number[],
): void {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 4));
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  mesh.visible = positions.length > 0;
  mesh.frustumCulled = false;
}
