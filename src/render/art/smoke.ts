/**
 * Smoke as particles: soft puffs that leave a flue dense and dark, warmed
 * underneath by the fire, rise, slow, spread and drift on the wind, curl and
 * thin into the air. Each kind of fire has its own look (`LOOKS`): the
 * smelter's haze rising off the furnace under its open tower, with the odd
 * spark, and going on up out of the cap on its ridge, the forges' lighter
 * plumes that puff with the bellows, the charcoal kiln's pale lazy smoke and
 * the sulfur vents' yellow fumes.
 *
 * It is all on the graphics chip, with no work a puff on the processor, as
 * the rain's is (rainFall.ts). The processor keeps a few numbers a fire (when
 * it lit, when it banked, how many puffs it has made) and hands them over as
 * uniforms; one instanced quad a puff, facing the camera, is placed by the
 * vertex shader from its number, a hash of its birth, and the game's clock.
 * Puffs are made one after another, each its own seed for life, so a column
 * never repeats; the newest is drawn first and the oldest, nearest a camera
 * that looks down, last. A puff is born as thick as the fire was then: a fire
 * that lights climbs out puff by puff, and one that banks thins out at the
 * flue while what it made rises on and away.
 *
 * The wind is one for the whole village, from the west as the snow's, and
 * gusts; a puff has been carried as far as the wind has blown since it was
 * born. Everything runs on the game's clock, so it stands still while the
 * game is paused.
 *
 * A puff is a painted soft blob from a small picture made here (`puffAtlas`),
 * lit by the scene's own sun and sky from the side the sun is on, so that it
 * follows the season's and the weather's light. It is drawn a little toward
 * the camera so that it does not cut hard into the roof it leaves, and fades
 * out below the flue rather than meeting the roof at all.
 *
 * Two draw calls for all the smoke in view: the puffs, and the sparks over
 * the smelters, added light.
 */
import * as THREE from 'three';
import {hash2} from '../../shared/math.ts';
import {fogged, type Fog} from '../fog.ts';

export type SmokeKind =
  | 'smelter'
  | 'haze'
  | 'forge'
  | 'blade'
  | 'kiln'
  | 'fumes';

interface SmokeLook {
  /** Puffs in the air at once, and each one's life, seconds. */
  puffs: number;
  life: number;
  /** How high a puff rises in its life, tiles (four metres), and how soon:
   * the higher, the more of the rise is near the flue. */
  rise: number;
  rush: number;
  /** A puff's radius at birth and what it gains, tiles. */
  born: number;
  grows: number;
  /** How thick it is at its thickest, 0..1. */
  thick: number;
  /** How much of the wind carries it. */
  lean: number;
  /** How far puffs part from the column's middle, and how far each wanders
   * on its own, tiles, by the end of its life. */
  spread: number;
  curl: number;
  /** The bellows: how much a puff swells, 0..1, and the beat, seconds. */
  pulse: number;
  beat: number;
  /** Its colour at the flue and in the air, linear, and how much the fire
   * warms it underneath at birth. */
  young: readonly [number, number, number];
  old: readonly [number, number, number];
  glow: number;
  /** How far under the flue a puff may show, tiles: where it fades out. */
  drop: number;
  /** Sparks: how many slots a fire has, and the share of them alight. */
  sparks: number;
  /** How far over the fire a puff may show, tiles, under a roof: where it
   * fades out. None in the open. */
  ceiling?: number;
  /** How far out to either side of its flue a puff is carried, tiles,
   * across the building: out of a ridge vent's two sides. None from a round
   * flue. */
  side?: number;
  /** Whether the vent's ridge runs front to back, so that `side` carries the
   * puffs out of its open ends there rather than across the building. */
  lengthwise?: boolean;
}

/** The looks, by kind. A tile is four metres: a person is under half a tile
 * tall, the smelter's gable about a tile and a half. */
export const LOOKS: Readonly<Record<SmokeKind, SmokeLook>> = {
  // The smelter's smoke out of the smoke cap on its hood's ridge: the haze
  // under the hood (below) going on up, as pale and as thin, let out of the
  // cap's two open gable ends, front and back, and only then rising and
  // leaning off on the wind.
  smelter: {
    puffs: 34,
    life: 7,
    rise: 2.2,
    rush: 0.85,
    born: 0.12,
    grows: 0.6,
    thick: 0.55,
    lean: 1,
    spread: 0.22,
    curl: 0.14,
    pulse: 0,
    beat: 1,
    young: [0.22, 0.21, 0.2],
    old: [0.36, 0.36, 0.38],
    glow: 0,
    drop: 0.06,
    sparks: 0,
    side: 0.8,
    lengthwise: true,
  },
  // Under the smelter's open tower: a haze off the whole top of the
  // furnace, warm from the fire underneath, with the odd spark, that rises
  // slowly and straight up, sheltered from the wind, and gathers up under
  // the hood. Its ceiling is just under the hood's eave, so that no puff
  // shows through the tiles; the cap's smoke (above) takes it on.
  haze: {
    puffs: 30,
    life: 7,
    rise: 1.4,
    rush: 1.0,
    born: 0.16,
    grows: 0.45,
    thick: 0.9,
    lean: 0.1,
    spread: 0.18,
    curl: 0.07,
    pulse: 0,
    beat: 1,
    young: [0.2, 0.19, 0.18],
    old: [0.34, 0.34, 0.36],
    glow: 0.9,
    drop: 0.04,
    sparks: 18,
    ceiling: 1.25,
  },
  // A smith's forge: a lighter plume, swelling with each pull of the
  // bellows, let out at the two open ends of the smithy's raised ridge.
  forge: {
    puffs: 36,
    life: 5.5,
    rise: 1.8,
    rush: 1.0,
    born: 0.11,
    grows: 0.6,
    thick: 0.55,
    lean: 1.1,
    spread: 0.16,
    curl: 0.12,
    pulse: 0.75,
    beat: 1.7,
    young: [0.09, 0.085, 0.08],
    old: [0.45, 0.45, 0.47],
    glow: 0.3,
    drop: 0.05,
    sparks: 0,
    side: 0.5,
  },
  // The swordsmith's forge: the same, worked a little slower, let out at the
  // two ends of its ridge, front and back, under the ridge's ends.
  blade: {
    puffs: 32,
    life: 5.5,
    rise: 1.7,
    rush: 1.0,
    born: 0.08,
    grows: 0.45,
    thick: 0.46,
    lean: 1.1,
    spread: 0.15,
    curl: 0.12,
    pulse: 0.7,
    beat: 2.3,
    young: [0.1, 0.095, 0.09],
    old: [0.47, 0.47, 0.49],
    glow: 0.25,
    drop: 0.05,
    sparks: 0,
    side: 1.4,
    lengthwise: true,
  },
  // A charcoal kiln smoulders: pale, damp-looking smoke that creeps out
  // slowly, spreads wide and lies low on the wind.
  kiln: {
    puffs: 40,
    life: 8,
    rise: 1.5,
    rush: 1.4,
    born: 0.1,
    grows: 0.65,
    thick: 0.5,
    lean: 1.35,
    spread: 0.22,
    curl: 0.16,
    pulse: 0,
    beat: 1,
    young: [0.3, 0.29, 0.27],
    old: [0.55, 0.56, 0.6],
    glow: 0,
    drop: 0.08,
    sparks: 0,
  },
  // A sulfur vent's fumes: thin yellow wisps close to the ground.
  fumes: {
    puffs: 22,
    life: 4.5,
    rise: 0.7,
    rush: 1.3,
    born: 0.07,
    grows: 0.32,
    thick: 0.6,
    lean: 0.7,
    spread: 0.08,
    curl: 0.1,
    pulse: 0,
    beat: 1,
    young: [0.85, 0.8, 0.32],
    old: [0.88, 0.88, 0.72],
    glow: 0,
    drop: 0.02,
    sparks: 0,
  },
};

const KINDS: readonly SmokeKind[] = [
  'smelter',
  'haze',
  'forge',
  'blade',
  'kiln',
  'fumes',
];

/** The kind of smoke a building's fire makes, by its key. */
export function smokeKindOf(key: string): SmokeKind {
  switch (key) {
    case 'tatara':
      return 'smelter';
    case 'swordsmith':
      return 'blade';
    case 'charcoalKiln':
      return 'kiln';
    default:
      return 'forge';
  }
}

/** The smoke inside a building over its hearth, if its fire makes any
 * there: the smelter's tower is open, so its furnace is seen to smoke. */
export function insideKindOf(kind: SmokeKind): SmokeKind | null {
  return kind === 'smelter' ? 'haze' : null;
}

/** The share of its life after which a puff is not drawn, and how thick
 * it would have been then, which its thickness is lowered by so as to fade
 * to nothing there. */
const END = 0.8;
const GONE_VALUE = (1 - END) ** 1.8;
const GONE = GONE_VALUE.toFixed(4);
/** The most fires drawn at once, and the most puffs a fire has. */
const MOST = 48;
const MOST_PUFFS = Math.max(...KINDS.map(k => LOOKS[k].puffs));
const MOST_SPARKS = Math.max(...KINDS.map(k => LOOKS[k].sparks));
/** Uniform vectors a fire takes, and a look. */
const FIRE_VECS = 3;
const LOOK_VECS = 6;
/** A ceiling over any fire in the open, tiles. */
const OPEN_SKY = 1000;
/** The share of a fire's kind's uniform that carries its building's turn:
 * under one, so that the kind is still its whole part. */
const TURN_SHARE = 0.9;
/** Seconds over which a fire that lights reaches its full smoke, and one
 * that banks stops making any. */
const LIGHTS = 1.2;
const BANKS = 3;
/** The longest step the clock takes: a hidden page does not jump. */
const LONGEST_STEP = 0.1;
/** The village's wind: its way (from the west, as the snow's), its speed in
 * tiles a second, and two slow gusts, as shares of it and their pace. */
const WIND_WAY = new THREE.Vector2(0.45, 0.16).normalize();
const WIND = 0.2;
const GUSTS = [
  {share: 0.3, pace: 0.17, from: 0},
  {share: 0.12, pace: 0.45, from: 1.3},
] as const;
/** A cell of the puff picture, texels a side; the picture is 2×2 cells. */
const CELL = 128;

interface Fire {
  x: number;
  y: number;
  z: number;
  kind: SmokeKind;
  /** How its building is turned, radians: which way its flue's sides face. */
  turn: number;
  seed: number;
  /** Seconds it has been asked after, on the game's clock. */
  age: number;
  /** When, by its age, it last lit and banked (null while lit), and the
   * time before that, whose smoke may still be in the air. */
  lit: number;
  out: number | null;
  wasLit: number;
  wasOut: number;
  /** The last frame that asked after it, and the last that had no room
   * to draw it. */
  frame: number;
  crowded: number;
}

export class Smoke {
  readonly group = new THREE.Group();
  #puffs: THREE.Mesh;
  #sparks: THREE.Mesh;
  #u: {
    uFires: {value: Float32Array};
    uLooks: {value: Float32Array};
    uWindWay: {value: THREE.Vector2};
    uGust: {value: THREE.Vector4};
    uTime: {value: number};
    uPuff: {value: THREE.DataTexture};
    uPixels: {value: number};
  };
  /** The fires that are not cold, by building; vents by their own key. */
  #fires = new Map<number, Fire>();
  /** This frame's, in drawing order. */
  #drawn: Fire[] = [];
  #live = 0;
  #frame = 0;
  #seconds = 0;
  #step = 0;
  #last: number | null = null;
  #view: THREE.Frustum | null = null;
  #sphere = new THREE.Sphere();
  #size = new THREE.Vector2();

  constructor(fog: Fog) {
    const looks = new Float32Array(KINDS.length * LOOK_VECS * 4);
    KINDS.forEach((kind, i) => {
      const l = LOOKS[kind];
      looks.set(
        [
          l.puffs,
          l.life,
          l.rise,
          l.rush,
          l.born,
          l.grows,
          l.thick,
          l.lean,
          l.spread,
          l.curl,
          l.pulse,
          l.beat,
          ...l.young,
          l.glow,
          ...l.old,
          l.drop,
          l.ceiling ?? OPEN_SKY,
          l.side ?? 0,
          l.lengthwise ? Math.PI / 2 : 0,
          0,
        ],
        i * LOOK_VECS * 4,
      );
    });
    this.#u = {
      uFires: {value: new Float32Array(MOST * FIRE_VECS * 4)},
      uLooks: {value: looks},
      uWindWay: {value: WIND_WAY.clone()},
      uGust: {value: new THREE.Vector4(1, 0, 1, 0)},
      uTime: {value: 0},
      uPuff: {value: puffAtlas()},
      uPixels: {value: 1},
    };
    this.#puffs = new THREE.Mesh(
      octagon(),
      fogged(
        new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([
            THREE.UniformsLib.lights,
            THREE.UniformsLib.fog,
          ]),
          vertexShader: PUFF_VERTEX,
          fragmentShader: PUFF_FRAGMENT,
          transparent: true,
          depthWrite: false,
          lights: true,
          fog: true,
        }),
        fog,
      ),
    );
    this.#sparks = new THREE.Mesh(
      quad(),
      fogged(
        new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
          vertexShader: SPARK_VERTEX,
          fragmentShader: SPARK_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: true,
        }),
        fog,
      ),
    );
    // The merged uniforms are copies: these are shared.
    for (const mesh of [this.#puffs, this.#sparks]) {
      Object.assign((mesh.material as THREE.ShaderMaterial).uniforms, this.#u);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
    }
    this.#puffs.renderOrder = 2;
    this.#sparks.renderOrder = 2;
    this.#sparks.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(this.#size);
      this.#u.uPixels.value =
        (camera.projectionMatrix.elements[5]! * this.#size.y) / 2;
    };
  }

  /** The painted puffs, for whatever else is made of them (dust.ts). Still
   * the smoke's to dispose. */
  get puff(): THREE.DataTexture {
    return this.#u.uPuff.value;
  }

  /** How many puffs are in the air, as last drawn. */
  get puffs(): number {
    return this.#live;
  }

  /** Start a frame on the game's clock; columns outside `view` are not
   * drawn. */
  begin(nowMs: number, view: THREE.Frustum | null): void {
    this.#step =
      this.#last === null
        ? 0
        : Math.max(0, Math.min(LONGEST_STEP, (nowMs - this.#last) / 1000));
    this.#last = nowMs;
    this.#seconds = nowMs / 1000;
    this.#view = view;
    this.#frame++;
    this.#drawn.length = 0;
  }

  /** A building's flue at (x, y, z), its fire lit or not: asked once a frame
   * for each one in sight, working or not, so that its smoke can trail off. */
  chimney(
    id: number,
    x: number,
    y: number,
    z: number,
    lit: boolean,
    kind: SmokeKind = 'forge',
    turn = 0,
  ): void {
    const fire = this.#tend(id, x, y, z, lit, kind);
    if (!fire) return;
    fire.turn = turn;
    this.#show(fire);
  }

  /** The smoke inside building `id` over its hearth at (x, y, z), of the
   * inside kind of its fire (`insideKindOf`): asked as `chimney` is. */
  inside(
    id: number,
    x: number,
    y: number,
    z: number,
    lit: boolean,
    kind: SmokeKind,
  ): void {
    // Its own fire, apart from the chimney's, in the same draw; left out
    // with the chimney's column when there is no room for that.
    const fire = this.#tend(~id, x, y, z, lit, kind);
    if (fire && this.#fires.get(id)?.crowded !== this.#frame) this.#show(fire);
  }

  /** Keeps a fire's numbers this frame; null once it is cold. */
  #tend(
    id: number,
    x: number,
    y: number,
    z: number,
    lit: boolean,
    kind: SmokeKind,
  ): Fire | null {
    let fire = this.#fires.get(id);
    if (!fire) {
      if (!lit) return null;
      fire = {
        x,
        y,
        z,
        kind,
        seed: Math.floor(hash2(id, 41) * 65536),
        age: 0,
        lit: 0,
        out: null,
        wasLit: 0,
        wasOut: -Infinity,
        frame: this.#frame,
        crowded: -1,
        turn: 0,
      };
      this.#fires.set(id, fire);
    } else {
      fire.age += this.#step;
    }
    fire.x = x;
    fire.y = y;
    fire.z = z;
    fire.kind = kind;
    fire.frame = this.#frame;
    if (lit && fire.out !== null) {
      // Lit again: the last time's smoke goes on rising.
      fire.wasLit = fire.lit;
      fire.wasOut = fire.out;
      fire.lit = fire.age;
      fire.out = null;
    } else if (!lit && fire.out === null) {
      fire.out = fire.age;
    }
    // Cold once the last puff it made has risen away.
    if (fire.out !== null && fire.age - fire.out > BANKS + LOOKS[kind].life) {
      this.#fires.delete(id);
      return null;
    }
    return fire;
  }

  /** How hard a fire's bellows blow now, 0..1 of its look's `pulse`: what
   * swells the puffs it makes now, so that its flames swell in step. */
  bellows(id: number): number {
    const fire = this.#fires.get(id);
    if (!fire) return 0;
    const look = LOOKS[fire.kind];
    if (look.pulse === 0) return 0;
    const rate = look.puffs / look.life;
    const births = Math.floor(fire.age * rate);
    const swing =
      0.5 + 0.5 * Math.sin((2 * Math.PI * births) / (rate * look.beat));
    return look.pulse * swing * swing;
  }

  /** A column that has always been there, as over a vent. `seed` sets it
   * apart from its neighbours. */
  fume(x: number, y: number, z: number, seed: number): void {
    const s = Math.floor(hash2(seed, 43) * 65536);
    this.#show({
      x,
      y,
      z,
      kind: 'fumes',
      seed: s,
      // Its own beat, and every puff long born.
      age: this.#seconds + (s % 977) / 7,
      lit: -Infinity,
      out: null,
      wasLit: 0,
      wasOut: -Infinity,
      frame: this.#frame,
      crowded: -1,
      turn: 0,
    });
  }

  end(): void {
    // A fire nobody asked after has gone from sight, or from the world.
    for (const [id, fire] of this.#fires) {
      if (fire.frame !== this.#frame) this.#fires.delete(id);
    }
    const drawn = this.#drawn;
    // The smelters first, whose sparks are drawn by the first fires' slots.
    drawn.sort((a, b) => LOOKS[b.kind].sparks - LOOKS[a.kind].sparks);
    const data = this.#u.uFires.value;
    let sparking = 0;
    this.#live = 0;
    for (let i = 0; i < drawn.length; i++) {
      const fire = drawn[i]!;
      const look = LOOKS[fire.kind];
      if (look.sparks > 0) sparking = i + 1;
      const rate = look.puffs / look.life;
      const made = fire.age * rate;
      const births = Math.floor(made);
      // How many puffs ago it lit and banked, and the time before.
      const ago = (at: number | null): number =>
        at === null ? -1e6 : Math.min(1e6, made - at * rate);
      data.set(
        [
          fire.x,
          fire.y,
          fire.z,
          // Its kind, and in the fraction the way its building is turned,
          // half round (its sides are a pair).
          KINDS.indexOf(fire.kind) +
            TURN_SHARE * (mod(fire.turn, Math.PI) / Math.PI),
          births % 16777216,
          made - births,
          fire.seed,
          rate,
          ago(fire.lit),
          ago(fire.out),
          ago(fire.wasLit),
          ago(fire.wasOut),
        ],
        i * FIRE_VECS * 4,
      );
      this.#live += livePuffs(
        look,
        made - births,
        ago(fire.lit),
        ago(fire.out),
        ago(fire.wasLit),
        ago(fire.wasOut),
      );
    }
    const t = this.#seconds;
    this.#u.uGust.value.set(
      Math.cos(GUSTS[0].pace * t + GUSTS[0].from),
      Math.sin(GUSTS[0].pace * t + GUSTS[0].from),
      Math.cos(GUSTS[1].pace * t + GUSTS[1].from),
      Math.sin(GUSTS[1].pace * t + GUSTS[1].from),
    );
    this.#u.uTime.value = t % 3600;
    (this.#puffs.geometry as THREE.InstancedBufferGeometry).instanceCount =
      drawn.length * MOST_PUFFS;
    (this.#sparks.geometry as THREE.InstancedBufferGeometry).instanceCount =
      sparking * MOST_SPARKS;
    this.#puffs.visible = this.#live > 0;
    this.#sparks.visible = this.#live > 0 && sparking > 0;
  }

  dispose(): void {
    for (const mesh of [this.#puffs, this.#sparks]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.#u.uPuff.value.dispose();
  }

  #show(fire: Fire): void {
    // A fire that smokes inside too keeps a slot for that, so the two are
    // drawn together or not at all, whichever is asked after first.
    const slots = insideKindOf(fire.kind) ? 2 : 1;
    if (this.#drawn.length + slots > MOST) {
      fire.crowded = this.#frame;
      return;
    }
    const look = LOOKS[fire.kind];
    if (this.#view) {
      const reach = look.rise + look.grows + (look.side ?? 0);
      this.#sphere.center.set(
        fire.x + WIND_WAY.x * WIND * look.life * look.lean * 0.5,
        fire.y + look.rise / 2,
        fire.z + WIND_WAY.y * WIND * look.life * look.lean * 0.5,
      );
      this.#sphere.radius = reach + WIND * look.life * look.lean;
      if (!this.#view.intersectsSphere(this.#sphere)) return;
    }
    this.#drawn.push(fire);
  }
}

/** How thick a puff made `j` puffs ago is, 0..1, by when its fire lit and
 * banked, in puffs ago: as the shaders reckon it. */
function bornThick(
  look: SmokeLook,
  j: number,
  lit: number,
  out: number,
  wasLit: number,
  wasOut: number,
): number {
  const rate = look.puffs / look.life;
  const time = (l: number, o: number): number =>
    Math.min(1, Math.max(0, (l - j) / (LIGHTS * rate))) *
    Math.min(1, Math.max(0, 1 - (o - j) / (BANKS * rate)));
  return Math.max(time(lit, out), time(wasLit, wasOut));
}

function livePuffs(
  look: SmokeLook,
  frac: number,
  lit: number,
  out: number,
  wasLit: number,
  wasOut: number,
): number {
  let n = 0;
  for (let k = 0; k < look.puffs; k++) {
    if (bornThick(look, k + frac, lit, out, wasLit, wasOut) > 0) n++;
  }
  return n;
}

/** Two triangles from (-1, -1) to (1, 1), for a spark; the shaders place
 * them. */
function quad(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = 0;
  return geometry;
}

/** An octagon round the unit circle, for a puff: a puff is round, and the
 * square's corners would cost a fifth more pixels for nothing. */
function octagon(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  const reach = 1 / Math.cos(Math.PI / 8);
  const corners: number[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) * Math.PI) / 4;
    corners.push(Math.cos(angle) * reach, Math.sin(angle) * reach, 0);
  }
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(corners, 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
  geometry.instanceCount = 0;
  return geometry;
}

/**
 * Four painted puffs, 2×2: each a few round lumps heaped together, a
 * cauliflower of smoke, with ragged soft edges. Red is how thick it is,
 * green and blue the way its surface faces (x and y, 0.5 flat), alpha a finer
 * grain that an old puff thins by.
 */
export function puffAtlas(): THREE.DataTexture {
  const side = CELL * 2;
  const data = new Uint8Array(side * side * 4);
  const heights = new Float32Array(CELL * CELL);
  for (let cell = 0; cell < 4; cell++) {
    const lumps = Array.from({length: 7}, (_, i) => {
      const angle = hash2(cell, i * 3) * Math.PI * 2;
      const from = i === 0 ? 0 : 0.12 + hash2(cell, i * 3 + 1) * 0.28;
      return {
        x: Math.cos(angle) * from,
        y: Math.sin(angle) * from * 0.85,
        r: i === 0 ? 0.52 : 0.26 + hash2(cell, i * 3 + 2) * 0.2,
      };
    });
    for (let v = 0; v < CELL; v++) {
      for (let u = 0; u < CELL; u++) {
        const x = ((u + 0.5) / CELL) * 2 - 1;
        const y = ((v + 0.5) / CELL) * 2 - 1;
        // Warped a little, so the lumps' edges are not round.
        const wx = x + (fbm(x * 2.5, y * 2.5, cell * 7 + 1) - 0.5) * 0.28;
        const wy = y + (fbm(x * 2.5, y * 2.5, cell * 7 + 2) - 0.5) * 0.28;
        let h = 0;
        for (const l of lumps) {
          const d = (wx - l.x) ** 2 + (wy - l.y) ** 2;
          h = Math.max(h, l.r * l.r - d > 0 ? Math.sqrt(l.r * l.r - d) : 0);
        }
        heights[v * CELL + u] = h;
      }
    }
    const cx = (cell % 2) * CELL;
    const cy = Math.floor(cell / 2) * CELL;
    for (let v = 0; v < CELL; v++) {
      for (let u = 0; u < CELL; u++) {
        const h = heights[v * CELL + u]!;
        const at = (a: number, b: number): number =>
          heights[
            Math.min(CELL - 1, Math.max(0, b)) * CELL +
              Math.min(CELL - 1, Math.max(0, a))
          ]!;
        const scale = CELL / 3;
        const nx = (at(u - 2, v) - at(u + 2, v)) * scale;
        const ny = (at(u, v - 2) - at(u, v + 2)) * scale;
        const n = Math.hypot(nx, ny, 1);
        const x = ((u + 0.5) / CELL) * 2 - 1;
        const y = ((v + 0.5) / CELL) * 2 - 1;
        const edge = 1 - smooth(0.7, 0.95, Math.hypot(x, y));
        const thick = smooth(0, 0.16, h) * edge;
        const grain = fbm(x * 5, y * 5, cell * 7 + 3);
        const i = ((cy + v) * side + cx + u) * 4;
        data[i] = Math.round(thick * 255);
        data[i + 1] = Math.round((nx / n) * 127 + 128);
        data[i + 2] = Math.round((ny / n) * 127 + 128);
        data[i + 3] = Math.round(grain * 255);
      }
    }
  }
  const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** `a` modulo `n`, never negative. */
function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function smooth(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function noise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number): number =>
    hash2(ix + a + seed * 101, iy + b + seed * 57);
  return (
    (at(0, 0) * (1 - sx) + at(1, 0) * sx) * (1 - sy) +
    (at(0, 1) * (1 - sx) + at(1, 1) * sx) * sy
  );
}

function fbm(x: number, y: number, seed: number): number {
  let sum = 0;
  let weight = 0.5;
  let f = 1;
  for (let o = 0; o < 4; o++) {
    sum += noise(x * f + 17.3, y * f + 9.1, seed + o) * weight;
    weight *= 0.5;
    f *= 2.03;
  }
  return sum / 0.9375;
}

/** A puff's own numbers, 0..1, from its birth and its fire's seed. */
export const HASH = /* glsl */ `
vec4 smokeHash( int i, int seed ) {
  uvec4 v = uvec4( uint( i ), uint( seed ), uint( i ) ^ 0x9e37u, uint( seed ) * 7u );
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return vec4( v >> 8u ) / 16777216.0;
}`;

/** What the two shaders share: the fires, the looks, the wind. */
const FIRES = /* glsl */ `
uniform vec4 uFires[ ${MOST * FIRE_VECS} ];
uniform vec4 uLooks[ ${KINDS.length * LOOK_VECS} ];
uniform vec2 uWindWay;
uniform vec4 uGust;
uniform float uTime;
${HASH}
// How thick a puff made j puffs ago was made, by when its fire lit and
// banked (in puffs ago); 'rate' is puffs a second.
float bornThick( float j, vec4 times, float rate ) {
  vec2 l = clamp( ( times.xz - j ) / ( ${LIGHTS.toFixed(2)} * rate ), 0.0, 1.0 );
  vec2 o = clamp( 1.0 - ( times.yw - j ) / ( ${BANKS.toFixed(2)} * rate ), 0.0, 1.0 );
  vec2 both = l * o;
  return max( both.x, both.y );
}
// How far the wind has carried anything in the last tau seconds, tiles.
float carried( float tau ) {
  float sum = tau;
  vec2 g0 = vec2( cos( ${GUSTS[0].pace} * tau ), sin( ${GUSTS[0].pace} * tau ) );
  vec2 g1 = vec2( cos( ${GUSTS[1].pace} * tau ), sin( ${GUSTS[1].pace} * tau ) );
  sum += ${(GUSTS[0].share / GUSTS[0].pace).toFixed(4)} * ( uGust.x * g0.x + uGust.y * g0.y - uGust.x );
  sum += ${(GUSTS[1].share / GUSTS[1].pace).toFixed(4)} * ( uGust.z * g1.x + uGust.w * g1.y - uGust.z );
  return ${WIND.toFixed(3)} * sum;
}`;

const PUFF_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${FIRES}
varying vec2 vAt;
varying vec2 vSpin;
varying vec2 vCell;
varying float vAge;
varying float vAlpha;
varying float vWarm;
varying float vBelow;
varying float vAbove;
varying vec3 vYoung;
varying vec3 vOld;
void main() {
  int fire = gl_InstanceID / ${MOST_PUFFS};
  int k = gl_InstanceID - fire * ${MOST_PUFFS};
  vec4 f0 = uFires[ fire * ${FIRE_VECS} ];
  vec4 f1 = uFires[ fire * ${FIRE_VECS} + 1 ];
  vec4 f2 = uFires[ fire * ${FIRE_VECS} + 2 ];
  int kind = int( floor( f0.w ) ) * ${LOOK_VECS};
  vec4 l0 = uLooks[ kind ];
  vec4 l1 = uLooks[ kind + 1 ];
  vec4 l2 = uLooks[ kind + 2 ];
  vec4 l3 = uLooks[ kind + 3 ];
  vec4 l4 = uLooks[ kind + 4 ];
  vec4 l5 = uLooks[ kind + 5 ];
  // Puff k is the k-th newest, made j puffs ago.
  float j = float( k ) + f1.y;
  float age = j / l0.x;
  float thick = float( k ) < l0.x ? bornThick( j, f2, f1.w ) : 0.0;
  // A puff is gone at END of its life: by then it is a faint wisp, and at
  // its widest, so the rest would cost the most pixels for the least smoke.
  if ( thick <= 0.0 || age >= ${END} ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float birth = f1.x - float( k );
  vec4 r = smokeHash( int( birth ), int( f1.z ) );
  float tau = age * l0.y;
  // The bellows: a puff made on a pull is bigger, thicker, and quicker up.
  float pull = l2.z * pow( 0.5 + 0.5 * sin( 6.2832 * birth / ( f1.w * l2.w ) ), 2.0 );
  // Up quickly from the fire, slowing as it cools.
  float up = l0.z * ( 1.0 - pow( 1.0 - age, l0.w ) ) * ( 0.85 + 0.3 * r.x ) * ( 1.0 + 0.25 * pull );
  vec2 away = uWindWay * carried( tau ) * l1.w;
  // Puffs made about the same time are carried the same way, so that the
  // column bends and meanders as one; each also strays a little on its own.
  float made = birth / f1.w + f1.z;
  vec2 sway = vec2( sin( made * 0.71 ) + 0.5 * sin( made * 1.83 + 2.0 ), cos( made * 0.53 ) + 0.5 * sin( made * 1.37 + 4.0 ) );
  vec2 part = ( sway * 0.6 + ( r.yz * 2.0 - 1.0 ) * 0.45 ) * l2.x * pow( age, 0.75 );
  float wander = l2.y * age;
  vec2 curl = vec2( sin( tau * 1.3 + r.w * 6.2832 ), cos( tau * 1.1 + r.x * 6.2832 ) ) * wander;
  // Out of a ridge vent's two sides, a puff to each in turn, carried out
  // before it rises far: across the building as it is turned, or along it
  // where the vent's ridge runs front to back (a quarter turn more).
  float across = fract( f0.w ) * ${(Math.PI / TURN_SHARE).toFixed(6)} + l5.z;
  float outward = l5.y * ( mod( birth, 2.0 ) < 1.0 ? 1.0 : -1.0 ) * ( 0.3 + 0.7 * ( 1.0 - pow( 1.0 - age, 6.0 ) ) );
  vec2 side = vec2( cos( across ), -sin( across ) ) * outward;
  vec3 centre = f0.xyz + vec3( away.x + part.x + curl.x + side.x, up, away.y + part.y + curl.y + side.y );
  float radius = ( l1.x + l1.y * pow( age, 0.7 ) ) * ( 0.8 + 0.4 * r.z ) * ( 1.0 + 0.35 * pull );
  // Turned to face the camera, and slowly rolling.
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 high = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  vec3 transformed = centre + ( right * position.x + high * position.y ) * radius;
  #include <project_vertex>
  // Drawn as if a little nearer, so that it does not cut into the roof.
  mvPosition.xyz += normalize( -mvPosition.xyz ) * radius * 0.6;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
  float roll = r.w * 6.2832 + tau * ( r.x - 0.5 ) * 0.5;
  vSpin = vec2( cos( roll ), sin( roll ) );
  vAt = position.xy;
  vCell = floor( r.zw * 2.0 ) * 0.5;
  vAge = age;
  vAlpha = l1.z * thick * smoothstep( 0.0, 0.08, age ) * ( pow( 1.0 - age, 1.8 ) - ${GONE} ) / ${(1 - GONE_VALUE).toFixed(4)} * ( 1.0 + 0.3 * pull );
  vWarm = l3.w * pow( 1.0 - age, 14.0 ) * thick;
  // How far under the flue this corner is, in the puff's radii.
  vBelow = ( f0.y - l4.w - transformed.y ) / radius;
  // And how far over the ceiling, under a roof.
  vAbove = ( transformed.y - f0.y - l5.x ) / radius;
  vYoung = l3.rgb;
  vOld = l4.rgb;
}`;

const PUFF_FRAGMENT = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <fog_pars_fragment>
uniform sampler2D uPuff;
varying vec2 vAt;
varying vec2 vSpin;
varying vec2 vCell;
varying float vAge;
varying float vAlpha;
varying float vWarm;
varying float vBelow;
varying float vAbove;
varying vec3 vYoung;
varying vec3 vOld;
void main() {
  vec2 at = mat2( vSpin.x, vSpin.y, -vSpin.y, vSpin.x ) * vAt;
  if ( dot( at, at ) > 1.0 ) discard;
  vec4 t = texture2D( uPuff, vCell + ( at * 0.49 + 0.5 ) * 0.5 );
  // An old puff thins by the grain, into wisps.
  float thin = vAge * 0.6;
  float a = t.r * smoothstep( thin - 0.1, thin + 0.35, t.a ) * vAlpha;
  // And fades out under the flue rather than meeting the roof.
  a *= 1.0 - smoothstep( -0.4, 0.4, vBelow );
  // Or, under a roof, into the dark under it.
  a *= 1.0 - smoothstep( -0.6, 0.2, vAbove );
  if ( a < 0.004 ) discard;
  // The way it faces, turned back to the screen's.
  vec2 nxy = mat2( vSpin.x, -vSpin.y, vSpin.y, vSpin.x ) * ( t.gb * 2.0 - 1.0 );
  vec3 n = normalize( vec3( nxy, 0.45 ) );
  vec3 albedo = mix( vYoung, vOld, smoothstep( 0.0, 0.55, vAge ) );
  vec3 light = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    light += mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, 0.5 + 0.5 * n.y ) * 0.65;
  #endif
  #if NUM_DIR_LIGHTS > 0
    // Wrapped round, as light comes through smoke.
    // In two soft tones, lit and shaded, as a painter would lay them.
    float sun = smoothstep( -0.15, 0.45, dot( n, directionalLights[ 0 ].direction ) );
    light += directionalLights[ 0 ].color * sun * 0.75;
  #endif
  vec3 colour = albedo * light * RECIPROCAL_PI;
  // The fire's glow underneath, where it leaves the flue.
  colour += vec3( 1.0, 0.36, 0.08 ) * vWarm * t.r * smoothstep( 0.4, -0.8, at.y ) * 0.9;
  gl_FragColor = vec4( colour, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <dithering_fragment>
}`;

const SPARK_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${FIRES}
uniform float uPixels;
varying vec2 vAt;
varying float vAlpha;
void main() {
  int fire = gl_InstanceID / ${MOST_SPARKS};
  int k = gl_InstanceID - fire * ${MOST_SPARKS};
  vec4 f0 = uFires[ fire * ${FIRE_VECS} ];
  vec4 f1 = uFires[ fire * ${FIRE_VECS} + 1 ];
  vec4 f2 = uFires[ fire * ${FIRE_VECS} + 2 ];
  // Each slot flies again every so often, only now and then alight.
  vec4 s = smokeHash( k, int( f1.z ) + 977 );
  float span = mix( 0.9, 1.6, s.x );
  float beat = uTime / span + s.y * 31.0;
  float life = fract( beat );
  vec4 r = smokeHash( int( floor( beat ) ), int( f1.z ) * 31 + k );
  // As thick as the fire was when it flew.
  float alight = r.x < 0.3 ? bornThick( life * span * f1.w, f2, f1.w ) : 0.0;
  if ( alight <= 0.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float tau = life * span;
  vec2 out2 = ( r.yz * 2.0 - 1.0 ) * 0.25 * life;
  vec2 away = uWindWay * carried( tau ) * 1.4;
  float up = ( 0.5 + 0.7 * r.w ) * ( 1.0 - ( 1.0 - life ) * ( 1.0 - life ) );
  vec2 flick = vec2( sin( tau * 17.0 + r.y * 40.0 ), cos( tau * 13.0 + r.z * 40.0 ) ) * 0.04 * life;
  vec3 centre = f0.xyz + vec3( out2.x + away.x + flick.x, up, out2.y + away.y + flick.y );
  vec4 view = viewMatrix * vec4( centre, 1.0 );
  // A spark is a speck: never under a pixel and a half, fainter instead.
  float size = 0.012;
  float pixels = size * uPixels / max( -view.z, 0.1 );
  float shown = max( pixels, 1.5 );
  vec3 transformed = centre;
  #include <project_vertex>
  mvPosition.xy += position.xy * size * shown / pixels;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
  vAt = position.xy;
  vAlpha = alight * min( 1.0, pixels / 1.5 ) * ( 1.0 - life ) * smoothstep( 0.0, 0.05, life )
    * ( 0.6 + 0.4 * sin( tau * 23.0 + r.w * 9.0 ) );
}`;

const SPARK_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec2 vAt;
varying float vAlpha;
void main() {
  float a = ( 1.0 - smoothstep( 0.2, 1.0, length( vAt ) ) ) * vAlpha;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( vec3( 2.2, 0.75, 0.16 ), a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <dithering_fragment>
}`;
