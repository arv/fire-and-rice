/**
 * The yards of the trades of the fire hold their work where the workers'
 * motions reach for it (tools/art/recipes/fireWork.ts), and leave the workers
 * room to stand and to walk.
 */
import {describe, expect, it} from 'vitest';
import charcoalKiln from '../designs/buildings/charcoalKiln.ts';
import powderMill from '../designs/buildings/powderMill.ts';
import smithy from '../designs/buildings/smithy.ts';
import swordsmith from '../designs/buildings/swordsmith.ts';
import tatara from '../designs/buildings/tatara.ts';
import {FIRE_WORK, fromPlace} from './fireWork.ts';
import type {BuildingRecipe, Part, Vec3, WorkPlace} from './types.ts';

const marks = (recipe: BuildingRecipe): WorkPlace[] => [recipe.post!].flat();

/** The first place the worker makes this one of its trade's motions at. */
function markOf(recipe: BuildingRecipe, work: number): WorkPlace {
  const mark = marks(recipe).find(place => (place.work ?? 0) === work);
  expect(mark).toBeDefined();
  return mark!;
}

/** The pack's piece of this name nearest to a spot on the ground. */
function nearest(recipe: BuildingRecipe, name: string, [x, , z]: Vec3) {
  const found = recipe.parts
    .filter(part => 'piece' in part && part.piece === name)
    .map(part => part as Extract<Part, {piece: string}>)
    .sort(
      (a, b) =>
        Math.hypot(a.at[0] - x, a.at[2] - z) -
        Math.hypot(b.at[0] - x, b.at[2] - z),
    )[0];
  expect(found).toBeDefined();
  return found!;
}

const flat = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** How near the straight walk from `a` to `b` comes to a point. */
function walkTo(
  a: readonly [number, number],
  b: readonly [number, number],
  [x, , z]: Vec3,
): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const long = dx * dx + dz * dz;
  const u = long
    ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / long))
    : 0;
  return Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z);
}

describe.each([charcoalKiln, tatara, smithy, swordsmith, powderMill])(
  'the yard of the $key',
  recipe => {
    const places = marks(recipe);
    /** What stands on the ground, by where it is set down. Flat on it, or
     * the furnace's own bellows the smelter stands on, are no obstacle. */
    const standing = recipe.parts.filter(
      (part): part is Extract<Part, {at: Vec3}> =>
        'at' in part &&
        part.at[1] < 0.9 &&
        !('roof' in part) &&
        !('darkRoom' in part && part.darkRoom) &&
        !(
          'piece' in part &&
          /Tongs|Plank|Grass_Clump|Floor_01|Pole_01/.test(part.piece)
        ) &&
        !('block' in part && part.block === 'dome' && part.size[1] < 0.1),
    );

    it('keeps its worker inside its own ground', () => {
      const half = recipe.size * 2 - 0.1;
      for (const {x, z} of places) {
        expect(Math.abs(x)).toBeLessThan(half);
        expect(Math.abs(z)).toBeLessThan(half);
      }
    });

    it('stands its worker clear of everything', () => {
      for (const place of places.filter(place => !place.up)) {
        for (const part of standing) {
          expect(
            flat([place.x, 0, place.z], part.at),
            JSON.stringify(part),
          ).toBeGreaterThan(0.33);
        }
      }
    });

    it('leaves the way in from the door clear', () => {
      const first = places[0]!;
      for (const part of standing) {
        expect(
          walkTo([0, recipe.size * 2], [first.x, first.z], part.at),
          JSON.stringify(part),
        ).toBeGreaterThan(0.3);
      }
    });

    it('has a time for each place that its motion fits', () => {
      for (const place of places) expect(place.seconds).toBeGreaterThan(3);
    });
  },
);

describe('the charcoal kiln', () => {
  const place = markOf(charcoalKiln, 0);

  it('has its fire where the rake reaches, and its wood to hand', () => {
    const foot = fromPlace(place, FIRE_WORK.kilnFoot);
    expect(flat(foot, charcoalKiln.hearth!.at)).toBeLessThan(0.12);
    const wood = fromPlace(place, FIRE_WORK.kilnWood);
    const bundle = nearest(charcoalKiln, 'SM_Prop_Wood_01', wood);
    expect(flat(wood, bundle.at)).toBeLessThan(0.02);
    expect(0.356 * (bundle.scale as number)).toBeCloseTo(wood[1], 1);
  });

  it('keeps the burner out of the mouth, and the mouth in sight', () => {
    const fire = charcoalKiln.hearth!.at;
    for (const {x, z} of marks(charcoalKiln)) {
      // A rake's length away, and not between the mouth and the camera.
      expect(Math.hypot(x - fire[0], z - fire[2])).toBeGreaterThan(1.1);
      expect(Math.abs(x - fire[0])).toBeGreaterThan(0.8);
    }
  });
});

describe('the tatara', () => {
  it('has the charge and its heap where the spade goes', () => {
    const place = markOf(tatara, 0);
    const top = fromPlace(place, FIRE_WORK.furnaceTop);
    const {at, size} = tatara.hearth!;
    expect(Math.abs(top[0] - at[0])).toBeLessThan(size[0] / 2);
    expect(top[2]).toBeCloseTo(at[2], 2);
    expect(top[1]).toBeCloseTo(at[1], 2);
    const heap = fromPlace(place, FIRE_WORK.furnaceHeap);
    const made = tatara.parts.find(
      part =>
        'block' in part && part.block === 'point' && flat(part.at, heap) < 0.02,
    ) as Extract<Part, {block: string}> | undefined;
    expect(made?.size[1]).toBeCloseTo(heap[1], 2);
  });

  it('stands the smelter on the treadle to tread it', () => {
    const place = markOf(tatara, 1);
    const plank = nearest(tatara, 'SM_Gen_Prop_Plank_01', [
      place.x,
      0,
      place.z,
    ]);
    expect(flat(plank.at, [place.x, 0, place.z])).toBeLessThan(0.02);
    // The plank is 0.116 thick about its middle.
    expect(place.up).toBeCloseTo(plank.at[1] + 0.058, 2);
  });
});

describe('the smithy', () => {
  it('has the fire, the anvil and the pail where the smith reaches', () => {
    const fire = fromPlace(markOf(smithy, 1), FIRE_WORK.forgeFire);
    expect(flat(fire, smithy.hearth!.at)).toBeLessThan(0.02);
    expect(fire[1]).toBeCloseTo(smithy.hearth!.at[1], 1);

    const face = fromPlace(markOf(smithy, 0), FIRE_WORK.anvil);
    const anvil = nearest(smithy, 'SM_Prop_Anvil_01', face);
    expect(flat(face, anvil.at)).toBeLessThan(0.02);
    expect(anvil.at[1] + 0.357 * (anvil.scale as number)).toBeCloseTo(
      face[1],
      1,
    );

    const water = fromPlace(markOf(smithy, 2), FIRE_WORK.quench);
    const pail = nearest(smithy, 'SM_Prop_Bucket_01', water);
    expect(flat(water, pail.at)).toBeLessThan(0.02);
  });

  it('keeps the snow off its anvil and the rest of its work', () => {
    const face = fromPlace(markOf(smithy, 0), FIRE_WORK.anvil);
    expect(nearest(smithy, 'SM_Prop_Anvil_01', face).bare).toBe(true);
  });

  it('turns the smith side on to the camera at the anvil', () => {
    expect(markOf(smithy, 0).face % 180).toBe(90);
  });
});

describe('the swordsmith', () => {
  it('has an anvil and a stone of its own, where the blade is laid', () => {
    const face = fromPlace(markOf(swordsmith, 0), FIRE_WORK.bladeAnvil);
    const anvil = nearest(swordsmith, 'SM_Prop_Anvil_01', face);
    expect(flat(face, anvil.at)).toBeLessThan(0.02);
    expect(anvil.at[1] + 0.357 * (anvil.scale as number)).toBeCloseTo(
      face[1],
      1,
    );

    const top = fromPlace(markOf(swordsmith, 1), FIRE_WORK.bladeStone);
    const stone = nearest(swordsmith, 'SM_Prop_Wet_Stone_01', top);
    expect(flat(top, stone.at)).toBeLessThan(0.02);
    expect(stone.at[1] + 0.113 * (stone.scale as number)).toBeCloseTo(
      top[1],
      2,
    );
  });
});

describe('the powder mill', () => {
  const drums = powderMill.parts.filter(
    (part): part is Extract<Part, {block: string}> =>
      'block' in part && part.block === 'drum',
  );

  it('has a mortar under the pestle and a tray under the sieve', () => {
    const hollow = fromPlace(markOf(powderMill, 0), FIRE_WORK.mortar);
    const rim = drums
      .filter(drum => flat(drum.at, hollow) < 0.02)
      .map(drum => drum.at[1] + drum.size[1]);
    expect(Math.max(...rim)).toBeCloseTo(hollow[1], 1);

    const tray = fromPlace(markOf(powderMill, 1), FIRE_WORK.tray);
    const basket = nearest(powderMill, 'SM_Prop_Winnowing_Basket_01', tray);
    expect(flat(tray, basket.at)).toBeLessThan(0.02);
    expect(basket.at[1]).toBeLessThan(tray[1]);
    expect(basket.at[1]).toBeGreaterThan(tray[1] - 0.3);
  });

  it('has no fire', () => {
    expect(powderMill.hearth).toBeUndefined();
  });
});
