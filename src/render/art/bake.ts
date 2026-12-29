/**
 * Turns a three.js group of art, as the recipes build it, into plain
 * geometry for artMaterial.ts: every mesh moved into the group's space and
 * merged, with what its material said kept in each vertex.
 *
 * A vertex keeps only position, normal, uv (as `aUv`), colour, `aArt`: its
 * atlas layer, 1 where the owner's colour goes, and 1 where it lights itself
 * like a leaf (its third, which is 2 for a banner's crest, and 3 at the
 * upper and 4 at the lower corners of a roof's eave edge, `EAVE`, with
 * `BARE_STEP` added where snow does not lie); and
 * `aFit`, how far it is bent onto the ground under it (artMaterial.ts), 0 for
 * all but a field's edge.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {WHITE_LAYER, type ArtAtlas} from './atlas.ts';

/** Marks a mesh as taking the owner's colour: `mesh.userData[TEAM]`. */
export const TEAM = 'team';
/** Marks a mesh as a room's dark inside, which a building going up is drawn
 * without: `mesh.userData[DARK_ROOM]`. In a baked geometry,
 * `userData[DARK_ROOM]` is how many of its last indices are such rooms. */
export const DARK_ROOM = 'darkRoom';
/** The attribute that says how far a vertex is bent onto the ground. */
export const FIT = 'aFit';
/** Marks a mesh as work that snow does not lie on: `mesh.userData[BARE]`. */
export const BARE = 'bare';
/** What a bare vertex adds to the third of its `aArt`, whose kinds are 0 to
 * 4 (seasonShader.ts and artMaterial.ts read it back). */
export const BARE_STEP = 8;
/** The attribute a roof marks its eave edge with (tools/art/lib/roof.ts):
 * 1 at the edge's upper corners, 2 at its lower. */
const EAVE = 'aEave';

interface Look {
  layer: number;
  colour: THREE.Color;
  team: boolean;
  glow: boolean;
  /** A banner's crest, whose texels the shader picks by the owner's seat. */
  crest: boolean;
  flat: boolean;
  doubleSided: boolean;
  /** The mesh's own colour at each vertex shows, as the code-built fish's
   * does. */
  perVertex: boolean;
  /** Snow does not lie on it. */
  bare: boolean;
}

function lookOf(mesh: THREE.Mesh, material: THREE.Material, atlas: ArtAtlas) {
  const {map, normalMap, color, emissiveMap, flatShading} =
    material as THREE.MeshLambertMaterial;
  const team = mesh.userData[TEAM] === true;
  const look: Look = {
    layer: map
      ? atlas.layerOf(map, material.alphaTest > 0, normalMap)
      : WHITE_LAYER,
    // The owner's colour comes from the instance, so the cloth is white.
    colour: team ? new THREE.Color(0xffffff) : color.clone(),
    team,
    glow: !!map && emissiveMap === map,
    crest: mesh.userData['crest'] === true,
    flat: flatShading === true,
    doubleSided: material.side === THREE.DoubleSide,
    perVertex: material.vertexColors === true,
    bare: mesh.userData[BARE] === true,
  };
  return look;
}

/** The triangles `start` to `start + count` of a geometry's index, as a
 * geometry of their own with only the vertices they use. */
function cut(
  source: THREE.BufferGeometry,
  start: number,
  count: number,
): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal') as
    | THREE.BufferAttribute
    | undefined;
  const uv = source.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const index = source.index;
  const used = new Map<number, number>();
  const order: number[] = [];
  const indices: number[] = [];
  for (let i = start; i < start + count; i++) {
    const v = index ? index.getX(i) : i;
    let at = used.get(v);
    if (at === undefined) {
      at = order.length;
      used.set(v, at);
      order.push(v);
    }
    indices.push(at);
  }
  const positions = new Float32Array(order.length * 3);
  const normals = new Float32Array(order.length * 3);
  const uvs = new Float32Array(order.length * 2);
  for (const [at, v] of order.entries()) {
    positions.set(
      [position.getX(v), position.getY(v), position.getZ(v)],
      at * 3,
    );
    if (normal) {
      normals.set([normal.getX(v), normal.getY(v), normal.getZ(v)], at * 3);
    }
    if (uv) uvs.set([uv.getX(v), uv.getY(v)], at * 2);
  }
  const out = new THREE.BufferGeometry();
  const colour = source.getAttribute('color') as
    | THREE.BufferAttribute
    | undefined;
  if (colour) {
    const colours = new Float32Array(order.length * 3);
    for (const [at, v] of order.entries()) {
      colours.set([colour.getX(v), colour.getY(v), colour.getZ(v)], at * 3);
    }
    out.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  }
  const fit = source.getAttribute(FIT) as THREE.BufferAttribute | undefined;
  const fits = new Float32Array(order.length);
  if (fit) for (const [at, v] of order.entries()) fits[at] = fit.getX(v);
  out.setAttribute(FIT, new THREE.BufferAttribute(fits, 1));
  const eave = source.getAttribute(EAVE) as THREE.BufferAttribute | undefined;
  if (eave) {
    const eaves = new Float32Array(order.length);
    for (const [at, v] of order.entries()) eaves[at] = eave.getX(v);
    out.setAttribute(EAVE, new THREE.BufferAttribute(eaves, 1));
  }
  for (const name of ['skinIndex', 'skinWeight']) {
    const attribute = source.getAttribute(name) as
      | THREE.BufferAttribute
      | undefined;
    if (!attribute) continue;
    const values = new Float32Array(order.length * 4);
    for (const [at, v] of order.entries()) {
      for (let k = 0; k < 4; k++) {
        values[at * 4 + k] = attribute.getComponent(v, k);
      }
    }
    out.setAttribute(name, new THREE.BufferAttribute(values, 4));
  }
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(indices);
  if (!normal) out.computeVertexNormals();
  return out;
}

/** Facets, as a flat-shaded material draws them. */
function faceted(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const loose = geometry.toNonIndexed();
  geometry.dispose();
  loose.computeVertexNormals();
  loose.setIndex([...Array(loose.getAttribute('position').count).keys()]);
  return loose;
}

/** Every triangle wound the other way round. */
function flipWinding(geometry: THREE.BufferGeometry): void {
  const index = geometry.index!;
  for (let i = 0; i + 2 < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
}

/** The same faces seen from behind, as a double-sided material shows them. */
function backFaces(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const back = geometry.clone();
  flipWinding(back);
  const normal = back.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < normal.array.length; i++) normal.array[i]! *= -1;
  return back;
}

function paint(geometry: THREE.BufferGeometry, look: Look): void {
  const n = geometry.getAttribute('position').count;
  const own = look.perVertex ? geometry.getAttribute('color') : undefined;
  const eave = geometry.getAttribute(EAVE) as THREE.BufferAttribute | undefined;
  const colour = new Float32Array(n * 3);
  const art = new Float32Array(n * 3);
  const mixed = new THREE.Color();
  for (let i = 0; i < n; i++) {
    mixed.copy(look.colour);
    if (own) {
      mixed.r *= own.getX(i);
      mixed.g *= own.getY(i);
      mixed.b *= own.getZ(i);
    }
    mixed.toArray(colour, i * 3);
    art[i * 3] = look.layer;
    art[i * 3 + 1] = look.team ? 1 : 0;
    const edge = eave?.getX(i) ?? 0;
    const kind = edge > 0 ? 2 + edge : look.crest ? 2 : look.glow ? 1 : 0;
    art[i * 3 + 2] = kind + (look.bare ? BARE_STEP : 0);
  }
  geometry.deleteAttribute(EAVE);
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  geometry.setAttribute('aArt', new THREE.BufferAttribute(art, 3));
}

/**
 * The geometry of one mesh, moved by `matrix`: one part for each material it
 * has (and one more for the back of a double-sided one). A skinned mesh is
 * read as it was bound, so `matrix` is then its bind matrix.
 */
export function bakeMesh(
  mesh: THREE.Mesh,
  matrix: THREE.Matrix4,
  atlas: ArtAtlas,
): THREE.BufferGeometry[] {
  const source = mesh.geometry as THREE.BufferGeometry;
  const total = source.index?.count ?? source.getAttribute('position').count;
  const materials = [mesh.material].flat();
  const runs =
    Array.isArray(mesh.material) && source.groups.length > 0
      ? source.groups.map(g => ({
          start: g.start,
          count: Math.min(g.count, total - g.start),
          material: materials[g.materialIndex ?? 0]!,
        }))
      : [{start: 0, count: total, material: materials[0]!}];
  const mirrored = matrix.determinant() < 0;
  const parts: THREE.BufferGeometry[] = [];
  for (const run of runs) {
    if (run.count <= 0) continue;
    const look = lookOf(mesh, run.material, atlas);
    let geometry = cut(source, run.start, run.count);
    geometry.applyMatrix4(matrix);
    if (mirrored) flipWinding(geometry);
    if (look.flat) geometry = faceted(geometry);
    paint(geometry, look);
    parts.push(geometry);
    if (look.doubleSided) parts.push(backFaces(geometry));
  }
  return parts;
}

/**
 * A baked geometry as a building going up is drawn, with both its sides. It
 * leaves out the dark rooms, whose black insides the cut would show, and the
 * copies `bakeMesh` makes for the backs of two-sided parts: with both sides
 * drawn a copy lies in the very place of its face, and where it wins, it is
 * lit and shadowed as the back. It shares the vertices and has an index of its
 * own. Of two triangles on the same three points, the first is kept, which is
 * the face.
 */
export function opened(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const index = geometry.index!;
  const end = index.count - ((geometry.userData[DARK_ROOM] as number) ?? 0);
  const at = (v: number): string =>
    `${position.getX(v)},${position.getY(v)},${position.getZ(v)}`;
  const seen = new Set<string>();
  const kept: number[] = [];
  for (let i = 0; i + 2 < end; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const key = corners.map(at).sort().join(';');
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(...corners);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    out.setAttribute(name, attribute);
  }
  out.setIndex(kept);
  out.boundingBox = geometry.boundingBox;
  out.boundingSphere = geometry.boundingSphere;
  return out;
}

export function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts);
  if (!geometry) throw new Error('art parts that cannot be merged');
  for (const part of parts) part.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Everything visible in a group, as one geometry in the group's space. */
export function bakeGroup(
  root: THREE.Object3D,
  atlas: ArtAtlas,
): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const parts: THREE.BufferGeometry[] = [];
  // Dark rooms go last, so that `opened` can leave them off.
  const rooms: THREE.BufferGeometry[] = [];
  root.traverseVisible(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const matrix = toRoot.clone().multiply(object.matrixWorld);
    const into = object.userData[DARK_ROOM] === true ? rooms : parts;
    into.push(...bakeMesh(object, matrix, atlas));
  });
  const inRooms = rooms.reduce((n, room) => n + room.index!.count, 0);
  const geometry = merged([...parts, ...rooms]);
  geometry.userData[DARK_ROOM] = inRooms;
  return geometry;
}
