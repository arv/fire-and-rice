/** The trades of the fire: that each motion does its work on the spot its
 * building's design builds round. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import WORKERS from '../../../tools/art/designs/units/worker.ts';
import {fistCentre} from '../../../tools/art/lib/unit.ts';
import {FIRE_WORK} from '../../../tools/art/recipes/fireWork.ts';
import {clipsFor, workClip, workStyles, type Mover} from './clips.ts';
import {rigOf, type Rig} from './rig.ts';
import {BONES, standIn} from './standIn.ts';
import {heldTool, placementNow, spotOn, type HeldTool} from './toolSwing.ts';
import {
  CHARGE,
  FEED,
  fireSeconds,
  fixedSpot,
  isFireStyle,
  POUND,
  STRIKES,
  TAPS,
  type FireStyle,
} from './workClipsFire.ts';

interface Worker {
  rig: Rig;
  tool: HeldTool | undefined;
  /** Poses it `t` of the way through one of its ways of working. */
  pose(style: FireStyle, t: number): void;
}

function worker(key: string): Worker {
  const recipe = WORKERS.find(w => w.key === key)!;
  const root = standIn(recipe);
  const tool = heldTool(root);
  const rig = rigOf(root);
  const works = workStyles(key);
  const mover: Mover = {
    role: 'civilian',
    work: works[0]!,
    works,
    swing: {l: 0, r: 0},
    tool,
  };
  const clips = clipsFor(rig, mover);
  return {
    rig,
    tool,
    pose(style, t) {
      const name = workClip(works.indexOf(style));
      clips.find(clip => clip.name === name)!.pose(t);
    },
  };
}

const v = (p: readonly [number, number, number]): THREE.Vector3 =>
  new THREE.Vector3(...p);

/** Where a spot of the tool is, in its own space. */
function toolSpot(
  {rig, tool}: Worker,
  at: readonly [number, number, number],
): THREE.Vector3 {
  return spotOn(rig, tool!, placementNow(rig, tool!), at);
}

const TRADES = ['charcoalBurner', 'smelter', 'smith', 'swordsmith', 'miller'];

/** Moments through a clip, the last one short of its end. */
const moments = (n: number): number[] =>
  Array.from({length: n}, (_, i) => i / n);

describe('the trades of the fire', () => {
  it('gives each its own ways of working', () => {
    const all = TRADES.flatMap(key => workStyles(key));
    expect(all.every(isFireStyle)).toBe(true);
    expect(new Set(all).size).toBe(all.length);
    for (const key of TRADES) {
      expect(workStyles(key).length).toBeGreaterThan(1);
      expect(workStyles(key).length).toBeLessThanOrEqual(4);
    }
    // Short clips: each is baked, and the start screen waits for the bake.
    for (const style of all)
      expect(fireSeconds(style as FireStyle)).toBeLessThan(5);
  });

  it('ends each motion where it began, with every joint in place', () => {
    for (const key of TRADES) {
      const w = worker(key);
      for (const style of workStyles(key) as FireStyle[]) {
        w.pose(style, 0);
        const start = BONES.map(name => w.rig.where(name));
        const thing = w.tool && placementNow(w.rig, w.tool).at;
        w.pose(style, 1);
        for (const [i, name] of BONES.entries()) {
          const gap = w.rig.where(name).distanceTo(start[i]!);
          expect(gap, `${key} ${style} ${name}`).toBeLessThan(0.005);
        }
        if (thing) {
          const gap = placementNow(w.rig, w.tool!).at.distanceTo(thing);
          expect(gap, `${key} ${style} tool`).toBeLessThan(0.005);
        }
      }
    }
  });

  it('keeps every joint above the ground and no limb stretched', () => {
    for (const key of TRADES) {
      const w = worker(key);
      for (const style of workStyles(key) as FireStyle[]) {
        for (const t of moments(40)) {
          w.pose(style, t);
          for (const name of BONES) {
            const {y} = w.rig.where(name);
            expect(y, `${key} ${style} ${name} at ${t}`).toBeGreaterThan(-0.01);
          }
        }
      }
    }
  });
});

describe('the smith', () => {
  const w = worker('smith');
  const anvil = v(FIRE_WORK.anvil);
  const bar = (): THREE.Vector3 => fixedSpot(w.rig, 'l', '', [0, 0.0225, 0])!;
  const face = (): THREE.Vector3 => toolSpot(w, w.tool!.shape.head!);

  it('lands each blow on the bar, which lies on the anvil', () => {
    for (const [from, top, land] of STRIKES) {
      w.pose('forgeStrike', land);
      expect(
        bar().distanceTo(anvil.clone().setY(anvil.y + 0.025)),
      ).toBeLessThan(0.01);
      // The hammer's face on the bar's top, a hand's breadth along it.
      expect(face().y).toBeCloseTo(anvil.y + 0.05, 2);
      expect(Math.hypot(face().x - anvil.x, face().z - anvil.z)).toBeLessThan(
        0.06,
      );
      w.pose('forgeStrike', top);
      expect(face().y).toBeGreaterThan(anvil.y + 0.6);
      w.pose('forgeStrike', from);
      expect(face().y).toBeCloseTo(anvil.y + 0.05, 1);
    }
  });

  it('heats the bar in the coals and quenches it under the water', () => {
    const fire = v(FIRE_WORK.forgeFire);
    for (const t of [0.1, 0.3, 0.5]) {
      w.pose('forgeHeat', t);
      expect(bar().distanceTo(fire)).toBeLessThan(0.08);
    }
    w.pose('forgeHeat', 0.84);
    expect(bar().y).toBeGreaterThan(fire.y + 0.4);
    const water = v(FIRE_WORK.quench);
    for (const t of [0.2, 0.35, 0.5]) {
      w.pose('forgeQuench', t);
      expect(bar().y).toBeLessThan(water.y - 0.03);
      expect(Math.hypot(bar().x - water.x, bar().z - water.z)).toBeLessThan(
        0.1,
      );
    }
    w.pose('forgeQuench', 0.8);
    expect(bar().y).toBeGreaterThan(water.y + 0.6);
  });
});

describe('the swordsmith', () => {
  const w = worker('swordsmith');
  const BLADE = 'SM_Wep_Sword_02';
  /** The blade's height where it crosses over `spot`. */
  const bladeOver = (spot: THREE.Vector3): number => {
    const from = fixedSpot(w.rig, 'l', BLADE, [0, 0.17, 0])!;
    const to = fixedSpot(w.rig, 'l', BLADE, [0, 0.77, 0])!;
    const along = to.clone().sub(from);
    const u = spot.clone().sub(from).setY(0).dot(along) / along.lengthSq();
    expect(u).toBeGreaterThan(0);
    expect(u).toBeLessThan(1);
    const on = from.addScaledVector(along, u);
    expect(Math.hypot(on.x - spot.x, on.z - spot.z)).toBeLessThan(0.03);
    return on.y;
  };

  it('taps the blade where it lies on the anvil', () => {
    const anvil = v(FIRE_WORK.bladeAnvil);
    for (const [, top, land] of TAPS) {
      w.pose('bladeDraw', land);
      expect(bladeOver(anvil)).toBeCloseTo(anvil.y + 0.012, 2);
      const face = toolSpot(w, w.tool!.shape.head!);
      expect(face.distanceTo(anvil.clone().setY(anvil.y + 0.03))).toBeLessThan(
        0.02,
      );
      // A light tap, not the smith's blow.
      w.pose('bladeDraw', top);
      const raised = toolSpot(w, w.tool!.shape.head!).y - anvil.y;
      expect(raised).toBeGreaterThan(0.15);
      expect(raised).toBeLessThan(0.45);
    }
  });

  it('polishes the blade on the stone, the hammer laid by', () => {
    const stone = v(FIRE_WORK.bladeStone);
    for (const t of moments(12)) {
      w.pose('bladePolish', t);
      expect(bladeOver(stone)).toBeCloseTo(stone.y + 0.012, 2);
      expect(toolSpot(w, w.tool!.shape.head!).y).toBeLessThan(0.16);
      // Down on a knee.
      expect(w.rig.where('pelvis').y).toBeLessThan(0.45);
    }
  });

  it('lifts the blade to the eye to look along it', () => {
    w.pose('bladeSight', 0.5);
    const grip = fixedSpot(w.rig, 'l', BLADE, [0, 0, 0])!;
    const tip = fixedSpot(w.rig, 'l', BLADE, [0, 0.77, 0])!;
    const head = w.rig.where('head');
    expect(Math.abs(grip.y - head.y)).toBeLessThan(0.12);
    expect(tip.z - grip.z).toBeGreaterThan(0.7);
  });
});

/** How far each part of a body is round its bones, in metres: a stand-in has
 * no flesh on it. */
const GIRTH = {trunk: 0.13, head: 0.12, thigh: 0.08, calf: 0.06, arm: 0.05};

/**
 * How far a straight thing, from `from` to `to`, is from the body it belongs
 * to: less than 0 where it goes through the trunk, the head, a leg or an
 * upper arm. The forearms are left out, for a hand is on what it holds.
 */
function clearOfBody(rig: Rig, from: THREE.Vector3, to: THREE.Vector3): number {
  const at = (name: string): THREE.Vector3 => rig.where(name);
  const sides = ['l', 'r'] as const;
  // From shoulder to shoulder, and down to the hips.
  const trunk = [
    new THREE.Triangle(at('upperarm_l'), at('upperarm_r'), at('thigh_r')),
    new THREE.Triangle(at('upperarm_l'), at('thigh_r'), at('thigh_l')),
  ];
  // The head's bone is at the foot of the skull.
  const crown = at('head').multiplyScalar(2).sub(at('neck_01'));
  const bones: [THREE.Line3, number][] = [
    [new THREE.Line3(at('neck_01'), crown), GIRTH.head],
    ...sides.flatMap((side): [THREE.Line3, number][] => [
      [new THREE.Line3(at(`thigh_${side}`), at(`calf_${side}`)), GIRTH.thigh],
      [new THREE.Line3(at(`calf_${side}`), at(`foot_${side}`)), GIRTH.calf],
      [
        new THREE.Line3(at(`upperarm_${side}`), at(`lowerarm_${side}`)),
        GIRTH.arm,
      ],
    ]),
  ];
  const near = new THREE.Vector3();
  let clear = Infinity;
  for (let i = 0; i <= 100; i++) {
    const on = from.clone().lerp(to, i / 100);
    for (const part of trunk) {
      part.closestPointToPoint(on, near);
      clear = Math.min(clear, near.distanceTo(on) - GIRTH.trunk);
    }
    for (const [bone, girth] of bones) {
      bone.closestPointToPoint(on, true, near);
      clear = Math.min(clear, near.distanceTo(on) - girth);
    }
  }
  return clear;
}

describe('the charcoal burner', () => {
  const w = worker('charcoalBurner');
  const foot = v(FIRE_WORK.kilnFoot);
  const RAKE = 'SM_Prop_Rake_01';
  const head = (): THREE.Vector3 =>
    fixedSpot(w.rig, 'l', RAKE, [0, -1.0, -0.02])!;
  /** A spot on the rake's handle, this far from its head towards its butt:
   * the whole of it is 1.42 m. */
  const handle = (along: number): THREE.Vector3 =>
    fixedSpot(w.rig, 'l', RAKE, [0, along - 1, 0])!;

  it('never comes near the mouth', () => {
    for (const style of ['kilnRake', 'kilnFeed'] as const) {
      for (const t of moments(40)) {
        w.pose(style, t);
        for (const name of BONES) {
          // The fire is a hand's breadth out from the mouth's face.
          const gap = foot.z - 0.06 - w.rig.where(name).z;
          expect(gap, `${style} ${name} at ${t}`).toBeGreaterThan(
            name.startsWith('foot') || name.startsWith('ball') ? 0.5 : 0.25,
          );
        }
      }
    }
  });

  it("puts the rake's head at the foot of the mouth and draws it back", () => {
    w.pose('kilnRake', 0.1);
    expect(head().distanceTo(foot)).toBeLessThan(0.1);
    for (const t of [0.12, 0.2, 0.3, 0.48, 0.56, 0.66]) {
      w.pose('kilnRake', t);
      expect(head().y, `at ${t}`).toBeLessThan(0.1);
    }
    w.pose('kilnRake', 0.34);
    expect(foot.z - head().z).toBeGreaterThan(0.5);
  });

  it('never has the rake through him', () => {
    for (const style of ['kilnRake', 'kilnFeed'] as const) {
      for (const t of moments(40)) {
        w.pose(style, t);
        expect(
          clearOfBody(w.rig, handle(1.42), handle(0)),
          `${style} at ${t}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('draws the rake back over the stacked wood, not through it', () => {
    // The stack's top, and half its length and breadth as the yard sets it.
    const wood = v(FIRE_WORK.kilnWood);
    const HALF = [0.4, 0.21] as const;
    for (const t of moments(40)) {
      w.pose('kilnRake', t);
      for (let i = 0; i <= 100; i++) {
        const on = handle(0).lerp(handle(1.42), i / 100);
        const over =
          Math.abs(on.x - wood.x) < HALF[0] &&
          Math.abs(on.z - wood.z) < HALF[1];
        if (over) expect(on.y, `at ${t}`).toBeGreaterThan(wood.y + 0.03);
      }
    }
  });

  it('rakes with both hands on the handle, a forearm apart', () => {
    for (const t of [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.66]) {
      w.pose('kilnRake', t);
      const left = fistCentre(w.rig.root, 'l');
      const right = fistCentre(w.rig.root, 'r');
      const shaft = new THREE.Line3(handle(1.42), handle(0));
      const off = (fist: THREE.Vector3): number =>
        shaft
          .closestPointToPoint(fist, true, new THREE.Vector3())
          .distanceTo(fist);
      // The right is brought to the handle; the left is where its design
      // closed it round the handle, which runs through the fist.
      expect(off(right), `right at ${t}`).toBeLessThan(0.01);
      expect(off(left), `left at ${t}`).toBeLessThan(0.04);
      expect(left.distanceTo(right), `at ${t}`).toBeGreaterThan(0.27);
    }
  });

  it('takes a log from the stack and throws it into the mouth', () => {
    const log = (): THREE.Vector3 => placementNow(w.rig, w.tool!).at;
    const fist = (): THREE.Vector3 => w.rig.where('hand_r');
    w.pose('kilnFeed', 0);
    expect(log().distanceTo(v(FIRE_WORK.kilnWood))).toBeLessThan(0.01);
    w.pose('kilnFeed', FEED.grab);
    expect(fist().distanceTo(log())).toBeLessThan(0.12);
    w.pose('kilnFeed', FEED.carried);
    expect(fist().distanceTo(log())).toBeLessThan(0.12);
    expect(log().y).toBeGreaterThan(0.8);
    // Let go well back from the fire, and in through the opening.
    w.pose('kilnFeed', FEED.thrown);
    expect(foot.z - log().z).toBeGreaterThan(0.5);
    w.pose('kilnFeed', FEED.gone);
    const mouth = v(FIRE_WORK.kilnMouth);
    expect(log().z).toBeGreaterThan(mouth.z + 0.4);
    expect(Math.abs(log().x - mouth.x)).toBeLessThan(0.2);
    expect(log().y).toBeLessThan(0.6);
    // And never seen on its way back to the stack.
    for (const t of [0.8, 0.85, 0.9]) {
      w.pose('kilnFeed', t);
      expect(log().y).toBeLessThan(-0.3);
    }
  });
});

describe('the smelter', () => {
  const w = worker('smelter');
  const tip = (): THREE.Vector3 => toolSpot(w, [0, -0.34, 0]);

  it('digs the spade into the heap and casts it over the furnace', () => {
    const heap = v(FIRE_WORK.furnaceHeap);
    const top = v(FIRE_WORK.furnaceTop);
    w.pose('furnaceCharge', CHARGE.dug);
    expect(tip().y).toBeLessThan(heap.y);
    expect(Math.hypot(tip().x - heap.x, tip().z - heap.z)).toBeLessThan(0.15);
    for (const t of [CHARGE.cast, CHARGE.tipped]) {
      w.pose('furnaceCharge', t);
      expect(tip().y).toBeGreaterThan(top.y + 0.1);
      expect(Math.hypot(tip().x - top.x, tip().z - top.z)).toBeLessThan(0.2);
    }
    // Both hands on it all the way.
    for (const t of moments(20)) {
      w.pose('furnaceCharge', t);
      const grip = placementNow(w.rig, w.tool!).at;
      expect(w.rig.where('hand_r').distanceTo(grip), `at ${t}`).toBeLessThan(
        0.12,
      );
    }
  });

  it('treads the bellows from foot to foot', () => {
    const lifts = {l: 0, r: 0};
    for (const t of moments(40)) {
      w.pose('bellowsTread', t);
      const l = w.rig.where('foot_l').y - 0.056;
      const r = w.rig.where('foot_r').y - 0.056;
      // Never through the board, and never both feet off it.
      expect(Math.min(l, r)).toBeGreaterThan(-0.002);
      expect(Math.min(l, r)).toBeLessThan(0.002);
      lifts.l = Math.max(lifts.l, l);
      lifts.r = Math.max(lifts.r, r);
      // The weight over the foot that is down.
      const hips = w.rig.where('pelvis').x;
      if (l > 0.03) expect(hips).toBeLessThan(-0.05);
      if (r > 0.03) expect(hips).toBeGreaterThan(0.05);
    }
    expect(lifts.l).toBeGreaterThan(0.06);
    expect(lifts.r).toBeGreaterThan(0.06);
  });
});

describe('the powder miller', () => {
  const w = worker('miller');
  const foot = (): THREE.Vector3 => fixedSpot(w.rig, 'l', '', [0, 0, 0])!;

  it('drives the pestle upright into the mortar', () => {
    const mortar = v(FIRE_WORK.mortar);
    const [from, top, land] = POUND;
    for (const t of moments(20)) {
      w.pose('powderPound', t);
      const up = fixedSpot(w.rig, 'l', '', [0, 0.3, 0])!.sub(foot());
      expect(up.normalize().y).toBeGreaterThan(0.999);
      expect(Math.hypot(foot().x - mortar.x, foot().z - mortar.z)).toBeLessThan(
        0.01,
      );
      // Both hands on it, and the sieve on the ground.
      expect(w.rig.where('hand_r').distanceTo(foot())).toBeLessThan(0.5);
      expect(placementNow(w.rig, w.tool!).at.y).toBeLessThan(0.2);
    }
    for (const t of [from, land]) {
      w.pose('powderPound', t);
      expect(foot().y).toBeCloseTo(mortar.y - 0.03, 2);
    }
    w.pose('powderPound', top);
    expect(foot().y).toBeGreaterThan(mortar.y + 0.4);
  });

  it('shakes the sieve over the tray', () => {
    const tray = v(FIRE_WORK.tray);
    let left = 0;
    let right = 0;
    for (const t of moments(48)) {
      w.pose('powderSieve', t);
      const middle = toolSpot(w, [0, 0, 0]);
      expect(middle.y).toBeGreaterThan(tray.y + 0.08);
      expect(Math.hypot(middle.x - tray.x, middle.z - tray.z)).toBeLessThan(
        0.14,
      );
      left = Math.max(left, middle.x - tray.x);
      right = Math.max(right, tray.x - middle.x);
    }
    expect(left).toBeGreaterThan(0.04);
    expect(right).toBeGreaterThan(0.04);
  });
});
