/** Every trade at its work and going about: that its arms and what it works
 * with stay outside its own body, and its tool out of the ground as it is
 * carried. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import WORKERS from '../../../tools/art/designs/units/worker.ts';
import {fistCentre} from '../../../tools/art/lib/unit.ts';
import {lookOf} from './carryClips.ts';
import {clipsFor, swingOf, workClip, workStyles, type Mover} from './clips.ts';
import {rigOf, type Rig} from './rig.ts';
import {clearOfBody, clearOfTrunk, HANDLES, standIn} from './standIn.ts';
import {
  carryAboveGround,
  heldTool,
  placement,
  putTool,
  type HeldTool,
} from './toolSwing.ts';

/** The clips a worker goes about in, with its tool only carried. */
const CARRYING = /^(walk|run|idle|haul|haulRun|stoop|hoist)\+?$/;

const MOMENTS = Array.from({length: 40}, (_, i) => i / 40);

/** How deep in the trunk's taken girth the middle of a forearm may be: an
 * arm laid against the body is in its clothes that far. */
const AGAINST = 0.05;

describe('a worker at its work', () => {
  for (const recipe of WORKERS) {
    const root = standIn(recipe);
    const tool = heldTool(root);
    const rig = rigOf(root);
    const works = workStyles(recipe.key);
    const mover: Mover = {
      role: 'civilian',
      work: works[0]!,
      works,
      swing: swingOf(recipe),
      tool,
      carries: lookOf(recipe.key),
    };
    const clips = clipsFor(rig, mover);
    for (const [n, style] of works.entries()) {
      it(`has no forearm through its own trunk: ${recipe.key} ${style}`, () => {
        const clip = clips.find(c => c.name === workClip(n))!;
        const through = MOMENTS.flatMap(t => {
          clip.pose(t);
          return (['l', 'r'] as const)
            .filter(side => {
              const wrist = rig.where(`hand_${side}`);
              // The elbow is at the body's side of course: from a third of
              // the way down the forearm.
              const from = rig.where(`lowerarm_${side}`).lerp(wrist, 0.3);
              return clearOfTrunk(rig, from, wrist) < -AGAINST;
            })
            .map(side => `${side} ${t}`);
        });
        expect(through).toEqual([]);
      });
    }
  }
});

/** How far a spot is from a worker's head, from the neck to the crown:
 * metres from its middle line, which the skin is some 0.12 from. */
function fromHead(rig: Rig, spot: THREE.Vector3): number {
  const neck = rig.where('neck_01');
  // The head's bone is at the foot of the skull.
  const crown = rig.where('head').multiplyScalar(2).sub(neck);
  return new THREE.Line3(neck, crown)
    .closestPointToPoint(spot, true, new THREE.Vector3())
    .distanceTo(spot);
}

describe('the monk sweeping', () => {
  const {rig, tool, ends} = withTool('monk');
  const works = workStyles('monk');
  const sweep = clipsFor(rig, {
    role: 'civilian',
    work: works[0]!,
    works,
    swing: swingOf(WORKERS.find(w => w.key === 'monk')!),
    tool,
    carries: lookOf('monk'),
  }).find(c => c.name === workClip(works.indexOf('sweep')))!;

  it('has the broom before his chest, not at his chin', () => {
    const near = MOMENTS.filter(t => {
      sweep.pose(t);
      return fromHead(rig, rig.where('hand_r')) < 0.3;
    });
    expect(near).toEqual([]);
  });

  it('has the top of its handle beside his head, not before his face', () => {
    const near = MOMENTS.filter(t => {
      sweep.pose(t);
      // The top end is the second.
      return fromHead(rig, ends()[1]!) < 0.2;
    });
    expect(near).toEqual([]);
  });

  it('has both arms bent to it as he draws it over the ground', () => {
    const straight = MOMENTS.filter(t => {
      sweep.pose(t);
      return (['l', 'r'] as const).some(side => {
        const [shoulder, elbow, wrist] = ['upperarm', 'lowerarm', 'hand'].map(
          joint => rig.where(`${joint}_${side}`),
        );
        const arm = shoulder!.distanceTo(elbow!) + elbow!.distanceTo(wrist!);
        return shoulder!.distanceTo(wrist!) > 0.99 * arm;
      });
    });
    expect(straight).toEqual([]);
  });
});

/** How high the lowest corner of a tool is, of the box round all of it:
 * the corners the game keeps out of the ground. */
function lowest(rig: Rig, tool: HeldTool): number {
  const piece = rig.matrix('tool').multiply(tool.inBone);
  return Math.min(
    ...tool.corners.map(corner => corner.clone().applyMatrix4(piece).y),
  );
}

/** A stand-in worker with a long tool, as its design poses it. */
function withTool(key: string): {rig: Rig; tool: HeldTool; ends: Ends} {
  const root = standIn(WORKERS.find(w => w.key === key)!);
  const tool = heldTool(root)!;
  const rig = rigOf(root);
  rig.reset();
  const [low, high] = HANDLES[tool.piece]!;
  return {
    rig,
    tool,
    ends: () => {
      const piece = rig.matrix('tool').multiply(tool.inBone);
      return [low, high].map(y =>
        new THREE.Vector3(0, y, 0).applyMatrix4(piece),
      );
    },
  };
}

/** The two ends of a tool's handle as it now is. */
type Ends = () => THREE.Vector3[];

describe('a tool carried low', () => {
  // The digger down with its hand under the ground, the spade lying along
  // it: flat, and tipped a little either way.
  for (const tip of [0, 0.05, -0.05, 0.3, -0.3]) {
    it(`comes out of the ground with the hand still on it, tipped ${tip}`, () => {
      const {rig, tool, ends} = withTool('digger');
      rig.shift(0, -rig.where('hand_r').y - 0.1, 0);
      const fist = fistCentre(rig.root, 'r');
      putTool(rig, tool, placement(tool, fist, [0, tip, 1], [0, 1, 0]));
      expect(lowest(rig, tool)).toBeLessThan(-0.05);

      carryAboveGround(rig, tool);

      expect(lowest(rig, tool)).toBeGreaterThan(-1e-6);
      const [butt, head] = ends();
      const off = new THREE.Line3(butt, head)
        .closestPointToPoint(
          fistCentre(rig.root, 'r'),
          true,
          new THREE.Vector3(),
        )
        .distanceTo(fistCentre(rig.root, 'r'));
      expect(off).toBeLessThan(0.02);
    });
  }

  // The digger with its spade stood on its blade and its hand come down the
  // height of its knee: steep enough to slide all the way out.
  it('slides up through the fist, which stays where it is, stood steep', () => {
    const {rig, tool, ends} = withTool('digger');
    rig.shift(0, 0.6 - rig.where('hand_r').y, 0);
    const fist = fistCentre(rig.root, 'r');
    putTool(rig, tool, placement(tool, fist, [0, -1, 0.2], [0, 0.2, 1]));
    expect(lowest(rig, tool)).toBeLessThan(-0.2);

    carryAboveGround(rig, tool);

    expect(lowest(rig, tool)).toBeGreaterThan(-1e-6);
    expect(fistCentre(rig.root, 'r').distanceTo(fist)).toBeLessThan(1e-6);
    const [butt, head] = ends();
    const on = new THREE.Line3(butt, head).closestPointToPoint(
      fist,
      true,
      new THREE.Vector3(),
    );
    expect(on.distanceTo(fist)).toBeLessThan(0.02);
    // Not at its very end either: a hand's breadth of handle is left.
    expect(on.distanceTo(head!)).toBeGreaterThan(0.05);
  });
});

describe('a long tool', () => {
  for (const recipe of WORKERS) {
    const root = standIn(recipe);
    const tool = heldTool(root);
    const ends = tool && HANDLES[tool.piece];
    if (!tool || !ends) continue;
    /** The two ends of the handle, for a piece that stands as `piece` says. */
    const handle = (piece: THREE.Matrix4): THREE.Vector3[] =>
      ends.map(y => new THREE.Vector3(0, y, 0).applyMatrix4(piece));
    const rig = rigOf(root);
    const works = workStyles(recipe.key);
    const mover: Mover = {
      role: 'civilian',
      work: works[0]!,
      works,
      swing: swingOf(recipe),
      tool,
      carries: lookOf(recipe.key),
    };
    const clips = clipsFor(rig, mover);
    it(`is never in the ground as the ${recipe.key} goes about with it`, () => {
      const under = clips
        .filter(clip => CARRYING.test(clip.name))
        .flatMap(clip =>
          MOMENTS.filter(t => {
            clip.pose(t);
            return lowest(rig, tool) < -0.02;
          }).map(t => `${clip.name} ${t}`),
        );
      expect(under).toEqual([]);
    });
    for (const [n, style] of works.entries()) {
      it(`is where it began as the ${recipe.key}'s work comes round: ${style}`, () => {
        const clip = clips.find(c => c.name === workClip(n))!;
        const ends = (t: number): THREE.Vector3[] => {
          clip.pose(t);
          return handle(rig.matrix('tool').multiply(tool.inBone));
        };
        const [first, last] = [ends(0), ends(0.999)];
        const jump = Math.max(
          ...first.map((end, i) => end.distanceTo(last[i]!)),
        );
        expect(jump).toBeLessThan(0.05);
      });
      it(`is never through the ${recipe.key} who works it: ${style}`, () => {
        const clip = clips.find(c => c.name === workClip(n))!;
        const through = MOMENTS.filter(t => {
          clip.pose(t);
          const piece = rig.matrix('tool').multiply(tool.inBone);
          const [butt, head] = handle(piece);
          return clearOfBody(rig, butt!, head!) <= 0;
        });
        expect(through).toEqual([]);
      });
    }
  }
});
