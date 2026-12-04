import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {Fog} from '../fog.ts';
import {ArtAtlas, WHITE_LAYER} from './atlas.ts';
import {bakeGroup, DARK_ROOM, opened} from './bake.ts';
import type {ArtModel, BuildingKit} from './buildingKit.ts';
import {BuildingLayer} from './buildingLayer.ts';

/** A model of one triangle, with no holes to cut. */
function model(): ArtModel {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2]);
  geometry.setAttribute(
    'aArt',
    new THREE.Float32BufferAttribute([WHITE_LAYER, 0, 0], 3),
  );
  return {geometry, height: 1, chimney: null, triangles: 1};
}

function sides(layer: BuildingLayer): THREE.Side[] {
  const out: THREE.Side[] = [];
  layer.group.traverse(thing => {
    if (thing instanceof THREE.InstancedMesh && thing.visible) {
      out.push((thing.material as THREE.Material).side);
    }
  });
  return out;
}

describe('which sides of a building are drawn', () => {
  const stakes = [model(), model(), model(), model()];
  const kit = {
    stake: (side: number) => stakes[side]!,
  } as unknown as BuildingKit;
  const white = new THREE.Color(0xffffff);
  const built = (): BuildingLayer =>
    new BuildingLayer(kit, new ArtAtlas(), new Fog(8, 0));

  it('is the front alone once it stands', () => {
    const layer = built();
    layer.begin();
    layer.add(model(), new THREE.Matrix4(), white);
    layer.end();
    expect(sides(layer)).toEqual([THREE.FrontSide]);
  });

  it('is both while it goes up, in its shadow too', () => {
    const layer = built();
    layer.begin();
    layer.addRising(1, model(), new THREE.Matrix4(), white, 0.5);
    layer.end();
    expect(sides(layer)).toEqual([THREE.DoubleSide]);
    const materials: THREE.Material[] = [];
    layer.group.traverse(thing => {
      if (thing instanceof THREE.InstancedMesh && thing.visible) {
        materials.push(thing.material as THREE.Material);
      }
    });
    expect(materials[0]!.shadowSide).toBe(THREE.DoubleSide);
  });
});

describe('a geometry drawn with both sides', () => {
  it('leaves out the copies made for the backs, and keeps the faces', () => {
    const geometry = new THREE.BufferGeometry();
    // A face, its copy on vertices of its own, wound the other way, and one
    // more face elsewhere.
    const face = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [...face, ...face, 0, 0, 1, 1, 0, 1, 0, 1, 1],
        3,
      ),
    );
    geometry.setIndex([0, 1, 2, 3, 5, 4, 6, 7, 8]);
    const open = opened(geometry);
    expect([...open.index!.array]).toEqual([0, 1, 2, 6, 7, 8]);
    expect(open.getAttribute('position')).toBe(
      geometry.getAttribute('position'),
    );
  });
});

describe('a room’s dark inside', () => {
  const box = (): THREE.Mesh =>
    new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial(),
    );

  it('is drawn on a finished building and not on one going up', () => {
    const group = new THREE.Group();
    const room = box();
    room.userData[DARK_ROOM] = true;
    // First in the group: the bake must still put it last.
    const wall = box();
    wall.position.set(3, 0, 0);
    group.add(room, wall);
    const geometry = bakeGroup(group, new ArtAtlas());
    expect(geometry.index!.count).toBe(2 * 36);
    const open = opened(geometry);
    expect(open.index!.count).toBe(36);
    const position = open.getAttribute('position');
    for (const v of open.index!.array) {
      expect(position.getX(v)).toBeGreaterThan(2);
    }
  });
});
