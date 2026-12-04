/** The brewer, the groom and the merchant work on what is really there. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import castleTown, {
  RICE_BASKET,
  SILVER_TABLE,
  TOWN_ROUND,
} from '../../../tools/art/designs/buildings/castleTown.ts';
import market, {
  COIN_TABLE,
  MERCHANTS_ROUND,
  WEST_COUNTER,
} from '../../../tools/art/designs/buildings/market.ts';
import sakeBrewery, {
  BREWERS_ROUND,
  CROCK,
  VAT,
} from '../../../tools/art/designs/buildings/sakeBrewery.ts';
import stable, {
  GROOMS_ROUND,
  HAY,
  KICKED_STRAW,
} from '../../../tools/art/designs/buildings/stable.ts';
import {workClip, workStyles, type Mover} from './clips.ts';
import {rigOf, type Rig} from './rig.ts';
import {
  hayTeeth,
  isTradeWork,
  mashFoot,
  rakeTeeth,
  REACH,
  stirFoot,
  tradeSeconds,
  tradeWork,
  type TradeWork,
} from './workClipsTrade.ts';

interface Place {
  x: number;
  z: number;
  face: number;
}

/** A spot before a worker (metres to its left, up and ahead) in its
 * building's own space. */
function inBuilding(place: Place, spot: THREE.Vector3): THREE.Vector3 {
  const a = (place.face * Math.PI) / 180;
  return new THREE.Vector3(
    place.x + spot.z * Math.sin(a) + spot.x * Math.cos(a),
    spot.y,
    place.z + spot.z * Math.cos(a) - spot.x * Math.sin(a),
  );
}

const MOMENTS = Array.from({length: 48}, (_, i) => i / 48);
/** Half a person's width. */
const BODY = 0.22;

const off = (a: {x: number; z: number}, b: {x: number; z: number}): number =>
  Math.hypot(a.x - b.x, a.z - b.z);

describe('the trades and their rounds', () => {
  it('gives each trade its own motions, and each place one of them', () => {
    expect(workStyles('brewer')).toEqual(['stir', 'mash']);
    expect(workStyles('groom')).toEqual(['rake', 'hay']);
    expect(workStyles('merchant')).toEqual(['weigh', 'show']);
    for (const [recipe, key] of [
      [sakeBrewery, 'brewer'],
      [stable, 'groom'],
      [market, 'merchant'],
      [castleTown, 'merchant'],
    ] as const) {
      const places = [recipe.post!].flat();
      expect(places.length).toBeGreaterThan(1);
      for (const place of places) {
        expect(place.work ?? 0).toBeLessThan(workStyles(key).length);
      }
    }
    expect(workClip(1)).toBe('work2');
    for (const style of ['stir', 'mash', 'rake', 'hay', 'weigh', 'show']) {
      expect(isTradeWork(style)).toBe(true);
      // Short, since every clip is baked before the game starts.
      expect(tradeSeconds(style as TradeWork)).toBeLessThanOrEqual(5.5);
    }
    expect(isTradeWork('chop')).toBe(false);
  });
});

describe('the brewer', () => {
  const [atVat, atCrock] = BREWERS_ROUND;

  it('stands clear of the vat, the crock and the walls', () => {
    for (const place of BREWERS_ROUND) {
      expect(off(place, VAT)).toBeGreaterThan(VAT.radius + 0.1 + BODY);
      expect(off(place, CROCK)).toBeGreaterThan(CROCK.radius + BODY);
      // In the yard: on its own tile, south of the wing's front wall.
      expect(Math.abs(place.x)).toBeLessThan(2);
      expect(place.z).toBeLessThan(2);
      expect(place.z).toBeGreaterThan(-0.44 + BODY);
    }
  });

  it('keeps the foot of the pole in the mash, under its surface', () => {
    for (const t of MOMENTS) {
      const foot = inBuilding(atVat, stirFoot(t));
      expect(off(foot, VAT)).toBeLessThan(VAT.radius - 0.1);
      expect(foot.y).toBeLessThan(VAT.mash - 0.1);
      expect(foot.y).toBeGreaterThan(0.3);
    }
    // The vat is low enough to stir from the ground.
    expect(VAT.mash).toBeLessThan(VAT.rim);
    expect(VAT.rim).toBeLessThan(1.35);
  });

  it('drives the pole down into the crock, and lifts it clear', () => {
    const feet = MOMENTS.map(t => inBuilding(atCrock, mashFoot(t)));
    for (const foot of feet) {
      expect(off(foot, CROCK)).toBeLessThan(CROCK.radius - 0.08);
      expect(foot.y).toBeGreaterThan(0.05);
    }
    expect(Math.min(...feet.map(f => f.y))).toBeLessThan(CROCK.rim - 0.25);
    expect(Math.max(...feet.map(f => f.y))).toBeGreaterThan(CROCK.rim);
  });
});

describe('the groom', () => {
  const hayPlace = GROOMS_ROUND[2];

  it('works in the open paddock, clear of the bales', () => {
    for (const place of GROOMS_ROUND) {
      expect(Math.abs(place.x)).toBeLessThan(3.7 - BODY);
      // South of the stall fronts and their eaves, north of the fence.
      expect(place.z).toBeGreaterThan(-1.3);
      expect(place.z).toBeLessThan(3.7 - BODY);
      const inBales =
        Math.abs(place.x - HAY.x) < HAY.halfX + BODY &&
        Math.abs(place.z - HAY.z) < HAY.halfZ + BODY;
      expect(inBales).toBe(false);
    }
  });

  it('draws the rake along the ground through the straw', () => {
    for (const [i, straw] of KICKED_STRAW.entries()) {
      const teeth = MOMENTS.map(t =>
        inBuilding(GROOMS_ROUND[i]!, rakeTeeth(t)),
      );
      const down = teeth.filter(p => p.y < 0.06);
      // Down for a good part of the stroke, and never under the ground.
      expect(down.length).toBeGreaterThan(MOMENTS.length / 3);
      expect(Math.min(...teeth.map(p => p.y))).toBeGreaterThan(0);
      const along = down.map(p => off(p, {x: straw[0], z: straw[1]}));
      expect(Math.min(...along)).toBeLessThan(0.08);
      expect(Math.max(...along)).toBeLessThan(0.4);
    }
  });

  it('reaches the top bale with the rake and drags down its face', () => {
    const teeth = MOMENTS.map(t => inBuilding(hayPlace, hayTeeth(t)));
    const face = HAY.x - HAY.halfX;
    // Lifted over the top bale, and set down on it.
    expect(Math.max(...teeth.map(p => p.y))).toBeLessThan(HAY.top + 0.2);
    const onTop = teeth.filter(
      p => Math.abs(p.y - HAY.top) < 0.06 && p.x > face + 0.05,
    );
    expect(onTop.length).toBeGreaterThan(1);
    // Before its face everywhere below.
    for (const p of teeth) {
      expect(p.y).toBeGreaterThan(0);
      if (p.y < HAY.top - 0.3) expect(p.x).toBeLessThan(face + 0.02);
      expect(Math.abs(p.z - HAY.z)).toBeLessThan(HAY.halfZ);
    }
    expect(REACH.hay.top).toBeCloseTo(HAY.top, 1);
  });
});

describe('the merchant', () => {
  it('kneels at a table and stands by a counter, in neither', () => {
    for (const [round, table, counter] of [
      [MERCHANTS_ROUND, COIN_TABLE, WEST_COUNTER.east],
      [TOWN_ROUND, SILVER_TABLE, RICE_BASKET.x],
    ] as const) {
      const [kneeling, showing] = round;
      // Behind the table, facing over it down the way in.
      expect(kneeling.face).toBe(0);
      expect(kneeling.x).toBeCloseTo(table.x);
      expect(table.z - table.halfZ - kneeling.z).toBeGreaterThan(BODY);
      const middle = inBuilding(
        kneeling,
        new THREE.Vector3(0, 0, REACH.weigh.ahead),
      );
      expect(off(middle, table)).toBeLessThan(0.01);
      // The counter is on the right hand, within an arm's reach.
      expect(showing.face).toBe(0);
      expect(showing.x - counter).toBeGreaterThan(BODY);
      expect(showing.x - counter).toBeLessThan(0.8);
      // Not in the table either.
      const inTable =
        Math.abs(showing.x - table.x) < table.halfX + BODY &&
        Math.abs(showing.z - table.z) < table.halfZ + BODY;
      expect(inTable).toBe(false);
    }
  });
});

/** A skeleton of the pack's people, as they stand (as gait.test.ts has it). */
const JOINTS: readonly [string, string | null, number, number, number][] = [
  ['pelvis', null, 0, 0.876, 0],
  ['spine_01', 'pelvis', 0, 0.98, -0.01],
  ['spine_02', 'spine_01', 0, 1.15, -0.02],
  ['spine_03', 'spine_02', 0, 1.337, -0.033],
  ['neck_01', 'spine_03', 0, 1.47, -0.02],
  ['head', 'neck_01', 0, 1.569, -0.005],
  ['thigh_l', 'pelvis', 0.099, 0.832, -0.02],
  ['calf_l', 'thigh_l', 0.112, 0.432, -0.02],
  ['foot_l', 'calf_l', 0.114, 0.056, -0.037],
  ['ball_l', 'foot_l', 0.114, -0.003, 0.06],
  ['upperarm_l', 'spine_03', 0.191, 1.39, -0.048],
  ['lowerarm_l', 'upperarm_l', 0.25, 1.11, -0.06],
  ['hand_l', 'lowerarm_l', 0.314, 0.797, -0.008],
];

function person(): {rig: Rig; names: string[]} {
  const root = new THREE.Group();
  const placed = new Map<string, {bone: THREE.Bone; at: THREE.Vector3}>();
  const mirrored = JOINTS.filter(([name]) => name.endsWith('_l')).map(
    ([name, parent, x, y, z]) =>
      [
        name.replace(/_l$/, '_r'),
        parent!.replace(/_l$/, '_r'),
        -x,
        y,
        z,
      ] as const,
  );
  const all = [...JOINTS, ...mirrored];
  for (const [name, parent, x, y, z] of all) {
    const bone = new THREE.Bone();
    bone.name = name;
    const at = new THREE.Vector3(x, y, z);
    const above = parent ? placed.get(parent) : undefined;
    bone.position.copy(at).sub(above?.at ?? new THREE.Vector3());
    (above?.bone ?? root).add(bone);
    placed.set(name, {bone, at});
  }
  return {rig: rigOf(root), names: all.map(([name]) => name)};
}

describe('the bodies', () => {
  const mover: Mover = {
    role: 'civilian',
    work: 'tend',
    works: ['tend'],
    swing: {l: 1, r: 1},
  };

  it('keep every joint above the ground, and the feet on it', () => {
    const {rig, names} = person();
    for (const style of [
      'stir',
      'mash',
      'rake',
      'hay',
      'weigh',
      'show',
    ] as const) {
      for (const t of MOMENTS) {
        rig.reset();
        tradeWork(rig, t, style, mover);
        for (const name of names) {
          expect(rig.where(name).y, `${style} ${name}`).toBeGreaterThan(-0.02);
        }
        for (const side of ['l', 'r']) {
          expect(rig.where(`foot_${side}`).y).toBeLessThan(0.12);
        }
      }
    }
  });

  it('sits the merchant on his heels to weigh, with a hand over the table', () => {
    const {rig} = person();
    let nearest = Infinity;
    for (const t of MOMENTS) {
      rig.reset();
      tradeWork(rig, t, 'weigh', mover);
      expect(rig.where('thigh_l').y).toBeLessThan(0.35);
      // The knees are on the ground before him.
      expect(rig.where('calf_l').y).toBeLessThan(0.2);
      expect(rig.where('calf_l').z).toBeGreaterThan(0.2);
      const hand = rig.where('hand_r');
      if (hand.y < REACH.weigh.top + 0.15) {
        nearest = Math.min(nearest, Math.abs(hand.z - REACH.weigh.ahead));
      }
      // Never through the table's top.
      if (hand.z > REACH.weigh.ahead - 0.4) {
        expect(hand.y).toBeGreaterThan(REACH.weigh.top);
      }
    }
    expect(nearest).toBeLessThan(0.3);
  });

  it('bows the merchant deep when he has shown the goods', () => {
    const {rig} = person();
    let lowest = Infinity;
    let widest = 0;
    for (const t of MOMENTS) {
      rig.reset();
      tradeWork(rig, t, 'show', mover);
      lowest = Math.min(lowest, rig.where('head').y);
      widest = Math.max(widest, -rig.where('hand_r').x);
    }
    expect(lowest).toBeLessThan(1.4);
    expect(widest).toBeGreaterThan(0.5);
  });
});
