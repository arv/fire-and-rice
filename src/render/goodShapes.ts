/**
 * A stand-in object for every good. Each is told apart by outline as much as
 * by colour, because zoomed out it is a few pixels. All are modelled in
 * tiles, resting on y = 0, long side along x, and fit a cell of CELL_WIDTH by
 * CELL_DEPTH, so that any of them stacks in a pile or rides on a back.
 */
import * as THREE from 'three';
import {GOOD_IDS} from '../sim/defs/goods.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../sim/ids/types.ts';
import {bar, box, drum, lump, merge, paint} from './geometry.ts';

export const CELL_WIDTH = 0.32;
export const CELL_DEPTH = 0.24;

const WOOD = 0x7a5230;
const IRON = 0x5d666f;

/** A round log or bale, with paler ends. */
function roll(
  colour: number,
  end: number,
  radius: number,
  length: number,
  y = 0,
  z = 0,
): THREE.BufferGeometry[] {
  return [
    bar(colour, radius, length, 0, y, z),
    bar(end, radius * 0.72, 0.012, length / 2 + 0.004, y + radius * 0.28, z, 7),
    bar(
      end,
      radius * 0.72,
      0.012,
      -length / 2 - 0.004,
      y + radius * 0.28,
      z,
      7,
    ),
  ];
}

/** A tool: a long handle lying down, with `head` at its far end. */
function tool(...head: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  return [box(WOOD, 0.3, 0.035, 0.035, -0.01, 0), ...head];
}

function sack(colour: number, tie: number): THREE.BufferGeometry[] {
  return [
    lump(colour, 0.12, 0, 0, 0, 0.8),
    drum(tie, 0.035, 0.05, 0.05, 0, 0.15),
  ];
}

function parts(good: GoodId): THREE.BufferGeometry[] {
  switch (good) {
    case Good.log:
      return roll(0x8a5a2b, 0xd9b27a, 0.065, 0.32);
    case Good.stone:
      return [box(0xb9bab4, 0.2, 0.13, 0.17)];
    case Good.charcoal:
      return [
        lump(0x1d1b1c, 0.08, -0.08, 0, 0.02),
        lump(0x2c2a2c, 0.085, 0.06, 0, -0.04),
        lump(0x151415, 0.065, 0.05, 0.05, 0.04),
      ];
    case Good.ash:
      return sack(0x9a9890, 0x5d5b55);
    case Good.rice:
      // A straw rice bale, roped.
      return [
        ...roll(0xe8d9a0, 0xfdf6dc, 0.095, 0.24),
        bar(0x8a6a2c, 0.1, 0.03, -0.06, -0.005, 0, 7),
        bar(0x8a6a2c, 0.1, 0.03, 0.06, -0.005, 0, 7),
      ];
    case Good.straw:
      return [
        bar(0xe0b93e, 0.05, 0.3, 0, 0, -0.05),
        bar(0xcfa62f, 0.05, 0.3, 0, 0, 0.05),
        bar(0xf0cf5c, 0.05, 0.3, 0, 0.065, 0),
        box(0x7d5c1f, 0.04, 0.13, 0.19),
      ];
    case Good.fish:
      return [
        lump(0x8cc3da, 0.12, 0.02, 0, 0, 0.45).scale(1.15, 1, 0.65),
        paint(new THREE.ConeGeometry(0.06, 0.1, 3), 0x5f9cb8)
          .rotateZ(-Math.PI / 2)
          .scale(1, 0.4, 1)
          .translate(-0.16, 0.045, 0),
      ];
    case Good.ironSand:
      return [
        drum(0x4b2f27, 0, 0.14, 0.14, 0, 0, 0, 9),
        lump(0xa8623f, 0.03, 0.05, 0.05, 0.05),
      ];
    case Good.sulfur:
      return [
        drum(0xe6d52f, 0, 0.12, 0.13, -0.03, 0, 0, 6),
        lump(0xfff06a, 0.06, 0.09, 0, 0.03),
      ];
    case Good.pigIron:
      return [
        box(0x454d57, 0.26, 0.07, 0.08, 0, 0, -0.045),
        box(0x59626d, 0.26, 0.07, 0.08, 0, 0, 0.045),
      ];
    case Good.steel:
      return [
        box(0xaac2da, 0.22, 0.08, 0.13),
        box(0xe6f1fb, 0.19, 0.012, 0.1, 0, 0.08),
      ];
    case Good.axe:
      return tool(box(IRON, 0.07, 0.04, 0.15, 0.13, 0, 0.05));
    case Good.shovel:
      return tool(box(IRON, 0.11, 0.025, 0.12, 0.15, 0));
    case Good.pick:
      return tool(
        box(IRON, 0.045, 0.045, 0.24, 0.13, 0),
        box(IRON, 0.07, 0.04, 0.05, 0.13, 0),
      );
    case Good.sickle:
      return tool(
        paint(new THREE.TorusGeometry(0.09, 0.016, 4, 10, Math.PI), IRON)
          .rotateX(Math.PI / 2)
          .rotateY(-Math.PI / 2)
          .translate(0.14, 0.025, 0),
      );
    case Good.net:
      return [
        paint(new THREE.TorusGeometry(0.1, 0.018, 4, 9), 0x6fa8a0)
          .rotateX(Math.PI / 2)
          .translate(0.03, 0.02, 0),
        box(0x6fa8a0, 0.2, 0.014, 0.014, 0.03, 0.012),
        box(0x6fa8a0, 0.014, 0.014, 0.2, 0.03, 0.012),
        box(WOOD, 0.14, 0.03, 0.03, -0.12, 0),
      ];
    case Good.hammer:
      return tool(box(IRON, 0.08, 0.08, 0.16, 0.13, 0));
    case Good.spear:
      return [
        box(WOOD, 0.46, 0.025, 0.025, -0.04, 0.01),
        paint(new THREE.ConeGeometry(0.035, 0.11, 4), 0xdfe6ee)
          .rotateZ(-Math.PI / 2)
          .translate(0.24, 0.022, 0),
        box(0xa33a2a, 0.03, 0.05, 0.05, 0.17, 0),
      ];
    case Good.armour:
      return [
        box(0xa82f27, 0.18, 0.16, 0.13),
        box(0x2a2224, 0.19, 0.025, 0.14, 0, 0.06),
        box(0xd9a441, 0.07, 0.035, 0.135, 0, 0.115),
        box(0xa82f27, 0.07, 0.05, 0.14, -0.12, 0.1),
        box(0xa82f27, 0.07, 0.05, 0.14, 0.12, 0.1),
      ];
    case Good.matchlock:
      return [
        bar(0x2e3238, 0.022, 0.36, 0.05, 0.02, 0),
        box(0x6b3f22, 0.16, 0.075, 0.05, -0.15, 0),
        box(0x6b3f22, 0.2, 0.025, 0.04, 0.02, 0),
      ];
    case Good.sword:
      return [
        box(0xeef3fa, 0.28, 0.02, 0.035, 0.05, 0.015),
        box(0x2b2326, 0.11, 0.045, 0.045, -0.15, 0.002),
        box(0xd9a441, 0.02, 0.055, 0.09, -0.09, 0),
      ];
    case Good.horse:
      return [
        box(0x8b5e3c, 0.2, 0.08, 0.09, -0.02, 0.09),
        box(0x8b5e3c, 0.06, 0.13, 0.07, 0.09, 0.13),
        box(0x8b5e3c, 0.1, 0.06, 0.065, 0.13, 0.21),
        box(0x35231a, 0.03, 0.09, 0.075, -0.13, 0.08),
        box(0x35231a, 0.04, 0.09, 0.09, -0.09, 0),
        box(0x35231a, 0.04, 0.09, 0.09, 0.06, 0),
      ];
    case Good.sake:
      // A straw-wrapped cask.
      return [
        drum(0xf3efe2, 0.095, 0.095, 0.18),
        drum(0x9a2f2a, 0.1, 0.1, 0.035, 0, 0.035),
        drum(0x9a2f2a, 0.1, 0.1, 0.025, 0, 0.12),
        drum(0xc9a15e, 0.085, 0.085, 0.015, 0, 0.18),
      ];
    case Good.saltpetre:
      return [
        drum(0xf4f6ff, 0, 0.06, 0.18, -0.05, 0, 0, 5),
        drum(0xdbe4f7, 0, 0.05, 0.13, 0.07, 0, 0.04, 5),
        drum(0xdbe4f7, 0, 0.045, 0.1, 0.04, 0, -0.07, 5),
      ];
    case Good.gunpowder:
      return [
        drum(0x2f2a2a, 0.09, 0.09, 0.16),
        drum(0xc9362c, 0.095, 0.095, 0.04, 0, 0.06),
      ];
    case Good.tea:
      return [box(0x3f7d34, 0.19, 0.14, 0.17), box(0xe9e0c4, 0.2, 0.145, 0.04)];
    case Good.coin:
      return [
        drum(0xf2c230, 0.07, 0.07, 0.08, -0.07, 0, 0.02, 10),
        drum(0xffd95c, 0.07, 0.07, 0.05, 0.07, 0, -0.02, 10),
      ];
  }
}

export function goodGeometry(good: GoodId): THREE.BufferGeometry {
  return merge(parts(good));
}

/** Each good's height, for stacking one on another. */
export function goodHeights(): number[] {
  const out: number[] = [0];
  for (const good of GOOD_IDS) {
    const g = goodGeometry(good);
    g.computeBoundingBox();
    out[good] = g.boundingBox!.max.y;
    g.dispose();
  }
  return out;
}
