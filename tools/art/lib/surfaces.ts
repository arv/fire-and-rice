/**
 * Materials drawn by code, for what the pack does not have: thatch and
 * shingle roofs, and the plain surfaces of the few code-built blocks.
 */
import * as THREE from 'three';
import {GLAZE} from '../../../src/render/art/roughness.ts';
import type {PaintName} from '../paint/surfacePaint.ts';
import {paintedMap} from '../paint/surfacePaint.ts';
import type {RoofKind, Surface} from '../recipes/types.ts';
import type {ArtLibrary} from './artLibrary.ts';

const SURFACE_COLOURS: Record<Surface, number> = {
  earth: 0x8a7150,
  mud: 0x5e4b34,
  clay: 0xa4795a,
  charred: 0x2c2825,
  water: 0x4a86a0,
  straw: 0xc9a94f,
  wood: 0x6e4b2e,
  stone: 0x726f64,
  cutwood: 0xc89a5c,
  // Dried bamboo, and the dark palm rope it is lashed with.
  bamboo: 0xa9a274,
  rope: 0x3d2f20,
  vermilion: 0xb23a22,
  cloth: 0xe8e0cc,
  ice: 0xaebbca,
};

const surfaces = new Map<Surface, THREE.Material>();

/** The surfaces the painted style gives a painting, over a warmer color. */
const PAINTED: Partial<Record<Surface, [PaintName, number]>> = {
  wood: ['timber', 0x7a4f2a],
  earth: ['timber', 0x5e3c20],
  cutwood: ['timber', 0xc28f4e],
  straw: ['thatch', 0xcc9438],
  cloth: ['plaster', 0xcdb98c],
};
const painted = new Map<Surface, THREE.Material>();

export function surfaceMaterial(
  surface: Surface,
  paint = false,
): THREE.Material {
  const recipe = paint ? PAINTED[surface] : undefined;
  if (recipe) {
    let material = painted.get(surface);
    if (!material) {
      material = new THREE.MeshLambertMaterial({
        map: paintedMap(...recipe),
        flatShading: true,
      });
      painted.set(surface, material);
    }
    return material;
  }
  let material = surfaces.get(surface);
  if (!material) {
    material = new THREE.MeshLambertMaterial({
      color: SURFACE_COLOURS[surface],
      flatShading: true,
    });
    surfaces.set(surface, material);
  }
  return material;
}

let glaze: THREE.DataTexture | null = null;

/** A white picture that the game draws smooth, for lacquer and polished metal
 * whose colour is their own (src/render/art/roughness.ts). */
export function glazed(): THREE.Texture {
  if (!glaze) {
    glaze = new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1);
    glaze.name = GLAZE;
    glaze.colorSpace = THREE.SRGBColorSpace;
    glaze.needsUpdate = true;
  }
  return glaze;
}

/** A repeatable pseudo-random stream, so textures look the same each load. */
function stream(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** One texture tile covers two metres by two. */
function drawn(
  paint: (g: CanvasRenderingContext2D, side: number) => void,
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  paint(canvas.getContext('2d')!, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function thatchTexture(): THREE.Texture {
  const random = stream(7);
  return drawn((g, side) => {
    g.fillStyle = '#a88d55';
    g.fillRect(0, 0, side, side);
    for (let i = 0; i < 2600; i++) {
      const light = 40 + random() * 30;
      g.strokeStyle = `hsl(${36 + random() * 10} 42% ${light}%)`;
      g.lineWidth = 1 + random() * 2;
      const x = random() * side;
      const y = random() * side;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + random() * 6 - 3, y + 8 + random() * 18);
      g.stroke();
    }
    // The shadow under each course of straw.
    for (let y = 0; y < side; y += side / 3) {
      g.fillStyle = 'rgba(60, 42, 20, 0.35)';
      g.fillRect(0, y, side, 7);
    }
  });
}

function shingleTexture(): THREE.Texture {
  const random = stream(11);
  return drawn((g, side) => {
    const rows = 6;
    const high = side / rows;
    for (let row = 0; row < rows; row++) {
      let x = row % 2 ? -14 : 0;
      while (x < side) {
        const wide = 24 + random() * 16;
        g.fillStyle = `hsl(${24 + random() * 8} 26% ${30 + random() * 14}%)`;
        g.fillRect(x, row * high, wide - 2, high);
        x += wide;
      }
      g.fillStyle = 'rgba(25, 15, 8, 0.55)';
      g.fillRect(0, row * high, side, 5);
    }
  });
}

const gableWalls = new Map<string, THREE.Material>();

/** A pack wall material that shows from both sides, for roof gables. */
export function gableMaterial(
  library: ArtLibrary,
  name: string,
): THREE.Material {
  let material = gableWalls.get(name);
  if (!material) {
    material = library.material(name).clone();
    material.side = THREE.DoubleSide;
    gableWalls.set(name, material);
  }
  return material;
}

const roofs = new Map<RoofKind, THREE.Material>();

export function roofMaterial(
  library: ArtLibrary,
  kind: RoofKind,
): THREE.Material {
  if (kind === 'tile') return library.material('MI_Roof_01');
  let material = roofs.get(kind);
  if (!material) {
    material = new THREE.MeshLambertMaterial({
      map: kind === 'thatch' ? thatchTexture() : shingleTexture(),
      side: THREE.DoubleSide,
    });
    roofs.set(kind, material);
  }
  return material;
}
