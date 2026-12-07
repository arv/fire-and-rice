/** Every trade with a long tool: that the tool stays outside the body of
 * whoever works with it, and out of the ground as it is carried. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import WORKERS from '../../../tools/art/designs/units/worker.ts';
import {lookOf} from './carryClips.ts';
import {clipsFor, swingOf, workClip, workStyles, type Mover} from './clips.ts';
import {rigOf} from './rig.ts';
import {clearOfBody, HANDLES, standIn} from './standIn.ts';
import {heldTool} from './toolSwing.ts';

/** The clips a worker goes about in, with its tool only carried. */
const CARRYING = /^(walk|run|idle|haul|haulRun|stoop|hoist)\+?$/;

const MOMENTS = Array.from({length: 40}, (_, i) => i / 40);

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
            const piece = rig.matrix('tool').multiply(tool.inBone);
            return handle(piece).some(end => end.y < -0.02);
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
