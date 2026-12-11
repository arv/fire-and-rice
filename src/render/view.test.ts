/** The parts of the view that need no graphics chip. */
import * as THREE from 'three';
import {describe, expect, it, vi} from 'vitest';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout.ts';
import type {UnitRow} from '../protocol/sabLayout.ts';
import {previewBuilding} from '../protocol/snapshot.ts';
import {GOOD_IDS} from '../sim/defs/goods.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as Type from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../sim/map.ts';
import {delivered} from './buildings.ts';
import {Camera, MAX_DISTANCE, wholeMapDistance} from './camera.ts';
import {Fog} from './fog.ts';
import {heightAt, heightRange, rayGround} from './heights.ts';
import {iconOf} from './icons.ts';
import {markerFor} from './markerChoice.ts';
import {layPile, OUTPUT_PILE, type PileSpec} from './piles.ts';

/** As much of a canvas as the camera asks of it, outside a browser. */
function fakeCanvas(): HTMLCanvasElement {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {fullscreenElement: null}),
  );
  return Object.assign(new EventTarget(), {
    clientWidth: 1600,
    clientHeight: 1000,
  }) as unknown as HTMLCanvasElement;
}

describe('ground heights', () => {
  const map = blankMap(64);
  const at = (x: number, y: number): number => y * map.size + x;
  map.height[at(10, 10)] = 2;

  it('is flat where the tiles are, and rises to a high one', () => {
    expect(heightAt(map, 30.5, 30.5)).toBe(0);
    expect(heightAt(map, 10.5, 10.5)).toBeCloseTo(0.5);
    expect(heightAt(map, 10, 10)).toBeCloseTo(0.5);
  });

  it('meets a slanted ray where the ground is drawn', () => {
    const range = heightRange(map);
    const origin = {x: 10.5, y: 20, z: 24.5};
    const dir = {x: 0, y: -20, z: -14};
    const hit = rayGround(map, origin, dir, range)!;
    const t = (hit.y - origin.z) / dir.z;
    expect(origin.y + dir.y * t).toBeCloseTo(heightAt(map, hit.x, hit.y), 2);
  });

  it('misses beyond the grid', () => {
    const origin = {x: -50, y: 20, z: -50};
    const range = heightRange(map);
    expect(rayGround(map, origin, {x: 0, y: -1, z: 0}, range)).toBeNull();
  });
});

describe('piles', () => {
  /** A good three to a row of the pile, four high. */
  const plain = (): PileSpec => ({
    width: OUTPUT_PILE.width / 3,
    depth: 0.24,
    step: 0.1,
    abreast: 1,
    layers: 4,
  });

  it('draws one object for each good, each kind in its own columns', () => {
    const items = layPile({[Good.log]: 6, [Good.stone]: 1}, OUTPUT_PILE, plain);
    expect(items.filter(i => i.good === Good.log)).toHaveLength(6);
    expect(items.filter(i => i.good === Good.stone)).toHaveLength(1);
    const columns = new Set(items.map(i => `${i.good}:${i.along}:${i.out}`));
    expect(columns.size).toBe(3);
    const places = new Set(items.map(i => `${i.along}:${i.out}:${i.level}`));
    expect(places.size).toBe(7);
  });

  it('builds a column up so that the last laid is in reach from outside', () => {
    for (const abreast of [1, 2, 3, 4, 6]) {
      for (const layers of [1, 2, 3, 4]) {
        const spec = {width: 0.9, depth: 0.1, step: 0.1, abreast, layers};
        const all = layPile(
          {[Good.log]: abreast * layers},
          OUTPUT_PILE,
          () => spec,
        );
        expect(all).toHaveLength(abreast * layers);
        // One column, and one to a place in it.
        const across = (i: (typeof all)[number]): number =>
          Math.round((i.out - all[0]!.out) / spec.depth);
        const cell = (i: (typeof all)[number]): string =>
          `${across(i)}:${i.level}`;
        expect(new Set(all.map(cell)).size).toBe(all.length);
        // No higher than it may be, and no farther out.
        expect(Math.max(...all.map(i => i.level))).toBe(layers - 1);
        expect(Math.max(...all.map(across))).toBe(abreast - 1);
        for (let count = 1; count <= all.length; count++) {
          // A pile of fewer is the first of them: nothing moves as it grows.
          const items = layPile({[Good.log]: count}, OUTPUT_PILE, () => spec);
          expect(items.map(cell)).toEqual(all.slice(0, count).map(cell));
          const last = items[count - 1]!;
          // It lies on another, or on the ground.
          expect(
            last.level === 0 ||
              items.some(
                i =>
                  i.level === last.level - 1 &&
                  cell(i).startsWith(`${cell(last).split(':')[0]}:`),
              ),
          ).toBe(true);
          // Nothing lies over it, and at most one of its fellows between it
          // and whoever stands before the pile.
          const beyond = items.filter(
            i => i !== last && i.out > last.out + spec.depth / 2,
          );
          expect(
            items.some(i => i.out === last.out && i.level > last.level),
          ).toBe(false);
          expect(
            Math.max(last.out, ...beyond.map(i => i.out)) - last.out,
          ).toBeLessThan(spec.depth * 1.5);
        }
      }
    }
  });

  it('stops at the most a pile may show', () => {
    expect(layPile({[Good.rice]: 500}, OUTPUT_PILE, plain)).toHaveLength(
      OUTPUT_PILE.most,
    );
  });

  it('stacks goods of any size, one to a place', () => {
    const wide = {width: 0.25, depth: 0.1, step: 0.1, abreast: 3, layers: 2};
    const deep = {width: 0.2, depth: 0.6, step: 0.5, abreast: 1, layers: 1};
    const items = layPile(
      {[Good.log]: 8, [Good.horse]: 6},
      OUTPUT_PILE,
      good => (good === Good.horse ? deep : wide),
    );
    expect(items.filter(i => i.good === Good.log)).toHaveLength(8);
    expect(items.filter(i => i.good === Good.horse)).toHaveLength(6);
    const places = new Set(
      items.map(i => `${i.along.toFixed(3)}:${i.out.toFixed(3)}:${i.level}`),
    );
    expect(places.size).toBe(14);
    // One layer of them is one layer: a seventh would start a column.
    const horses = items.filter(i => i.good === Good.horse);
    expect(horses.map(i => i.level)).toEqual([0, 0, 0, 0, 0, 0]);
    for (const item of items) {
      expect(Math.abs(item.along)).toBeLessThan(OUTPUT_PILE.width / 2);
    }
    // No later row reaches back into the things before it.
    const logsReach = Math.max(
      ...items.filter(i => i.good === Good.log).map(i => i.out),
    );
    const lastRow = Math.max(...items.map(i => i.out));
    expect(lastRow - deep.depth / 2).toBeGreaterThanOrEqual(
      logsReach - deep.depth / 2,
    );
  });

  it('counts a site’s delivered materials as its cost less its needs', () => {
    const site = previewBuilding(1, Type.charcoalKiln, 0, 5, 5);
    expect(delivered({...site, needs: {[Good.log]: 1}})).toEqual({
      [Good.log]: 1,
      [Good.stone]: 1,
    });
  });
});

describe('goods', () => {
  it('have an icon each', () => {
    for (const good of GOOD_IDS) {
      const icon = iconOf(good);
      expect(icon.fill ?? icon.line).toBeTruthy();
    }
  });
});

describe('camera limits', () => {
  it('holds all four corners of the play square at the editor’s limit', () => {
    for (const aspect of [0.75, 1.6, 2.4]) {
      for (const heading of [0, 45, 90, 135, 180].map(
        d => (d * Math.PI) / 180,
      )) {
        const camera = new Camera(fakeCanvas(), blankMap(144), true);
        camera.three.aspect = aspect;
        camera.three.updateProjectionMatrix();
        camera.focusOn(112, 112);
        camera.setHeading(heading);
        camera.setDistance(Infinity);
        for (const [x, z] of [
          [40, 40],
          [184, 40],
          [40, 184],
          [184, 184],
        ]) {
          const at = new THREE.Vector3(x, 0, z).project(camera.three);
          expect(Math.abs(at.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(at.y)).toBeLessThanOrEqual(1);
        }
        camera.dispose();
      }
    }
  });

  it('keeps the editor’s limit as the camera turns, whichever way it turns', () => {
    const degrees = (d: number): number => (d * Math.PI) / 180;
    const camera = new Camera(fakeCanvas(), blankMap(144), true);
    const limit = (heading: number): number =>
      wholeMapDistance(144, camera.three.aspect, heading);
    camera.focusOn(112, 112);
    // All the way out stays all the way out: the whole map stays in view.
    camera.setHeading(0);
    camera.setDistance(Infinity);
    camera.setHeading(degrees(45));
    expect(camera.distance).toBeCloseTo(limit(degrees(45)), 9);
    // And no further out than the new heading allows.
    camera.setHeading(0);
    expect(camera.distance).toBeCloseTo(limit(0), 9);
    // A step's turn, eased, the same.
    camera.turn(3);
    for (let i = 0; i < 40; i++) camera.step(0.1);
    expect(camera.heading).toBeCloseTo(degrees(45), 9);
    expect(camera.distance).toBeCloseTo(limit(degrees(45)), 9);
    // Short of the limit, a turn leaves the distance be.
    camera.setDistance(60);
    camera.setHeading(0);
    expect(camera.distance).toBe(60);
    camera.dispose();
  });

  it('lets the editor, and only it, out to the whole map', () => {
    expect(wholeMapDistance(144, 16 / 9)).toBeGreaterThan(MAX_DISTANCE * 2);
    expect(wholeMapDistance(16, 16 / 9)).toBe(MAX_DISTANCE);
  });
});

describe('idle markers', () => {
  const b = previewBuilding(1, Type.charcoalKiln, 0, 5, 5);

  it('shows nothing over a building at work', () => {
    expect(markerFor(b)).toBeNull();
  });

  it('shows the good that is missing', () => {
    const idle = {...b, status: Status.noInput, missing: Good.log};
    expect(markerFor(idle)).toEqual({tone: 'need', icon: Good.log});
  });

  it('marks uncollected goods apart, with the one there is most of', () => {
    const full = {
      ...b,
      status: Status.outputFull,
      outputs: {[Good.ash]: 2, [Good.charcoal]: 6},
    };
    expect(markerFor(full)).toEqual({tone: 'full', icon: Good.charcoal});
  });

  it('has an answer for every status', () => {
    for (const status of Object.values(Status)) {
      expect(() => markerFor({...b, status})).not.toThrow();
      if (status !== Status.ok) {
        expect(markerFor({...b, status})).not.toBeNull();
      }
    }
  });
});

describe('fog', () => {
  const unit = (x: number, y: number, owner: number): UnitRow => ({
    id: owner + 1,
    x,
    y,
    maxHp: 40,
    kind: U.settler,
    owner,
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
  });

  it('is off until a sim publishes, as in the editor', () => {
    const fog = new Fog(96, 0);
    fog.update(new SabReader(new ArrayBuffer(SAB_BYTES)).latest, []);
    expect(fog.on).toBe(false);
    expect(fog.canSee(5, 5)).toBe(true);
  });

  it('hands its grids out only while it draws any', () => {
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    const reader = new SabReader(buffer);
    const fog = new Fog(96, 0);
    expect(fog.grids()).toBeNull();
    writer.publish([unit(20, 20, 0)], 1);
    reader.poll(0);
    fog.update(reader.latest, []);
    const first = fog.grids()!;
    expect(first.visible[20 * 96 + 20]).toBe(1);
    expect(first.explored[20 * 96 + 20]).toBe(1);
    fog.update(reader.latest, []);
    expect(fog.grids()!.revision).toBeGreaterThan(first.revision);
  });

  it('lights what the viewer’s own units see, and remembers it', () => {
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    const reader = new SabReader(buffer);
    const fog = new Fog(96, 0);
    writer.publish([unit(20, 20, 0), unit(60, 60, 1)], 1);
    reader.poll(0);
    fog.update(reader.latest, []);
    expect(fog.canSee(21, 20)).toBe(true);
    expect(fog.canSee(60, 60)).toBe(false);

    writer.publish([unit(40, 20, 0)], 2);
    reader.poll(1);
    fog.update(reader.latest, []);
    expect(fog.canSee(21, 20)).toBe(false);
    expect(fog.hasSeen(21, 20)).toBe(true);
    expect(fog.hasSeen(80, 80)).toBe(false);
  });

  it('lights round the viewer’s buildings and takes in explored ground', () => {
    const buffer = new ArrayBuffer(SAB_BYTES);
    new SabWriter(buffer).publish([], 1);
    const reader = new SabReader(buffer);
    reader.poll(0);
    const explored = new Uint8Array(96 * 96);
    explored[80 * 96 + 80] = 1;
    const fog = new Fog(96, 0, explored);
    fog.update(reader.latest, [
      previewBuilding(1, Type.headquarters, 0, 30, 30),
      previewBuilding(2, Type.headquarters, 1, 60, 30),
    ]);
    expect(fog.canSee(31, 31)).toBe(true);
    expect(fog.canSee(61, 31)).toBe(false);
    expect(fog.hasSeen(80, 80)).toBe(true);
  });

  it('watches another seat by what it is told of it, and with no fog', () => {
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    const reader = new SabReader(buffer);
    const fog = new Fog(96, 0);
    const at = (x: number): void => {
      writer.publish([unit(x, 20, 0), unit(x, 70, 1)], x);
      reader.poll(x);
      fog.update(reader.latest, []);
    };
    at(20);
    expect(fog.setOpen(true)).toBe(true);
    at(40);
    expect(fog.grids()).toBeNull();
    expect(fog.canSee(80, 5)).toBe(true);
    // The other seat's memory is its keeper's (the sim's), not the fog's.
    fog.watch(1);
    expect(fog.setOpen(false)).toBe(true);
    at(60);
    expect(fog.canSee(60, 70)).toBe(true);
    expect(fog.canSee(60, 20)).toBe(false);
    expect(fog.hasSeen(40, 70)).toBe(false);
    const explored = new Uint8Array(96 * 96);
    explored[70 * 96 + 40] = 1;
    fog.remember(explored);
    expect(fog.hasSeen(40, 70)).toBe(true);
    expect(fog.hasSeen(40, 20)).toBe(false);
    // Nor is the first seat's kept for its return.
    fog.watch(0);
    at(61);
    expect(fog.canSee(61, 20)).toBe(true);
    expect(fog.hasSeen(40, 20)).toBe(false);
    expect(fog.hasSeen(40, 70)).toBe(false);
  });
  it('sees a rival’s building while any of its ground is in sight, and knows of it from then on', () => {
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    const reader = new SabReader(buffer);
    const fog = new Fog(96, 0);
    const mine = previewBuilding(1, Type.woodcutter, 0, 20, 20);
    const theirs = previewBuilding(2, Type.headquarters, 1, 60, 30);
    const far = previewBuilding(3, Type.headquarters, 1, 80, 80);
    // No sim has published: nothing is hidden.
    expect([fog.sees(far), fog.knows(far)]).toEqual([true, true]);
    let seq = 0;
    const scoutAt = (x: number, y: number): void => {
      writer.publish([unit(x, y, 0)], ++seq);
      reader.poll(seq);
      // Without the buildings, so that mine lights nothing.
      fog.update(reader.latest, []);
    };
    // Near enough to see its west wall and no further in.
    scoutAt(theirs.x - 4, theirs.y + 1.5);
    expect(fog.canSee(theirs.x + 1, theirs.y + 1)).toBe(false);
    expect([fog.sees(theirs), fog.knows(theirs)]).toEqual([true, true]);
    expect([fog.sees(far), fog.knows(far)]).toEqual([false, false]);
    scoutAt(40, 60);
    expect([fog.sees(theirs), fog.knows(theirs)]).toEqual([false, true]);
    // Its own it sees and knows, on ground it has never lit.
    expect(fog.hasSeen(mine.x, mine.y)).toBe(false);
    expect([fog.sees(mine), fog.knows(mine)]).toEqual([true, true]);
  });

  it('counts no ground beyond the grid as a building’s', () => {
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    const reader = new SabReader(buffer);
    const size = 96;
    const fog = new Fog(size, 0);
    // Over the east edge: the tiles past it are not the next rows' first.
    const east = previewBuilding(1, Type.headquarters, 1, size - 1, 40);
    // Over the west edge: nor are those before it the rows' last above.
    const west = previewBuilding(2, Type.headquarters, 1, -3, 70);
    // Over the north and south edges, where there are no rows at all.
    const north = previewBuilding(3, Type.headquarters, 1, 50, -9);
    const south = previewBuilding(4, Type.headquarters, 1, 50, size + 4);
    writer.publish([unit(1.5, 42.5, 0), unit(size - 1.5, 70.5, 0)], 1);
    reader.poll(1);
    fog.update(reader.latest, []);
    expect(fog.canSee(0, 41)).toBe(true);
    expect(fog.canSee(size - 1, 40)).toBe(false);
    expect(fog.canSee(size - 1, 69)).toBe(true);
    expect(fog.canSee(0, 70)).toBe(false);
    for (const over of [east, west, north, south]) {
      expect([fog.sees(over), fog.knows(over)]).toEqual([false, false]);
    }
  });
});
