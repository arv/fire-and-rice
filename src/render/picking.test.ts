/**
 * What a click reaches when buildings are drawn taller than the ground they
 * stand on, through the game's own camera.
 */
import * as THREE from 'three';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {BuildingSnap} from '../protocol/messages.ts';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout.ts';
import {previewBuilding} from '../protocol/snapshot.ts';
import {
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
} from '../sim/footprint.ts';
import * as Type from '../sim/ids/buildingTypeIdEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../sim/map.ts';
import {Camera} from './camera.ts';
import {Fog} from './fog.ts';
import {bodyBox, buildingOn, nearestPerson, type Placed} from './picking.ts';

const W = 1600;
const H = 900;
const RECT = {left: 0, top: 0, width: W, height: H};
const RADIUS = 14;

/** A keep: three tiles square at (60, 60), drawn this tall. */
const X = 60;
const Y = 60;
const SIDE = 3;
const TALL = 6;

let camera: Camera;
beforeEach(() => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), {innerWidth: W}));
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('HTMLInputElement', class {});
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: W,
    clientHeight: H,
    getBoundingClientRect: () => RECT,
  }) as unknown as HTMLCanvasElement;
  camera = new Camera(canvas, blankMap(112), false);
  camera.focusOn(X + SIDE / 2, Y + SIDE / 2);
  camera.resize();
});
afterEach(() => {
  camera.dispose();
  vi.unstubAllGlobals();
});

const box = (height = TALL) => bodyBox(X, Y, SIDE, 0, height, new THREE.Box3());

/** Where on screen a world point lands. */
function screen(x: number, y: number, z: number): {x: number; y: number} {
  const p = new THREE.Vector3(x, y, z).project(camera.three);
  return {x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H};
}

/** The ray through a screen point, and where it meets the box (or null). */
function shoot(
  px: number,
  py: number,
  b: THREE.Box3 = box(),
): {ray: THREE.Ray; distance: number | null} {
  const caster = new THREE.Raycaster();
  caster.setFromCamera(
    new THREE.Vector2((px / W) * 2 - 1, -(py / H) * 2 + 1),
    camera.three,
  );
  const at = caster.ray.intersectBox(b, new THREE.Vector3());
  return {ray: caster.ray, distance: at && at.distanceTo(caster.ray.origin)};
}

/** The ground tile a click on this point would read, were the building not
 * there to take it. */
function groundTile(px: number, py: number): {x: number; z: number} | null {
  const {ray} = shoot(px, py);
  const at = ray.intersectPlane(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
    new THREE.Vector3(),
  );
  return at && {x: Math.floor(at.x), z: Math.floor(at.z)};
}

describe('a tall building', () => {
  it('is picked on its roof, where the ground behind it reads elsewhere', () => {
    const roof = screen(X + SIDE / 2, TALL * 0.8, Y + SIDE / 2);
    expect(shoot(roof.x, roof.y).distance).not.toBeNull();
    // The ground under that very pixel is not the building's own tile.
    const tile = groundTile(roof.x, roof.y)!;
    const inside = (v: number, lo: number) => v >= lo && v < lo + SIDE;
    expect(inside(tile.x, X) && inside(tile.z, Y)).toBe(false);
  });

  it('is picked anywhere up its walls, not only at the top', () => {
    for (const h of [0.2, 0.4, 0.6, 0.8]) {
      const p = screen(X + SIDE / 2, TALL * 0.85 * h, Y + SIDE * 0.9);
      expect(shoot(p.x, p.y).distance, `at ${h}`).not.toBeNull();
    }
  });

  it('is not picked on the sky beside it or above its roof', () => {
    const roof = screen(X + SIDE / 2, TALL, Y + SIDE / 2);
    expect(shoot(roof.x, roof.y - 120).distance).toBeNull();
    expect(shoot(roof.x + 400, roof.y).distance).toBeNull();
  });

  it('is picked by the plate it stands on, however low it is drawn', () => {
    const p = screen(X + SIDE / 2, 0.05, Y + SIDE / 2);
    expect(shoot(p.x, p.y, box(0.2)).distance).not.toBeNull();
  });

  it('leaves the ground in front of it to the ground', () => {
    const p = screen(X + SIDE / 2, 0, Y + SIDE + 2);
    expect(shoot(p.x, p.y).distance).toBeNull();
  });
});

describe('people near a tall building', () => {
  it('are picked by the one nearest the pointer', () => {
    const people: Placed[] = [
      {id: 1, x: 20, y: 0.4, z: 20},
      {id: 2, x: 20.3, y: 0.4, z: 20},
    ];
    const p = screen(20.29, 0.4, 20);
    expect(nearestPerson(people, camera.three, RECT, p.x, p.y, RADIUS)).toBe(2);
    expect(nearestPerson(people, camera.three, RECT, 5, 5, RADIUS)).toBe(-1);
  });

  it('one in front of it are picked, even over the wall', () => {
    // A point on the wall, and a person on the same ray a tile nearer.
    const wall = screen(X + SIDE / 2, TALL * 0.3, Y + SIDE);
    const {ray, distance} = shoot(wall.x, wall.y);
    expect(distance).not.toBeNull();
    const at = ray.at(distance! - 1, new THREE.Vector3());
    const front: Placed = {id: 3, x: at.x, y: at.y, z: at.z};
    expect(
      nearestPerson(
        [front],
        camera.three,
        RECT,
        wall.x,
        wall.y,
        RADIUS,
        distance!,
      ),
    ).toBe(3);
  });

  it('one behind it are hidden by it: a click on the wall is the wall’s', () => {
    // Behind the keep, drawn up the screen where the roof is.
    const back: Placed = {id: 4, x: X + SIDE / 2, y: 0.4, z: Y - 2};
    const p = screen(X + SIDE / 2, TALL * 0.5, Y + SIDE * 0.5);
    const hit = shoot(p.x, p.y).distance;
    expect(hit).not.toBeNull();
    // Without the wall in the way the person would have been picked.
    const at = screen(back.x, back.y, back.z);
    expect(nearestPerson([back], camera.three, RECT, at.x, at.y, RADIUS)).toBe(
      4,
    );
    const through = shoot(at.x, at.y).distance;
    if (through !== null) {
      expect(
        nearestPerson([back], camera.three, RECT, at.x, at.y, RADIUS, through),
      ).toBe(-1);
    }
  });

  it('one standing against the wall at the door can still be picked', () => {
    const door: Placed = {id: 5, x: X + SIDE / 2, y: 0.4, z: Y + SIDE * 0.9};
    const p = screen(door.x, door.y, door.z);
    const hit = shoot(p.x, p.y).distance;
    expect(
      nearestPerson([door], camera.three, RECT, p.x, p.y, RADIUS, hit ?? 1e9),
    ).toBe(5);
  });
});

describe('a building on the ground under the pointer', () => {
  const ME = 0;
  const THEM = 1;
  /** A world with my woodcutter, a rival's camp far from it, and one scout
   * of mine, whom `scoutAt` moves; `fog` is what I have seen of it. */
  function scene() {
    const map = blankMap(96);
    const buildings = new Map<number, BuildingSnap>();
    const stand = (b: BuildingSnap): BuildingSnap => {
      buildings.set(b.id, b);
      forEachFootprintTile(footprintOf(b), (x, y) => {
        map.buildingAt[y * map.size + x] = b.id;
      });
      return b;
    };
    const mine = stand(previewBuilding(1, Type.woodcutter, ME, 20, 20));
    const theirs = stand(previewBuilding(2, Type.headquarters, THEM, 70, 70));
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    const reader = new SabReader(buffer);
    const fog = new Fog(map.size, ME);
    let seq = 0;
    const scoutAt = (
      x: number,
      y: number,
      standing: Iterable<BuildingSnap> = buildings.values(),
    ): void => {
      writer.publish(
        [
          {
            id: 9,
            x,
            y,
            maxHp: 40,
            kind: U.settler,
            owner: ME,
            hpPct: 255,
            action: 0,
            order: 0,
            profession: 0,
            carryGood: 0,
            carryCount: 0,
            secondGood: 0,
            secondCount: 0,
            rank: 0,
            ammo: 0,
            facing: 0,
            targetDist: 0,
            flags: 0,
          },
        ],
        ++seq,
      );
      reader.poll(seq);
      fog.update(reader.latest, standing);
    };
    const world = {map, buildings};
    /** What a pointer on the middle of its ground names. */
    const on = (b: BuildingSnap): number => {
      const {x, y} = footprintCentre(footprintOf(b));
      return buildingOn(world, Math.floor(x), Math.floor(y), fog);
    };
    return {fog, mine, theirs, on, scoutAt, world};
  }

  it('is not named while the seat has never seen its ground', () => {
    const {fog, theirs, on, scoutAt} = scene();
    scoutAt(22, 26);
    expect(fog.hasSeen(theirs.x + 1, theirs.y + 1)).toBe(false);
    expect(on(theirs)).toBe(-1);
  });

  it('is named once any of its ground has been seen, and from then on', () => {
    const {fog, theirs, on, scoutAt} = scene();
    // Near enough to see its west wall and no further in.
    scoutAt(theirs.x - 4, theirs.y + 1.5);
    expect(fog.canSee(theirs.x, theirs.y + 1)).toBe(true);
    expect(fog.canSee(theirs.x + 1, theirs.y + 1)).toBe(false);
    expect(on(theirs)).toBe(theirs.id);
    scoutAt(22, 26);
    expect(fog.canSee(theirs.x, theirs.y + 1)).toBe(false);
    expect(on(theirs)).toBe(theirs.id);
  });

  it('is named if it is the seat’s own, and where there is no building, none is', () => {
    const {mine, on, scoutAt, world, fog} = scene();
    // Told of no building, so that mine lights nothing: it is still mine.
    scoutAt(60, 20, []);
    expect(fog.hasSeen(mine.x, mine.y)).toBe(false);
    expect(on(mine)).toBe(mine.id);
    expect(buildingOn(world, 40, 40, fog)).toBe(-1);
  });

  it('is named wherever it stands while no fog is drawn', () => {
    const {fog, theirs, on, scoutAt} = scene();
    // The editor's: no sim has published.
    expect(on(theirs)).toBe(theirs.id);
    scoutAt(22, 26);
    expect(on(theirs)).toBe(-1);
    // A match that is over.
    fog.setOpen(true);
    expect(on(theirs)).toBe(theirs.id);
  });

  it('follows the seat being watched', () => {
    const {fog, mine, theirs, on, scoutAt} = scene();
    scoutAt(22, 26);
    // Its own before it has seen anything, and nothing of mine.
    fog.watch(THEM);
    expect(on(theirs)).toBe(theirs.id);
    expect(on(mine)).toBe(-1);
    scoutAt(22, 26);
    expect(on(theirs)).toBe(theirs.id);
    expect(on(mine)).toBe(-1);
  });
});
