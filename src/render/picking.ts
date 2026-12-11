/**
 * The parts of a click's pick that need no graphics chip: the box a building
 * is picked by, which of the people under the pointer a click reaches, and
 * the building whose ground it is on.
 */
import * as THREE from 'three';
import {tileIdx} from '../shared/grid.ts';
import type {EntityId} from '../sim/ids/types.ts';
import type {Fog} from './fog.ts';
import type {ViewWorld} from './viewApi.ts';

/** Of its footprint, how much a building is picked across. */
const BODY_WIDTH = 0.84;
/** Of its drawn height, how much a building is picked up. */
const BODY_HEIGHT = 0.85;
/** How far past a wall a person may stand and still be in front of it, in
 * tiles: a worker at a door stands against the wall, not before it. */
const WALL_SLACK = 0.6;

/** The box a building is picked by: the walls and roof as drawn, from its
 * floor up. Tall buildings are drawn well above their footprint, so a click
 * on the roof meets this long before it meets the ground. */
export function bodyBox(
  x: number,
  y: number,
  side: number,
  floor: number,
  height: number,
  out: THREE.Box3,
): THREE.Box3 {
  const half = (side * BODY_WIDTH) / 2;
  const cx = x + side / 2;
  const cz = y + side / 2;
  out.min.set(cx - half, floor, cz - half);
  out.max.set(cx + half, floor + height * BODY_HEIGHT, cz + half);
  return out;
}

export interface Placed {
  id: number;
  x: number;
  y: number;
  z: number;
}

/**
 * The person nearest the pointer on screen, within `radius` pixels, or -1.
 * A building the ray met `wallAt` away (from the camera) hides whoever
 * stands behind it, so a click on its wall or roof is the building's even
 * with a worker drawn through it; people before it are still theirs.
 */
export function nearestPerson(
  people: Iterable<Placed>,
  camera: THREE.Camera,
  rect: {left: number; top: number; width: number; height: number},
  clientX: number,
  clientY: number,
  radius: number,
  wallAt = Infinity,
): number {
  const at = new THREE.Vector3();
  let id = -1;
  let best = radius;
  for (const u of people) {
    at.set(u.x, u.y, u.z);
    if (at.distanceTo(camera.position) > wallAt + WALL_SLACK) continue;
    at.project(camera);
    const sx = rect.left + ((at.x + 1) / 2) * rect.width;
    const sy = rect.top + ((1 - at.y) / 2) * rect.height;
    const d = Math.hypot(sx - clientX, sy - clientY);
    if (d < best) {
      best = d;
      id = u.id;
    }
  }
  return id;
}

/**
 * The building standing on a tile, for a pointer on its ground and not on
 * its walls, or -1. Only one the seat knows of (fog.ts, `knows`): ground it
 * has never seen holds nothing a pointer may name. The shell's mirror is no
 * guard, since a solo sim tells it of every building on the map.
 */
export function buildingOn(
  world: ViewWorld,
  tileX: number,
  tileY: number,
  fog: Fog,
): EntityId {
  const {map, buildings} = world;
  const standing = buildings.get(
    map.buildingAt[tileIdx(tileX, tileY, map.size)]!,
  );
  return standing && fog.knows(standing) ? standing.id : -1;
}
