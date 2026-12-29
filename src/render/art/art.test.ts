/** The parts of the art path that need neither the art nor a graphics chip. */
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {describe, expect, it} from 'vitest';
import {
  PADDY_EXTRAS,
  PADDY_PLOTS,
  PADDY_WORK,
  paddyAt,
} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import {bareHorse} from '../../../tools/art/lib/horse.ts';
import {packTack, ridingTack} from '../../../tools/art/lib/horseTack.ts';
import {partsWithin} from '../../../tools/art/lib/trim.ts';
import {BUILDING_RECIPES} from '../../../tools/art/recipes/buildings.ts';
import {GOOD_RECIPES} from '../../../tools/art/recipes/goods.ts';
import {UNIT_RECIPES} from '../../../tools/art/recipes/units.ts';
import {BUILDING_DEFS} from '../../sim/defs/buildings.ts';
import {GOOD_DEFS, NO_GOOD} from '../../sim/defs/goods.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import * as Action from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {floorUnder} from '../floor.ts';
import {artMaterial} from './artMaterial.ts';
import {
  ArtAtlas,
  bleed,
  LAYER_SIZE,
  RELIEF_SIZE,
  WHITE_LAYER,
} from './atlas.ts';
import {BARE, BARE_STEP, bakeGroup, TEAM} from './bake.ts';
import {heldPhase, workStyle} from './clips.ts';
import {
  bowmanKind,
  clipFor,
  cradleClip,
  designOf,
  type UnitSeen,
} from './peopleLayer.ts';
import {rigOf} from './rig.ts';
import {snowyRoofs} from './seasonShader.ts';
import {heldTool} from './toolSwing.ts';
import {personKeys} from './unitKit.ts';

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
    expect(personKeys()).toHaveLength(28);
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
      expect(rows(at)).toHaveLength(PADDY_PLOTS.length);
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

  it('stands the weir’s gate at the paddy’s north edge, its work planted', () => {
    type Parts = ReturnType<typeof paddyAt>;
    const at = (parts: Parts) => parts.flatMap(p => ('at' in p ? [p.at] : []));
    // How far from the middle of the footprint each part reaches, on the
    // ground plan. A block runs its height from `at`, tilted and turned as
    // kit.ts pole() lays it, and is as wide as its size across. A piece is
    // as big as the pack says, scaled, about its `at`, which for these
    // pieces is its middle on the ground plan; tilted, its height may lie
    // flat.
    const sizes = new Map(
      Object.entries(
        JSON.parse(
          readFileSync(
            new URL('../../../synty/glb/manifest.json', import.meta.url),
            'utf8',
          ),
        ) as Record<string, {size: [number, number, number]}>,
      ).map(([path, {size}]) => [
        path.split('/').pop()!.replace('.glb', ''),
        size,
      ]),
    );
    const reach = (parts: Parts) =>
      parts.flatMap(p => {
        if ('block' in p) {
          const tilt = ((p.tilt?.[0] ?? 0) * Math.PI) / 180;
          const turn = ((p.turn ?? 0) * Math.PI) / 180;
          const [x, , z] = p.at;
          const long = p.size[1] * Math.sin(tilt);
          const half = Math.hypot(p.size[0], p.size[2]) / 2;
          return [x, x + long * Math.sin(turn)].flatMap(ex =>
            [z, z + long * Math.cos(turn)].map(
              ez => Math.max(Math.abs(ex), Math.abs(ez)) + half,
            ),
          );
        }
        if ('piece' in p) {
          const size = sizes.get(p.piece);
          if (!size) throw new Error(`no size for ${p.piece}`);
          const [sx, sy, sz] =
            typeof p.scale === 'number'
              ? [p.scale, p.scale, p.scale]
              : (p.scale ?? [1, 1, 1]);
          const across = p.tilt
            ? Math.max(size[1] * sy, size[2] * sz)
            : size[2] * sz;
          const half = Math.hypot(size[0] * sx, across) / 2;
          const [x, , z] = p.at;
          return [Math.max(Math.abs(x), Math.abs(z)) + half];
        }
        return [];
      });
    const posts = PADDY_EXTRAS.weir().filter(
      p => 'piece' in p && p.piece === 'SM_Bld_Fence_End_01',
    );
    expect(posts).toHaveLength(2);
    expect(at(posts).every(([, , z]) => z < -3.4)).toBe(true);
    // Nothing past the footprint by more than a scaffold's poles may go.
    for (const parts of [PADDY_EXTRAS.weir(), PADDY_WORK.weir()]) {
      for (const far of reach(parts)) {
        expect(far).toBeLessThanOrEqual(4.15);
      }
    }
    // The frame's poles stand from deep enough to be brought to the ground.
    const bamboo = PADDY_WORK.weir().filter(
      p => 'block' in p && p.surface === 'bamboo' && (p.tilt?.[0] ?? 0) < 1,
    );
    expect(bamboo.length).toBeGreaterThanOrEqual(4);
    expect(bamboo.every(p => 'at' in p && p.at[1] < -2)).toBe(true);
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

  it('is the high corner, so nothing flat is buried', () => {
    expect(floorUnder(map(0.4), footprint)).toBeCloseTo(0.1);
  });

  it('is raised no further than a limit', () => {
    expect(floorUnder(map(8), footprint)).toBeCloseTo(1.125 + 0.3);
  });

  it('is the mean for a field, which is laid on the ground', () => {
    // Nine of the sixteen corners counted touch the high tile.
    expect(floorUnder(map(0.4), footprint, true)).toBeCloseTo(0.05625);
  });
});

describe('a horse’s tack', () => {
  it.each([
    ['ridden', ridingTack],
    ['pack', packTack],
  ] as const)('gives one cloth to the owner’s colour (%s)', (_, tack) => {
    const horse = bareHorse();
    tack(horse);
    const owned: THREE.Object3D[] = [];
    horse.object.traverse(c => {
      if (c.userData[TEAM] === true) owned.push(c);
    });
    expect(owned).toHaveLength(1);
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
    const cut = partsWithin(whole, {above: 1.5});
    // The tall box's twelve triangles, its low corners and all.
    expect(cut.index!.count / 3).toBe(12);
    const used = [...cut.index!.array].map(i =>
      cut.getAttribute('position').getX(i),
    );
    expect(Math.min(...used)).toBeGreaterThan(2);
    // The geometry it came from is untouched.
    expect(whole.index!.count / 3).toBe(24);
  });

  it('drops what only starts over a height', () => {
    const whole = piece();
    // Both boxes reach below 1.5; neither does below their feet.
    expect(partsWithin(whole, {below: 1.5}).index!.count / 3).toBe(24);
    expect(partsWithin(whole, {below: -10}).index!.count).toBe(0);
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

  it('brings a load a few steps in the arm as it would on its back', () => {
    expect(cradleClip('haul', 1)).toBe('cradle');
    expect(cradleClip('haulRun', 1)).toBe('cradle');
    expect(cradleClip('hoist', 1)).toBe('cradleHoist');
    expect(cradleClip('idle', 1)).toBe('cradleIdle');
    // Empty-handed it walks, stoops and stands as anyone.
    expect(cradleClip('walk', 0)).toBe(null);
    expect(cradleClip('stoop', 0)).toBe(null);
    expect(cradleClip('idle', 0)).toBe(null);
  });

  it('walks, hauls, works and fights by what it is doing', () => {
    expect(clipFor(unit({moving: true}))).toBe('walk');
    // Sent for a load, its hands are empty until it has hold of it.
    expect(clipFor(unit({moving: true, good: Good.log}))).toBe('walk');
    expect(clipFor(unit({moving: true, good: Good.log, count: 1}))).toBe(
      'haul',
    );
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

  it('draws whoever shoots from a watchtower with a bow, as the sim has all but a musketeer shoot', () => {
    for (const kind of [U.worker, U.ashigaru, U.samurai]) {
      // A samurai leaves his horse below.
      const drawn = bowmanKind(kind, true);
      expect(drawn).toBe(kind === U.samurai ? U.worker : kind);
      expect(designOf(drawn, Job.none, NO_GOOD, NO_GOOD, true)).toBe('archer');
      const up = unit({kind: drawn, aloft: true, action: Action.fight});
      expect(clipFor(up)).toBe('fight');
    }
    expect(bowmanKind(U.musketeer, true)).toBe(U.musketeer);
    expect(designOf(U.musketeer, Job.none, NO_GOOD, NO_GOOD, true)).toBe(
      'musketeer',
    );
    // On the ground a samurai rides.
    expect(bowmanKind(U.samurai, false)).toBe(U.samurai);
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

  it('marks the work of a trade, which snow does not lie on', () => {
    const group = new THREE.Group();
    const roof = new THREE.Mesh(triangle(), new THREE.MeshLambertMaterial());
    const anvil = new THREE.Mesh(triangle(), new THREE.MeshLambertMaterial());
    anvil.position.set(2, 0, 0);
    anvil.userData[BARE] = true;
    group.add(roof, anvil);
    const art = bakeGroup(group, new ArtAtlas()).getAttribute('aArt');
    expect([art.getZ(0), art.getZ(art.count - 1)]).toEqual([0, BARE_STEP]);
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

  it('gives the atlas a texture’s normal map with it', () => {
    const map = new THREE.Texture();
    const normalMap = new THREE.Texture();
    const asked: unknown[] = [];
    class Watched extends ArtAtlas {
      override layerOf(...args: Parameters<ArtAtlas['layerOf']>): number {
        asked.push(args);
        return super.layerOf(...args);
      }
    }
    bakeGroup(
      new THREE.Mesh(
        triangle(),
        new THREE.MeshLambertMaterial({map, normalMap}),
      ),
      new Watched(),
    );
    expect(asked).toEqual([[map, false, normalMap]]);
  });

  it('is level until a restored atlas is given its relief', () => {
    const names = ['', 'T_Wall'];
    const atlas = ArtAtlas.restore(
      {names, cutout: [false, false]},
      new Uint8Array(LAYER_SIZE * LAYER_SIZE * 4 * names.length),
    );
    // One texel, which a layer past the end reads too (GLSL ES 3.0, 8.8).
    const level = atlas.relief.value;
    expect([...level.image.data!]).toEqual([128, 128]);
    let disposed = false;
    level.addEventListener('dispose', () => (disposed = true));
    atlas.giveRelief(new Uint8Array(RELIEF_SIZE * RELIEF_SIZE * 2 * 2));
    const {image, format, colorSpace} = atlas.relief.value;
    expect(disposed).toBe(true);
    expect([image.width, image.height, image.depth]).toEqual([
      RELIEF_SIZE,
      RELIEF_SIZE,
      names.length,
    ]);
    expect([format, colorSpace]).toEqual([THREE.RGFormat, THREE.NoColorSpace]);
  });

  it('finds every shader chunk the art and its snow are patched into', () => {
    const material = artMaterial(new ArtAtlas());
    snowyRoofs(material);
    const {vertexShader, fragmentShader} = THREE.ShaderLib.lambert;
    const shader = {vertexShader, fragmentShader, uniforms: {}};
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms).toHaveProperty('uArtRelief');
    // The snow says how much relief is left before the relief is read.
    const at = (text: string): number => {
      const found = shader.fragmentShader.indexOf(text);
      expect(found, text).toBeGreaterThan(-1);
      return found;
    };
    expect(at('float artRelief = 1.0')).toBeLessThan(at('artRelief *='));
    expect(at('artRelief *=')).toBeLessThan(at('texture( uArtRelief'));
    expect(at('texture( uArtRelief')).toBeLessThan(
      at('<lights_lambert_fragment>'),
    );
  });
});
