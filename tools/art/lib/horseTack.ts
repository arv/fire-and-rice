/**
 * The cloth and cord a horse wears: thick woven saddle cloths in its owner's
 * colour with a pale hem and fringe, girths, the straps round breast and
 * quarters hung with tassels, the bridle, and the samurai's lacquered saddle.
 *
 * What lies on the body is skinned with it, so that it stays on it as it
 * moves; the saddle's wood goes with the bone of the back.
 */
import * as THREE from 'three';
import type {Horse} from './horse.ts';
import {BIT, BONE_NAMES, onFace, type Vec} from './horseRig.ts';
import {horseField, onSkin, skinNormal, weightsAt} from './horseShape.ts';

type Skin = readonly (readonly [string, number])[];

interface Vertex {
  at: THREE.Vector3;
  colour: THREE.Color;
  skin: Skin;
}

/** The bones a cloth or strap on the body may go with: not the legs, which
 * would pull it about. */
const BARREL = new Set(['Body', 'Chest', 'Hips', 'Neck1']);

export function onBody(at: THREE.Vector3): Skin {
  const [bones, weights] = weightsAt(at.x, at.y, at.z);
  const found: [string, number][] = [];
  for (const [i, bone] of bones.entries()) {
    const name = BONE_NAMES[bone]!;
    if (BARREL.has(name) && weights[i]! > 0) found.push([name, weights[i]!]);
  }
  return found.length > 0 ? found : [['Body', 1]];
}

const ON_HEAD: Skin = [['Head', 1]];

const hex = (value: number): THREE.Color => new THREE.Color(value);

/** Grey for what takes the owner's colour: it shades the colour. */
const shade = (value: number): THREE.Color =>
  new THREE.Color().setRGB(value, value, value, THREE.SRGBColorSpace);

const STRAW = hex(0xb79a62);
const CREAM = hex(0xd9cca6);
const RED = hex(0xa32a1c);
const DARK_RED = hex(0x5e1a12);
const LEATHER = hex(0x2e1a10);
const LACQUER_BROWN = hex(0x1d100c);
const LACQUER = hex(0x17100e);
const GILT = hex(0xc39a46);
const ROPE = hex(0x8a6c40);
const IRON = hex(0x55504a);
const BRASS = hex(0xc9a24e);

/** Gathers triangles into one skinned mesh. */
export class Cloth {
  #vertices: Vertex[] = [];
  #indices: number[] = [];

  add(vertex: Vertex): number {
    return this.#vertices.push(vertex) - 1;
  }

  /** A triangle seen from the side `out` points to. */
  tri(a: number, b: number, c: number, out: THREE.Vector3): void {
    const p = this.#vertices[a]!.at;
    const normal = this.#vertices
      [b]!.at.clone()
      .sub(p)
      .cross(this.#vertices[c]!.at.clone().sub(p));
    if (normal.dot(out) >= 0) this.#indices.push(a, b, c);
    else this.#indices.push(a, c, b);
  }

  /** Rows of vertices joined into a surface seen from where `out` says. */
  grid(rows: readonly Vertex[][], out: (at: THREE.Vector3) => THREE.Vector3) {
    const ids = rows.map(row => row.map(v => this.add(v)));
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j + 1 < rows[i]!.length; j++) {
        const way = out(rows[i]![j]!.at);
        this.tri(ids[i]![j]!, ids[i]![j + 1]!, ids[i + 1]![j]!, way);
        this.tri(ids[i]![j + 1]!, ids[i + 1]![j + 1]!, ids[i + 1]![j]!, way);
      }
    }
  }

  /** A strap along points lying on the horse. */
  ribbon(
    points: readonly THREE.Vector3[],
    wide: number,
    colour: THREE.Color,
    skin: (at: THREE.Vector3) => Skin,
    lift = 0.012,
  ): void {
    const rows = points.map((p, i) => {
      const next = points[Math.min(points.length - 1, i + 1)]!;
      const last = points[Math.max(0, i - 1)]!;
      const out = skinNormal(p);
      const across = next.clone().sub(last).normalize().cross(out).normalize();
      const middle = p.clone().addScaledVector(out, lift);
      return [-0.5, 0.5].map(side => ({
        at: middle.clone().addScaledVector(across, side * wide),
        colour,
        skin: skin(p),
      }));
    });
    this.grid(rows, skinNormal);
  }

  /** A round cord from point to point, seen from all round. */
  cord(
    points: readonly THREE.Vector3[],
    thick: number,
    colour: THREE.Color,
    skins: readonly Skin[],
    sides = 4,
  ): void {
    const centres: THREE.Vector3[] = [];
    const rows = points.map((p, i) => {
      const along = points[Math.min(points.length - 1, i + 1)]!.clone()
        .sub(points[Math.max(0, i - 1)]!)
        .normalize();
      const u = new THREE.Vector3(1, 0.1, 0.1).cross(along).normalize();
      const v = along.clone().cross(u);
      centres.push(p);
      return Array.from({length: sides + 1}, (_, k) => {
        const a = (k / sides) * Math.PI * 2;
        return {
          at: p
            .clone()
            .addScaledVector(u, (Math.cos(a) * thick) / 2)
            .addScaledVector(v, (Math.sin(a) * thick) / 2),
          colour,
          skin: skins[i]!,
        };
      });
    });
    const ids = rows.map(row => row.map(v => this.add(v)));
    for (let i = 0; i + 1 < rows.length; i++) {
      const middle = centres[i]!.clone().lerp(centres[i + 1]!, 0.5);
      for (let k = 0; k < sides; k++) {
        const out = rows[i]![k]!.at.clone()
          .add(rows[i]![k + 1]!.at)
          .multiplyScalar(0.5)
          .sub(middle);
        this.tri(ids[i]![k]!, ids[i]![k + 1]!, ids[i + 1]![k]!, out);
        this.tri(ids[i]![k + 1]!, ids[i + 1]![k + 1]!, ids[i + 1]![k]!, out);
      }
    }
  }

  /** A knot with a full skirt of threads under it. */
  tassel(
    top: THREE.Vector3,
    long: number,
    colour: THREE.Color,
    skin: Skin,
  ): void {
    const sides = 6;
    const dark = colour.clone().multiplyScalar(0.6);
    const ring = (
      drop: number,
      r: number,
      c: THREE.Color,
      ragged = 0,
    ): Vertex[] =>
      Array.from({length: sides + 1}, (_, k) => {
        const a = (k / sides) * Math.PI * 2;
        return {
          at: new THREE.Vector3(
            top.x + Math.cos(a) * r,
            top.y - drop - (k % 2) * ragged,
            top.z + Math.sin(a) * r,
          ),
          colour: c,
          skin,
        };
      });
    const r = long * 0.2;
    this.grid(
      [
        ring(-0.006, 0.003, dark),
        ring(long * 0.14, r * 0.95, colour),
        ring(long * 0.28, r * 0.45, dark),
        ring(long, r * 1.55, colour, long * 0.22),
      ],
      at => new THREE.Vector3(at.x - top.x, 0.01, at.z - top.z),
    );
  }

  /** A small eight-faced bead: a bell, a stud, a knot. */
  bead(at: THREE.Vector3, r: number, colour: THREE.Color, skin: Skin): void {
    const v = (x: number, y: number, z: number): number =>
      this.add({
        at: new THREE.Vector3(at.x + x * r, at.y + y * r, at.z + z * r),
        colour,
        skin,
      });
    for (const x of [1, -1]) {
      for (const y of [1, -1]) {
        for (const z of [1, -1]) {
          this.tri(
            v(x, 0, 0),
            v(0, y, 0),
            v(0, 0, z),
            new THREE.Vector3(x, y, z),
          );
        }
      }
    }
  }

  mesh(horse: Horse, team = false): THREE.SkinnedMesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        this.#vertices.flatMap(v => v.at.toArray()),
        3,
      ),
    );
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(
        this.#vertices.flatMap(v => [v.colour.r, v.colour.g, v.colour.b]),
        3,
      ),
    );
    const index: number[] = [];
    const weight: number[] = [];
    for (const {skin} of this.#vertices) {
      const sum = skin.reduce((s, [, w]) => s + w, 0);
      for (let k = 0; k < 4; k++) {
        const entry = skin[k];
        index.push(entry ? BONE_NAMES.indexOf(entry[0]) : 0);
        weight.push(entry ? entry[1] / sum : 0);
      }
    }
    geometry.setAttribute(
      'skinIndex',
      new THREE.Uint16BufferAttribute(index, 4),
    );
    geometry.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute(weight, 4),
    );
    geometry.setIndex(this.#indices);
    geometry.computeVertexNormals();
    // The game colours the owner's by its instance; the preview shows blue.
    const mesh = new THREE.SkinnedMesh(
      geometry,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        color: team ? 0x35508a : 0xffffff,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    if (team) mesh.userData['team'] = true;
    horse.model.add(mesh);
    mesh.bind(horse.skeleton, new THREE.Matrix4());
    return mesh;
  }
}

/** Rigid things that go with the back. */
export function onBack(horse: Horse, thing: THREE.Object3D): void {
  horse.model.add(thing);
  horse.model.updateWorldMatrix(true, true);
  horse.skeleton.bones[BONE_NAMES.indexOf('Body')]!.attach(thing);
}

/** The first of the skin met going in toward `middle` along `way`. */
function meet(
  middle: THREE.Vector3,
  way: THREE.Vector3,
  reach = 0.6,
): THREE.Vector3 {
  const p = new THREE.Vector3();
  for (let far = reach; far > 0; far -= 0.003) {
    p.copy(middle).addScaledVector(way, far);
    if (horseField(p.x, p.y, p.z) <= 0) return p;
  }
  return p;
}

interface Pad {
  front: number;
  back: number;
  /** How far down each flank, in turns below the horse's side. */
  drop: number;
  lift: number;
  colour: (along: number, round: number) => THREE.Color;
}

/** A cloth thrown over the back, with a thickness to its edges. */
function pad(into: Cloth, spec: Pad): void {
  const {front, back, drop, lift} = spec;
  const stations = 8;
  const steps = 16;
  const at = (i: number, j: number, rise = lift): THREE.Vector3 =>
    onSkin(
      back + ((front - back) * i) / stations,
      -drop + ((0.5 + 2 * drop) * j) / steps,
      rise,
    );
  const vertex = (i: number, j: number, rise: number): Vertex => {
    const p = at(i, j, rise);
    return {
      at: p,
      colour: spec.colour(i / stations, j / steps),
      skin: onBody(p),
    };
  };
  into.grid(
    Array.from({length: stations + 1}, (_, i) =>
      Array.from({length: steps + 1}, (_, j) => vertex(i, j, lift)),
    ),
    skinNormal,
  );
  // The edges, turned down to the hair.
  for (const [i, way] of [
    [0, -1],
    [stations, 1],
  ] as const) {
    into.grid(
      Array.from({length: steps + 1}, (_, j) => [
        vertex(i, j, lift),
        vertex(i, j, 0.002),
      ]),
      () => new THREE.Vector3(0, 0, way),
    );
  }
  for (const j of [0, steps]) {
    into.grid(
      Array.from({length: stations + 1}, (_, i) => [
        vertex(i, j, lift),
        vertex(i, j, 0.002),
      ]),
      () => new THREE.Vector3(0, -1, 0),
    );
  }
}

/** A pale hem along both lower edges, fringed. */
function hem(
  into: Cloth,
  front: number,
  back: number,
  drop: number,
  lift: number,
  colour: THREE.Color,
): void {
  for (const side of [0, 1]) {
    const turn = (t: number): number => (side === 0 ? -t : 0.5 + t);
    const z = (i: number): number => back + ((front - back) * i) / 8;
    into.grid(
      Array.from({length: 9}, (_, i) =>
        [drop - 0.028, drop + 0.003].map(t => {
          const p = onSkin(z(i), turn(t), lift + 0.006);
          return {at: p, colour, skin: onBody(p)};
        }),
      ),
      skinNormal,
    );
    for (let i = 0; i < 20; i++) {
      const root = (k: number): THREE.Vector3 =>
        onSkin(
          back + ((front - back) * (i + k)) / 20,
          turn(drop),
          lift + 0.006,
        );
      const tip = root(0.4);
      tip.y -= 0.035 + (i % 3) * 0.009;
      tip.x += side === 0 ? 0.006 : -0.006;
      const dim = colour.clone().multiplyScalar(i % 2 ? 0.6 : 0.85);
      const ids = [root(0), root(0.62), tip].map(p =>
        into.add({at: p, colour: dim, skin: onBody(p)}),
      );
      into.tri(
        ids[0]!,
        ids[1]!,
        ids[2]!,
        new THREE.Vector3(side === 0 ? 1 : -1, 0, 0),
      );
    }
  }
}

/** The weave of the owner's cloth: bands near its edges and a fine grain. */
function weave(along: number, round: number): THREE.Color {
  const edge = Math.min(round, 1 - round);
  const end = Math.min(along, 1 - along);
  let v = 0.93 + (Math.round(along * 8) % 2 ? 0.07 : -0.05);
  if (edge > 0.09 && edge < 0.17) v = 0.55;
  if (end < 0.01) v = 0.6;
  if (edge < 0.07) v = 0.78;
  return shade(v);
}

/** Points round the front (`from` the +x side to the other) or the rear of
 * the horse, dipping to `low` in the middle. */
function sling(
  z: number,
  high: number,
  low: number,
  rear: boolean,
): THREE.Vector3[] {
  return Array.from({length: 15}, (_, i) => {
    const a = ((i / 14) * 2 - 1) * Math.PI * 0.56;
    const way = new THREE.Vector3(
      -Math.sin(a),
      0,
      Math.cos(a) * (rear ? -1 : 1),
    );
    const y = low + (high - low) * Math.abs(a / (Math.PI * 0.56)) ** 1.5;
    return meet(new THREE.Vector3(0, y, z), way, 0.75);
  });
}

function girth(into: Cloth, z: number, wide: number, colour: THREE.Color) {
  into.ribbon(
    Array.from({length: 25}, (_, i) => onSkin(z, -0.25 + i / 24)),
    wide,
    colour,
    onBody,
    0.012,
  );
}

/** The straps round breast and quarters, hung with tassels. */
function slings(
  into: Cloth,
  tassels: Cloth,
  strap: THREE.Color,
  tassel: THREE.Color,
  long: number,
): void {
  const breast = sling(0.34, 1.3, 1.08, false);
  const breech = sling(-0.46, 1.4, 1.17, true);
  into.ribbon(breast, 0.04, strap, onBody, 0.014);
  into.ribbon(breech, 0.04, strap, onBody, 0.014);
  into.ribbon(
    Array.from({length: 8}, (_, i) => onSkin(-0.3 - i * 0.07, 0.25)),
    0.035,
    strap,
    onBody,
    0.018,
  );
  for (const [line, places] of [
    [breast, [3, 5, 7, 9, 11]],
    [breech, [2, 4, 6, 8, 10, 12]],
  ] as const) {
    for (const i of places) {
      const p = line[i]!;
      const top = p.clone().addScaledVector(skinNormal(p), 0.035);
      tassels.tassel(top, long * (i === 7 ? 1.4 : 1), tassel, onBody(p));
    }
  }
}

/** The straps of the head, the bit's rings and a tassel under the jaw. */
function bridle(
  into: Cloth,
  strap: THREE.Color,
  tassel: THREE.Color,
  cord: boolean,
): void {
  const from = new THREE.Vector3(...onFace(0, 0.1, -0.04));
  const to = new THREE.Vector3(...onFace(0, 0.55, -0.04));
  const face = to.clone().sub(from).normalize();
  const u = new THREE.Vector3(1, 0, 0);
  const v = face.clone().cross(u);
  const round = (share: number): THREE.Vector3[] => {
    const middle = from.clone().lerp(to, share);
    return Array.from({length: 15}, (_, i) => {
      const a = (i / 14) * Math.PI * 2;
      const way = u
        .clone()
        .multiplyScalar(Math.cos(a))
        .addScaledVector(v, Math.sin(a));
      return meet(middle, way, 0.22);
    });
  };
  const wide = cord ? 0.024 : 0.03;
  const head = (): Skin => ON_HEAD;
  into.ribbon(round(0.68), wide, strap, head, 0.008);
  for (const side of [1, -1]) {
    const cheek = Array.from({length: 7}, (_, i) => {
      const t = i / 6;
      return meet(
        new THREE.Vector3(...onFace(0, 0.45 - t * 0.43, -0.05 + t * 0.02)),
        new THREE.Vector3(side, 0, 0),
        0.28,
      );
    });
    into.ribbon(cheek, wide, strap, head, 0.01);
    const brow = Array.from({length: 5}, (_, i) => {
      const t = i / 4;
      return meet(
        new THREE.Vector3(...onFace(0, 0.08, -0.02)),
        new THREE.Vector3(
          side * Math.cos(t * 1.45),
          Math.sin(t * 1.45) * 0.62,
          Math.sin(t * 1.45) * 0.78,
        ),
        0.3,
      );
    });
    into.ribbon(brow, wide, strap, head, 0.01);
    const bit = new THREE.Vector3(BIT[0] * side, BIT[1], BIT[2]);
    into.cord(
      Array.from({length: 7}, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return bit
          .clone()
          .add(new THREE.Vector3(0, Math.sin(a) * 0.028, Math.cos(a) * 0.028));
      }),
      0.012,
      IRON,
      Array.from({length: 7}, () => ON_HEAD),
      3,
    );
  }
  // Under the jaw, where it hangs free of the face.
  const jaw = meet(
    new THREE.Vector3(...onFace(0, 0.24, -0.06)),
    new THREE.Vector3(0, -1, 0),
    0.3,
  );
  into.bead(jaw, 0.024, BRASS, ON_HEAD);
  into.tassel(
    jaw.clone().add(new THREE.Vector3(0, -0.015, 0)),
    0.12,
    tassel,
    ON_HEAD,
  );
}

/** The high bow or cantle of the saddle, lacquered and edged in gilt. */
function bow(z: number, wide: number, tall: number): THREE.Group {
  const group = new THREE.Group();
  const top = onSkin(z, 0.25, 0.04).y;
  const lambert = (color: THREE.Color): THREE.Material =>
    new THREE.MeshLambertMaterial({color, flatShading: true});
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(wide, 0.032, 4, 9, Math.PI),
    lambert(LACQUER),
  );
  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(wide + 0.03, 0.01, 3, 9, Math.PI),
    lambert(GILT),
  );
  group.add(arch, trim);
  group.position.set(0, top - wide * 0.55, z);
  group.scale.y = tall;
  return group;
}

/** The samurai's: a red-tasselled harness and a lacquered saddle on a cloth
 * of the owner's colour. */
export function ridingTack(horse: Horse): void {
  const team = new Cloth();
  const rest = new Cloth();
  pad(team, {front: 0.26, back: -0.4, drop: 0.075, lift: 0.032, colour: weave});
  hem(rest, 0.26, -0.4, 0.075, 0.032, CREAM);
  girth(rest, 0.1, 0.085, CREAM);
  girth(rest, 0.1, 0.03, DARK_RED);
  slings(rest, rest, DARK_RED, RED, 0.12);
  bridle(rest, DARK_RED, RED, false);
  // The seat, and the stiff leather flaps down each side.
  pad(rest, {
    front: 0.15,
    back: -0.22,
    drop: -0.14,
    lift: 0.055,
    colour: () => LACQUER,
  });
  for (const side of [0, 1]) {
    const turn = (t: number): number => (side === 0 ? t : 0.5 - t);
    rest.ribbon(
      Array.from({length: 5}, (_, i) =>
        onSkin(-0.17 + i * 0.07, turn(-0.025), 0.056),
      ),
      0.018,
      GILT,
      onBody,
      0.004,
    );
    rest.grid(
      Array.from({length: 5}, (_, i) =>
        Array.from({length: 4}, (_, j) => {
          const z = -0.17 + i * 0.07;
          const p = onSkin(z, turn(-0.02 + j * 0.05), 0.052);
          return {
            at: p,
            colour: j === 0 ? LEATHER : LACQUER_BROWN,
            skin: onBody(p),
          };
        }),
      ),
      skinNormal,
    );
  }
  team.mesh(horse, true);
  rest.mesh(horse);
  onBack(horse, bow(0.17, 0.12, 1.15));
  onBack(horse, bow(-0.24, 0.13, 0.95));
}

/** A pack horse's: thick straw matting under a cloth of the owner's colour,
 * and everything tied with rope. */
export function packTack(horse: Horse): void {
  const team = new Cloth();
  const rest = new Cloth();
  pad(rest, {
    front: 0.33,
    back: -0.53,
    drop: 0.045,
    lift: 0.022,
    colour: (a, r) =>
      STRAW.clone().multiplyScalar(
        (Math.round(a * 8) + Math.round(r * 16)) % 2 ? 1.08 : 0.82,
      ),
  });
  pad(team, {front: 0.27, back: -0.47, drop: 0.085, lift: 0.04, colour: weave});
  hem(rest, 0.27, -0.47, 0.085, 0.04, CREAM);
  girth(rest, 0.13, 0.06, ROPE);
  girth(rest, -0.3, 0.045, ROPE);
  slings(rest, team, ROPE, shade(0.85), 0.1);
  bridle(rest, ROPE, RED, true);
  team.mesh(horse, true);
  rest.mesh(horse);
}

/** Where along a rope from the bit each bone moves it by itself; between
 * two, it goes partly with each, so that it never kinks. */
const ROPE_BONES = [
  [0.05, 'Head'],
  [0.34, 'Neck2'],
  [0.62, 'Neck1'],
  [0.95, 'Body'],
] as const;

function alongNeck(t: number): Skin {
  const next = ROPE_BONES.findIndex(([at]) => at > t);
  if (next <= 0) return [[next < 0 ? 'Body' : 'Head', 1]];
  const [a, from] = ROPE_BONES[next - 1]!;
  const [b, to] = ROPE_BONES[next]!;
  const f = (t - a) / (b - a);
  return [
    [from, 1 - f],
    [to, f],
  ];
}

/** A rope from the bit back along each side of the neck to `tie`, which goes
 * with the back. */
export function leadRope(into: Cloth, tie: Vec): void {
  for (const side of [1, -1]) {
    const end = new THREE.Vector3(tie[0] * side, tie[1], tie[2]);
    const start = new THREE.Vector3(BIT[0] * side, BIT[1], BIT[2]);
    const points: THREE.Vector3[] = [];
    const skins: Skin[] = [];
    for (let i = 0; i <= 9; i++) {
      const t = i / 9;
      const p = start.clone().lerp(end, t);
      // A slack that sags, held off the neck.
      p.y -= Math.sin(Math.PI * t) * 0.07;
      while (i > 0 && i < 9 && horseField(p.x, p.y, p.z) < 0.025) {
        p.x += 0.004 * side;
      }
      points.push(p);
      skins.push(alongNeck(t));
    }
    into.cord(points, 0.022, ROPE, skins);
  }
}
