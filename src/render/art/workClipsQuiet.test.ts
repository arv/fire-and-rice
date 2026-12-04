/**
 * The quiet trades' work, in numbers: what each motion works on is where its
 * building's design has put it, the tool gets there, and nobody is in the
 * ground. On a stand-in body of a man's proportions, since the pack's is not
 * to be had outside a browser.
 */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {BUILDING_RECIPES} from '../../../tools/art/recipes/buildings.ts';
import type {
  BuildingRecipe,
  PiecePart,
  WorkPlace,
} from '../../../tools/art/recipes/types.ts';
import {workStyles, type Mover} from './clips.ts';
import {rigOf, type Rig} from './rig.ts';
import {heldTool, placementNow, spotOn} from './toolSwing.ts';
import {
  isQuiet,
  QUIET_SPOTS,
  quietSeconds,
  seiza,
  workingQuiet,
  type QuietStyle,
} from './workClipsQuiet.ts';

type Triple = readonly [number, number, number];

/** Bones by name: what each hangs from, and where from that. */
function body(toolPiece?: string): THREE.Object3D {
  const root = new THREE.Group();
  const bones = new Map<string, THREE.Bone>();
  const add = (name: string, parent: string | null, at: Triple): void => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(...at);
    (parent ? bones.get(parent)! : root).add(bone);
    bones.set(name, bone);
  };
  add('pelvis', null, [0, 0.95, 0]);
  add('spine_01', 'pelvis', [0, 0.1, 0]);
  add('spine_02', 'spine_01', [0, 0.14, 0]);
  add('spine_03', 'spine_02', [0, 0.14, 0]);
  add('neck_01', 'spine_03', [0, 0.16, 0]);
  add('head', 'neck_01', [0, 0.08, 0]);
  for (const [side, out] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    add(`thigh_${side}`, 'pelvis', [0.09 * out, -0.05, 0]);
    add(`calf_${side}`, `thigh_${side}`, [0, -0.42, 0.01]);
    add(`foot_${side}`, `calf_${side}`, [0, -0.42, -0.01]);
    add(`upperarm_${side}`, 'spine_03', [0.18 * out, 0.1, 0]);
    // Forward from the elbow, as the designs hold what is in the hands.
    add(`lowerarm_${side}`, `upperarm_${side}`, [0.02 * out, -0.28, 0.02]);
    add(`hand_${side}`, `lowerarm_${side}`, [-0.03 * out, -0.07, 0.25]);
    const hand = `hand_${side}`;
    for (const [finger, across] of [
      ['index', 0.03],
      ['middle', 0.005],
    ] as const) {
      add(`${finger}_01_${side}`, hand, [0, across, 0.08]);
      // Curled, as a hand that holds something is.
      add(`${finger}_02_${side}`, `${finger}_01_${side}`, [
        -0.03 * out,
        0,
        0.02,
      ]);
      add(`${finger}_03_${side}`, `${finger}_02_${side}`, [
        -0.02 * out,
        0,
        -0.025,
      ]);
    }
    add(`thumb_01_${side}`, hand, [0, 0.04, 0.03]);
    add(`thumb_02_${side}`, `thumb_01_${side}`, [0, 0.02, 0.03]);
    add(`thumb_03_${side}`, `thumb_02_${side}`, [0, 0, 0.03]);
  }
  if (toolPiece) {
    const piece = new THREE.Group();
    piece.name = toolPiece;
    piece.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02)));
    bones.get('hand_r')!.add(piece);
  }
  return root;
}

const TOOLS: Partial<Record<QuietStyle, string>> = {
  brew: 'SM_Prop_Ladle_01',
  serve: 'SM_Prop_Ladle_01',
  rinse: 'SM_Prop_Ladle_01',
  write: 'SM_Prop_Brush_01',
  read: 'SM_Prop_Brush_01',
  reckon: 'SM_Prop_Brush_01',
  sweep: 'SM_Prop_Broom_01',
  pray: 'SM_Prop_Broom_01',
};

const STYLES = Object.keys({
  brew: 0,
  serve: 0,
  rinse: 0,
  write: 0,
  read: 0,
  reckon: 0,
  purify: 0,
  worship: 0,
  sweep: 0,
  pray: 0,
} satisfies Record<QuietStyle, 0>) as QuietStyle[];

function worker(style: QuietStyle): {rig: Rig; mover: Mover} {
  const root = body(TOOLS[style]);
  const tool = heldTool(root);
  root.updateMatrixWorld(true);
  return {
    rig: rigOf(root),
    mover: {
      role: 'civilian',
      work: style,
      works: [style],
      swing: {l: 0, r: 0},
      tool,
    },
  };
}

/** Where the tool's working end is at `t` of a motion. */
function headAt(style: QuietStyle, t: number): THREE.Vector3 {
  const {rig, mover} = worker(style);
  workingQuiet(rig, t, mover);
  const tool = mover.tool!;
  return spotOn(rig, tool, placementNow(rig, tool), tool.shape.head!);
}

const spot = ([x, y, z]: Triple): THREE.Vector3 => new THREE.Vector3(x, y, z);

describe('the quiet trades’ motions', () => {
  it('kneels with knees and insteps on the ground, sitting low', () => {
    const {rig} = worker('pray');
    seiza(rig);
    for (const side of ['l', 'r']) {
      expect(rig.where(`calf_${side}`).y).toBeGreaterThan(0.04);
      expect(rig.where(`calf_${side}`).y).toBeLessThan(0.12);
      expect(rig.where(`foot_${side}`).y).toBeGreaterThan(0.04);
      // The heels are behind the knees, under the hips.
      expect(rig.where(`foot_${side}`).z).toBeLessThan(
        rig.where(`calf_${side}`).z - 0.3,
      );
    }
    expect(rig.where('pelvis').y).toBeLessThan(0.35);
  });

  it.each(STYLES)('%s keeps everybody out of the ground, and loops', style => {
    expect(isQuiet(style)).toBe(true);
    expect(quietSeconds(style)).toBeGreaterThan(0);
    const {rig, mover} = worker(style);
    const joints = ['foot_l', 'foot_r', 'calf_l', 'calf_r', 'hand_l', 'hand_r'];
    const at = (t: number): THREE.Vector3[] => {
      rig.reset();
      workingQuiet(rig, t, mover);
      return joints.map(joint => rig.where(joint));
    };
    for (let n = 0; n < 24; n++) {
      for (const joint of at(n / 24)) {
        expect(Number.isFinite(joint.x + joint.y + joint.z)).toBe(true);
        expect(joint.y).toBeGreaterThan(0.02);
      }
    }
    const first = at(0);
    for (const [i, joint] of at(0.9999).entries()) {
      expect(joint.distanceTo(first[i]!)).toBeLessThan(0.03);
    }
  });

  it('dips the ladle into the kettle, and into the basin', () => {
    for (const [style, at, t] of [
      ['brew', QUIET_SPOTS.kettle, 0.27],
      ['rinse', QUIET_SPOTS.basin, 0.24],
    ] as const) {
      const cup = headAt(style, t);
      const mouth = spot(at);
      expect(Math.hypot(cup.x - mouth.x, cup.z - mouth.z)).toBeLessThan(0.03);
      expect(cup.y).toBeLessThan(mouth.y);
      expect(cup.y).toBeGreaterThan(mouth.y - 0.12);
    }
  });

  it('wets the brush on the ink stone and draws it on the table', () => {
    expect(
      headAt('write', 0.13).distanceTo(spot(QUIET_SPOTS.ink)),
    ).toBeLessThan(0.02);
    const top = QUIET_SPOTS.table[1];
    // The middle of each of the three strokes.
    for (const t of [0.37, 0.58, 0.79]) {
      const tip = headAt('write', t);
      expect(tip.y).toBeGreaterThan(top);
      expect(tip.y).toBeLessThan(top + 0.03);
      expect(tip.z).toBeGreaterThan(QUIET_SPOTS.table[2]);
    }
  });

  it('draws the broom across the ground, a wide stroke', () => {
    const stroke = [0.12, 0.25, 0.4, 0.55].map(t => headAt('sweep', t));
    for (const head of stroke) {
      expect(head.y).toBeGreaterThan(0);
      expect(head.y).toBeLessThan(0.06);
    }
    expect(stroke.at(-1)!.x - stroke[0]!.x).toBeGreaterThan(0.9);
    // Carried back clear of it.
    expect(headAt('sweep', 0.82).y).toBeGreaterThan(0.12);
  });

  it('lays the broom down while the monk prays', () => {
    const {rig, mover} = worker('pray');
    workingQuiet(rig, 0.3, mover);
    const tool = mover.tool!;
    const lying = placementNow(rig, tool);
    expect(lying.at.y).toBeLessThan(0.2);
    expect(lying.at.distanceTo(rig.where('hand_r'))).toBeGreaterThan(0.4);
  });
});

describe('the quiet buildings', () => {
  const recipe = (key: string): BuildingRecipe =>
    BUILDING_RECIPES.find(r => r.key === key)!;
  const marks = (r: BuildingRecipe): readonly WorkPlace[] =>
    [r.post!].flat() as WorkPlace[];
  const piece = (r: BuildingRecipe, name: string): PiecePart =>
    r.parts.find((p): p is PiecePart => 'piece' in p && p.piece === name)!;
  /** A spot given from a work place, in the building's metres. */
  const from = (mark: WorkPlace, [left, up, ahead]: Triple): Triple => {
    const h = (mark.face * Math.PI) / 180;
    return [
      mark.x + left * Math.cos(h) + ahead * Math.sin(h),
      (mark.up ?? 0) + up,
      mark.z - left * Math.sin(h) + ahead * Math.cos(h),
    ];
  };

  it.each([
    ['teaHouse', 'teaMaster'],
    ['scribeHouse', 'scribe'],
    ['shrine', 'priest'],
    ['temple', 'monk'],
  ])('%s sends its %s round places with a motion each', (key, trade) => {
    const works = workStyles(trade);
    const round = marks(recipe(key));
    expect(round.length).toBeGreaterThan(1);
    for (const mark of round) {
      expect(works[mark.work ?? 0]).toBeDefined();
      // Inside the footprint, clear of its edge.
      const half = recipe(key).size * 2 - 0.3;
      expect(Math.abs(mark.x)).toBeLessThan(half);
      expect(Math.abs(mark.z)).toBeLessThan(half);
    }
    // Every motion of the trade is made somewhere.
    expect(new Set(round.map(mark => mark.work ?? 0)).size).toBe(works.length);
  });

  it('has the kettle before the hearth and the water before the basin’s place', () => {
    const tea = recipe('teaHouse');
    const [rinse, hearth] = marks(tea) as [WorkPlace, WorkPlace];
    const kettle = piece(tea, 'SM_Prop_Kettle_01');
    const mouth = from(hearth, QUIET_SPOTS.kettle);
    expect(kettle.at[0]).toBeCloseTo(mouth[0], 2);
    expect(kettle.at[2]).toBeCloseTo(mouth[2], 2);
    // The kettle's piece is 0.4 m tall: the ladle goes in at its top.
    expect(kettle.at[1] + 0.4).toBeGreaterThan(mouth[1]);
    expect(kettle.at[1] + 0.3).toBeLessThan(mouth[1]);
    // The water lies 0.1 m west of the basin's pivot and 0.43 m up, in the
    // piece's own metres.
    const basin = piece(tea, 'SM_Prop_Water_Basin_01_Insert_01');
    const scale = basin.scale as number;
    const water = from(rinse, QUIET_SPOTS.basin);
    expect(basin.at[0] - 0.1 * scale).toBeCloseTo(water[0], 2);
    expect(0.43 * scale).toBeCloseTo(water[1], 2);
    expect(basin.at[2]).toBeCloseTo(water[2], 2);
  });

  it('has the map table’s edge and the ink stone before the scribe’s place', () => {
    const house = recipe('scribeHouse');
    const desk = marks(house)[1]!;
    // The table: 0.954 m wide and 0.308 m tall in its own metres, turned a
    // quarter so its width runs north to south.
    const table = piece(house, 'SM_Prop_Table_01');
    const [sx, sy] = table.scale as Triple;
    const edge = from(desk, QUIET_SPOTS.table);
    expect(table.at[2] - 0.477 * sx).toBeCloseTo(edge[2], 1);
    expect(0.308 * sy).toBeCloseTo(edge[1], 1);
    const stone = piece(house, 'SM_Prop_Inkstone_01');
    // The first is the study's; the one on the map is by the scribe's hand.
    const onMap = house.parts.filter(
      (p): p is PiecePart => 'piece' in p && p.piece === stone.piece,
    )[1]!;
    const ink = from(desk, QUIET_SPOTS.ink);
    expect(onMap.at[0]).toBeCloseTo(ink[0], 2);
    expect(onMap.at[2]).toBeCloseTo(ink[2], 2);
    expect(ink[1] - onMap.at[1]).toBeGreaterThan(0);
    expect(ink[1] - onMap.at[1]).toBeLessThan(0.05);
  });

  it('keeps the priest out in front of the gate, which would hide him', () => {
    const shrine = recipe('shrine');
    const gate = piece(shrine, 'SM_Prop_Torii_Gate_01');
    for (const mark of marks(shrine)) {
      expect(mark.z).toBeGreaterThan(gate.at[2] + 0.4);
    }
  });
});
