/** The parts of the art path that need neither the art nor a graphics chip. */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {describe, expect, it} from 'vitest';
import {paddyAt} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import {saddle} from '../../../tools/art/lib/tack.ts';
import {partsAbove} from '../../../tools/art/lib/trim.ts';
import {BUILDING_RECIPES} from '../../../tools/art/recipes/buildings.ts';
import {GOOD_RECIPES} from '../../../tools/art/recipes/goods.ts';
import {UNIT_RECIPES} from '../../../tools/art/recipes/units.ts';
import {BUILDING_DEFS} from '../../sim/defs/buildings.ts';
import {GOOD_DEFS, NO_GOOD} from '../../sim/defs/goods.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import * as Action from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {floorUnder} from '../buildings.ts';
import {ArtAtlas, bleed, WHITE_LAYER} from './atlas.ts';
import {bakeGroup, TEAM} from './bake.ts';
import {heldPhase, workStyle} from './clips.ts';
import {loadGameArt} from './gameArt.ts';
import {isJacket, tintJacket, type Texel} from './jacket.ts';
import {clipFor, designOf, type UnitSeen} from './peopleLayer.ts';
import {rigOf} from './rig.ts';
import {heldTool} from './toolSwing.ts';
import {personKeys} from './unitKit.ts';

describe('without the art', () => {
  it('is not to be had outside a browser, so the stand-ins are drawn', async () => {
    expect(await loadGameArt()).toBeNull();
  });
});

describe('the designs the game draws', () => {
  it('has one for every building, on a footprint of the same size', () => {
    for (const def of BUILDING_DEFS) {
      const recipe = BUILDING_RECIPES.find(r => r.key === def.key);
      expect(recipe?.size, def.key).toBe(def.size);
    }
  });

  it('has one for the carrier, every trade and every soldier', () => {
    const keys = new Set(UNIT_RECIPES.map(r => r.key));
    expect(personKeys().filter(key => !keys.has(key))).toEqual([]);
    // The carrier's three looks, 21 trades and 3 soldiers.
    expect(personKeys()).toHaveLength(27);
  });

  it('has one for every good but the horse, which is the animal', () => {
    const keys = GOOD_RECIPES.map(r => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(
      GOOD_DEFS.filter(d => !keys.includes(d.key)).map(d => d.key),
    ).toEqual(['horse']);
  });

  it('has something for the tubs of every good a pole carries in them', () => {
    for (const def of GOOD_DEFS) {
      if (designOf(U.settler, Job.none, def.id) !== 'carrierPole') continue;
      expect(
        GOOD_RECIPES.find(r => r.key === def.key)?.tub,
        def.key,
      ).toBeDefined();
    }
  });

  it('has a boat', () => {
    expect(BUILDING_RECIPES.some(r => r.key === 'boat')).toBe(true);
  });

  it('draws the paddy at every stage, reaped plants gone', () => {
    type Stage = Parameters<typeof paddyAt>[0];
    const field = (stage: Stage) => {
      const part = paddyAt(stage).find(p => 'field' in p);
      if (!part || !('field' in part)) throw new Error('no field');
      return part.field;
    };
    const rows = (at: Stage['field'], standing = 1) =>
      field({field: at, grown: 1, standing}).rows;
    expect(rows('water')).toHaveLength(0);
    for (const at of ['seedlings', 'green', 'ripe'] as const) {
      expect(rows(at)).toHaveLength(3);
      expect(rows(at).every(r => r.blades > 0 && r.share === 1)).toBe(true);
      expect(rows(at, 0.5).every(r => r.share === 0.5)).toBe(true);
    }
    // Stubble where the rice stood, after the harvest and under the snow.
    for (const at of ['stubble', 'frozen'] as const) {
      expect(rows(at).every(r => r.share === 0 && r.stubble)).toBe(true);
    }
  });

  it('shows the paddy upgrades and the survey', () => {
    const plain = paddyAt({field: 'green', grown: 1, standing: 1});
    const improved = paddyAt({
      field: 'green',
      grown: 1,
      standing: 1,
      weir: true,
      ash: true,
      surveyed: true,
    });
    expect(improved.length).toBeGreaterThan(plain.length + 10);
  });
});

describe('the floor under a building', () => {
  // Level ground but for one tile inside the footprint, which stands higher.
  const map = (rise: number) => {
    const height = new Float32Array(8 * 8);
    height[3 * 8 + 3] = rise;
    return {size: 8, height} as Parameters<typeof floorUnder>[0];
  };
  const footprint = {x: 2, y: 2, side: 2};

  it('is the mean of the ground for a stand-in', () => {
    // Nine of the sixteen corners counted touch the high tile.
    expect(floorUnder(map(0.4), footprint, false)).toBeCloseTo(0.05625);
  });

  it('is the high corner for the art, so nothing flat is buried', () => {
    expect(floorUnder(map(0.4), footprint, true)).toBeCloseTo(0.1);
  });

  it('raises the art no further than a limit', () => {
    expect(floorUnder(map(8), footprint, true)).toBeCloseTo(1.125 + 0.3);
  });

  it('is the mean for a field, which is laid on the ground', () => {
    expect(floorUnder(map(0.4), footprint, true, true)).toBeCloseTo(0.05625);
  });
});

describe('a settler’s jacket', () => {
  // The worker's palette, as read from the pack's body.
  const navy: Texel[] = [
    [0x30, 0x30, 0x52],
    [0x29, 0x29, 0x46],
    [0x23, 0x23, 0x3c],
  ];
  const other: Texel[] = [
    [0xd3, 0xa0, 0x79],
    [0xb8, 0xb7, 0xa8],
    [0x6b, 0x57, 0x3f],
    [0x4b, 0x3b, 0x37],
    [0x26, 0x1f, 0x1e],
    [0, 0, 0],
  ];

  it('is the navy, and nothing else the body wears', () => {
    expect(navy.filter(isJacket)).toHaveLength(navy.length);
    expect(other.filter(isJacket)).toEqual([]);
  });

  it('goes to the owner’s colour, its darker folds still darker', () => {
    // Four vertices of the body's palette, and one of another texture.
    const texels = [navy[0]!, navy[2]!, other[0]!, other[1]!, navy[0]!];
    const geometry = new THREE.BufferGeometry();
    const set = (name: string, size: number, values: number[]) =>
      geometry.setAttribute(
        name,
        new THREE.Float32BufferAttribute(values, size),
      );
    set(
      'aUv',
      2,
      texels.flatMap((_, i) => [i, 0]),
    );
    set(
      'aArt',
      3,
      [3, 3, 3, 3, 4].flatMap(layer => [layer, 0, 0]),
    );
    set('color', 3, Array<number>(15).fill(1));
    set('tintMask', 1, Array<number>(5).fill(0));
    expect(tintJacket(geometry, 3, u => texels[u]!)).toBe(2);
    const read = (name: string, i: number) =>
      geometry.getAttribute(name).getX(i);
    expect([0, 1, 2, 3, 4].map(i => read('tintMask', i))).toEqual([
      1, 1, 0, 0, 0,
    ]);
    expect(read('aArt', 0)).toBe(WHITE_LAYER);
    expect(read('aArt', 2)).toBe(3);
    expect(read('color', 0)).toBeCloseTo(1);
    expect(read('color', 1)).toBeLessThan(0.8);
    expect(read('color', 2)).toBe(1);
  });
});

describe('a saddle', () => {
  it('gives its cloth alone to the owner’s colour', () => {
    // A barrel for a horse's back.
    const fitted = saddle((z, turn) => {
      const a = turn * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * 0.3, 1.2 + Math.sin(a) * 0.3, z);
    });
    const owned = fitted.children.filter(c => c.userData[TEAM] === true);
    expect(owned).toHaveLength(1);
    expect(fitted.children.length).toBeGreaterThan(3);
  });
});

describe('cutting loose parts off a piece', () => {
  // Two boxes in one geometry: one on the floor, one that reaches up to 3.
  const piece = (): THREE.BufferGeometry => {
    const low = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const high = new THREE.BoxGeometry(1, 2, 1).translate(3, 2, 0);
    return mergeGeometries([low, high])!;
  };

  it('drops what stays low and keeps all of what reaches higher', () => {
    const whole = piece();
    const cut = partsAbove(whole, 1.5);
    // The tall box's twelve triangles, its low corners and all.
    expect(cut.index!.count / 3).toBe(12);
    const used = [...cut.index!.array].map(i =>
      cut.getAttribute('position').getX(i),
    );
    expect(Math.min(...used)).toBeGreaterThan(2);
    // The geometry it came from is untouched.
    expect(whole.index!.count / 3).toBe(24);
  });
});

describe('reaching with a limb', () => {
  // An arm of two half-metre bones, slightly bent, hanging from the origin.
  const arm = () => {
    const root = new THREE.Group();
    const bones = ['shoulder', 'elbow', 'wrist'].map(name => {
      const bone = new THREE.Bone();
      bone.name = name;
      return bone;
    });
    const [shoulder, elbow, wrist] = bones as [
      THREE.Bone,
      THREE.Bone,
      THREE.Bone,
    ];
    elbow.position.set(0, -0.4, -0.3);
    wrist.position.set(0, -0.4, 0.3);
    root.add(shoulder);
    shoulder.add(elbow);
    elbow.add(wrist);
    return rigOf(root);
  };

  it('brings the end to a target within reach, keeping its lengths', () => {
    const rig = arm();
    const target = new THREE.Vector3(0.3, -0.2, 0.5);
    rig.reach('shoulder', 'elbow', 'wrist', target);
    expect(rig.where('wrist').distanceTo(target)).toBeLessThan(1e-4);
    expect(rig.where('elbow').distanceTo(rig.where('shoulder'))).toBeCloseTo(
      0.5,
    );
    expect(rig.where('wrist').distanceTo(rig.where('elbow'))).toBeCloseTo(0.5);
  });

  it('points straight at one that is too far', () => {
    const rig = arm();
    rig.reach('shoulder', 'elbow', 'wrist', new THREE.Vector3(0, 0, 3));
    const end = rig.where('wrist');
    expect(end.z).toBeCloseTo(1, 3);
    expect(end.length()).toBeCloseTo(1, 3);
  });
});

describe('what a unit wears and plays', () => {
  const unit = (more: Partial<UnitSeen>): UnitSeen => ({
    id: 1,
    kind: U.settler,
    profession: Job.none,
    tint: new THREE.Color(),
    x: 0,
    floor: 0,
    z: 0,
    heading: 0,
    moving: false,
    speed: 0,
    action: Action.idle,
    ability: false,
    cooling: false,
    attacking: false,
    health: 255,
    good: NO_GOOD,
    count: 0,
    ...more,
  });

  it('dresses a settler by its trade and a soldier by its kind', () => {
    expect(designOf(U.settler, Job.none)).toBe('carrier');
    expect(designOf(U.worker, Job.woodcutter)).toBe('woodcutter');
    expect(designOf(U.samurai, Job.none)).toBe('samurai');
  });

  it('gives a carrier the pole only for what is small or loose', () => {
    const wears = (good: UnitSeen['good']) =>
      designOf(U.settler, Job.none, good);
    expect(wears(NO_GOOD)).toBe('carrier');
    for (const good of [Good.fish, Good.charcoal, Good.ironSand]) {
      expect(wears(good)).toBe('carrierPole');
    }
    for (const good of [Good.sake, Good.tea]) {
      expect(wears(good)).toBe('carrierSling');
    }
    for (const good of [Good.log, Good.stone, Good.rice, Good.spear]) {
      expect(wears(good)).toBe('carrier');
    }
    // A trade keeps its own look whatever it carries.
    expect(designOf(U.worker, Job.fisher, Good.fish)).toBe('fisher');
  });

  it('walks, hauls, works and fights by what it is doing', () => {
    expect(clipFor(unit({moving: true}))).toBe('walk');
    expect(clipFor(unit({moving: true, good: Good.log}))).toBe('haul');
    expect(clipFor(unit({action: Action.work, kind: U.worker}))).toBe('work');
    expect(clipFor(unit({}))).toBe('idle');
    expect(clipFor(unit({action: Action.dead, moving: true}))).toBe('death');
    const spear = {kind: U.ashigaru};
    expect(clipFor(unit({...spear, action: Action.fight}))).toBe('fight');
    expect(clipFor(unit({...spear, ability: true}))).toBe('brace');
    expect(clipFor(unit({...spear, ability: true, moving: true}))).toBe('walk');
    expect(clipFor(unit({...spear, attacking: true, moving: true}))).toBe(
      'charge',
    );
    const horse = {kind: U.samurai, moving: true};
    expect(clipFor(unit({...horse, ability: true}))).toBe('charge');
    const gun = {kind: U.musketeer, cooling: true};
    expect(clipFor(unit(gun))).toBe('reload');
    expect(clipFor(unit({...gun, moving: true}))).toBe('walk');
    expect(clipFor(unit({...gun, action: Action.fight}))).toBe('fight');
    expect(clipFor(unit({kind: U.samurai, cooling: true}))).toBe('idle');
  });

  it('gives each trade a way of working', () => {
    expect(workStyle('woodcutter')).toBe('chop');
    expect(workStyle('quarryWorker')).toBe('pick');
    expect(workStyle('digger')).toBe('dig');
    expect(workStyle('farmer')).toBe('reap');
    expect(workStyle('priest')).toBe('purify');
    expect(workStyle('merchant')).toBe('trade');
    expect(workStyle('forester')).toBe('plant');
  });

  it('holds a clip that plays once on its last frame', () => {
    expect(heldPhase(0.5, 24)).toBe(0.5);
    expect(heldPhase(7, 24)).toBe(23 / 24);
  });
});

describe('a tool for both hands', () => {
  /** An arm of two bones from a shoulder at the origin, bent forward. */
  const arm = (): THREE.Object3D => {
    const root = new THREE.Group();
    let parent: THREE.Object3D = root;
    for (const [name, x, y, z] of [
      ['upper', 0, 0, 0],
      ['fore', 0, -1, 0.3],
      ['hand_r', 0, -1, -0.3],
    ] as const) {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.set(x, y, z);
      parent.add(bone);
      parent = bone;
    }
    return root;
  };

  it('is hung from a bone of its own, and stays where it was', () => {
    const root = arm();
    const piece = new THREE.Group();
    piece.name = 'SM_Gen_Wep_Axe_01';
    piece.position.set(0.1, 0.2, 0.3);
    piece.rotation.set(0.4, 0.5, 0.6);
    root.getObjectByName('hand_r')!.add(piece);
    root.updateMatrixWorld(true);
    const before = piece.matrixWorld.clone();
    const tool = heldTool(root)!;
    root.updateMatrixWorld(true);
    expect(piece.parent).toBe(tool.bone);
    expect(tool.bone.parent!.name).toBe('hand_r');
    for (const [i, value] of piece.matrixWorld.elements.entries()) {
      expect(value).toBeCloseTo(before.elements[i]!);
    }
  });

  it('is not found in a hand that holds something else', () => {
    const root = arm();
    const piece = new THREE.Group();
    piece.name = 'SM_Prop_Tool_Tongs_01';
    root.getObjectByName('hand_r')!.add(piece);
    expect(heldTool(root)).toBeUndefined();
  });

  it('is reached for with the elbow on the side asked for', () => {
    const rig = rigOf(arm());
    const target = new THREE.Vector3(0, -1.2, 0.4);
    for (const side of [1, -1]) {
      rig.reset();
      rig.reach(
        'upper',
        'fore',
        'hand_r',
        target,
        new THREE.Vector3(side, 0, 0),
      );
      expect(rig.where('hand_r').distanceTo(target)).toBeLessThan(1e-3);
      expect(Math.sign(rig.where('fore').x)).toBe(side);
    }
  });

  it('can have its bone put anywhere, and taken back', () => {
    const rig = rigOf(arm());
    const was = rig.where('hand_r');
    rig.place('hand_r', new THREE.Matrix4().makeTranslation(3, 2, 1));
    expect(rig.where('hand_r').toArray()).toEqual([3, 2, 1]);
    rig.reset();
    expect(rig.where('hand_r').distanceTo(was)).toBeCloseTo(0);
  });
});

describe('baking a group into one geometry', () => {
  const triangle = (): THREE.BufferGeometry =>
    new THREE.PlaneGeometry(1, 1, 1, 1);

  it('keeps each part’s place, colour and owner’s cloth', () => {
    const group = new THREE.Group();
    const plain = new THREE.Mesh(
      triangle(),
      new THREE.MeshLambertMaterial({color: 0xff0000}),
    );
    plain.position.set(2, 0, 0);
    const cloth = new THREE.Mesh(
      triangle(),
      new THREE.MeshLambertMaterial({color: 0x123456}),
    );
    cloth.userData[TEAM] = true;
    group.add(plain, cloth);
    const geometry = bakeGroup(group, new ArtAtlas());
    expect(geometry.index!.count / 3).toBe(4);
    expect(geometry.boundingBox!.max.x).toBeCloseTo(2.5);
    const art = geometry.getAttribute('aArt');
    const colour = geometry.getAttribute('color');
    expect([art.getX(0), art.getY(0)]).toEqual([WHITE_LAYER, 0]);
    expect([colour.getX(0), colour.getY(0)]).toEqual([1, 0]);
    // The cloth is white, for the owner's colour to fill.
    expect([art.getY(4), colour.getX(4), colour.getY(4)]).toEqual([1, 1, 1]);
  });

  it('marks a roof’s eave edge for the snow to hang from', () => {
    const edge = triangle();
    // The roof's mark (tools/art/lib/roof.ts): 1 up, 2 down, 0 off the edge.
    edge.setAttribute(
      'aEave',
      new THREE.Float32BufferAttribute([1, 2, 0, 0], 1),
    );
    const geometry = bakeGroup(
      new THREE.Mesh(edge, new THREE.MeshLambertMaterial()),
      new ArtAtlas(),
    );
    const art = geometry.getAttribute('aArt');
    const at = geometry.getAttribute('position');
    // Each corner keeps its own mark, wherever the bake puts it.
    const marks = new Map(
      [0, 1, 2, 3].map(i => [
        `${at.getX(i)},${at.getY(i)},${at.getZ(i)}`,
        art.getZ(i),
      ]),
    );
    const source = edge.getAttribute('position');
    expect(
      [0, 1, 2, 3].map(i =>
        marks.get(`${source.getX(i)},${source.getY(i)},${source.getZ(i)}`),
      ),
    ).toEqual([3, 4, 0, 0]);
    expect(geometry.getAttribute('aEave')).toBeUndefined();
  });

  it('draws both sides of what has two', () => {
    const leaf = new THREE.Mesh(
      triangle(),
      new THREE.MeshLambertMaterial({side: THREE.DoubleSide}),
    );
    const geometry = bakeGroup(leaf, new ArtAtlas());
    expect(geometry.index!.count / 3).toBe(4);
    const normal = geometry.getAttribute('normal');
    expect(normal.getZ(0)).toBeCloseTo(1);
    expect(normal.getZ(normal.count - 1)).toBeCloseTo(-1);
  });

  it('spreads a leaf’s colour under its see-through surround', () => {
    // Four by four: one opaque green texel in clear black.
    const data = new Uint8Array(4 * 4 * 4);
    data.set([10, 200, 30, 255], 5 * 4);
    bleed(data, 4);
    for (let i = 0; i < 16; i++) {
      expect([...data.subarray(i * 4, i * 4 + 3)]).toEqual([10, 200, 30]);
      expect(data[i * 4 + 3]).toBe(i === 5 ? 255 : 0);
    }
  });

  it('gives each texture a layer of its own, once', () => {
    const atlas = new ArtAtlas();
    const a = new THREE.Texture();
    const b = new THREE.Texture();
    expect(atlas.layerOf(a, false)).toBe(1);
    expect(atlas.layerOf(b, true)).toBe(2);
    expect(atlas.layerOf(a, true)).toBe(1);
    expect(atlas.layers).toBe(3);
  });
});
