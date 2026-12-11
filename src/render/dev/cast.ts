/**
 * Every person, horse and boat as the game draws them, close up, for judging
 * poses and clips. Dev server only, with the art:
 * /src/render/dev/cast.html. Options in the address:
 *
 *   keys=carrier,farmer   which designs (all if left out; also packHorse,
 *                         boat)
 *   clip=walk             walk, run, haul, haulRun, idle, stoop and hoist
 *                         (taking a load up: with `frames`), work, work2 to
 *                         work4 (a trade's other ways of working), fight,
 *                         fight2 (the other blow), hit (the flinch), brace,
 *                         charge, reload, climb (up a ladder) or death;
 *                         each is given its own column if left out
 *   t=0.4                 hold this many seconds in (it plays if left out)
 *   speed=1.35            tiles a second the moving clips go at (each its
 *                         own if left out: the game's are 1.2 to 1.8)
 *   manual=1              time stands still until window.scene.step(ms)
 *                         moves it, for filming frame by frame
 *   frames=6              a pose sheet: a row for each design, with this many
 *                         moments spread over one cycle of `clip` (a death's
 *                         or a reload's runs once, to its end), seen flat on;
 *                         gap and tall are the cell's size in tiles, and
 *                         pitch the angle looked down at
 *   at=0,0.3,0.55         the same, with exactly these moments of the cycle
 *                         instead of `frames` spread evenly
 *   turn=30               degrees round from facing the camera
 *   pitch=25&distance=4   the camera (the game's pitch is 45)
 *   aim=1,1.7             look at a spot this many metres before them and up
 *   good=log&count=2      what they carry
 *   cargo=rice:4,sake:2   what the boat has aboard, or the pack horse on
 *                         its back
 *   wrap=4                moments of a pose sheet to a line, if fewer than
 *                         `frames`
 *   bg=c9cdbd             another colour behind, so that dark legs show
 *   coat=dun              the horses' coat: bay, black or dun (each its own
 *                         by its number if left out)
 *   seat=1                whose they are, 0 to 3, for the owner's colour
 *   labels=0
 */
import * as THREE from 'three';
import {COATS} from '../../../tools/art/lib/horseShape.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {SEAT_COLOURS} from '../../shared/seatColours.ts';
import {GOOD_DEFS, NO_GOOD, type GoodAmounts} from '../../sim/defs/goods.ts';
import {PROFESSION_DEFS} from '../../sim/defs/professions.ts';
import type {ProfessionId, UnitTypeId} from '../../sim/ids/types.ts';
import * as Action from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import type {ClipName} from '../art/clips.ts';
import {loadGameArt} from '../art/gameArt.ts';
import {coatOf, type UnitSeen} from '../art/peopleLayer.ts';
import {Fog} from '../fog.ts';
import {GoodsLayer} from '../goodsLayer.ts';
import type {Hands} from '../handover.ts';
import {
  GROUND_BOUNCE,
  SKY,
  SKY_LIGHT,
  SKY_STRENGTH,
  SUN_LIGHT,
  SUN_STRENGTH,
} from '../palette.ts';
import {emptySlot} from '../pileSlot.ts';

const query = new URLSearchParams(location.search);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.34;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(
  query.has('bg') ? `#${query.get('bg')!}` : SKY,
);
const sun = new THREE.DirectionalLight(SUN_LIGHT, SUN_STRENGTH);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.normalBias = 0.005;
sun.position.set(-4, 7.5, 2.75);
const reach = sun.shadow.camera;
reach.left = reach.bottom = -8;
reach.right = reach.top = 8;
scene.add(new THREE.HemisphereLight(SKY_LIGHT, GROUND_BOUNCE, SKY_STRENGTH));
scene.add(sun);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({color: 0x6f8c45}),
);
ground.receiveShadow = true;
scene.add(ground);

interface Cast {
  key: string;
  kind: UnitTypeId;
  profession: ProfessionId;
  /** At a watchtower's bows. */
  aloft?: boolean;
}

const people: Cast[] = [
  {key: 'carrier', kind: U.settler, profession: 0 as ProfessionId},
  ...PROFESSION_DEFS.filter(d => d.id !== 0).map(d => ({
    key: d.key,
    kind: U.worker as UnitTypeId,
    profession: d.id,
  })),
  {key: 'ashigaru', kind: U.ashigaru, profession: 0 as ProfessionId},
  {key: 'musketeer', kind: U.musketeer, profession: 0 as ProfessionId},
  {key: 'samurai', kind: U.samurai, profession: 0 as ProfessionId},
  {key: 'archer', kind: U.worker, profession: 1 as ProfessionId, aloft: true},
  {key: 'packHorse', kind: U.packHorse, profession: 0 as ProfessionId},
  {key: 'boat', kind: U.boat, profession: 0 as ProfessionId},
];

/** The clips a design has, for its columns. */
function clipsOf(key: string): string[] {
  if (key === 'boat') return ['idle'];
  if (key === 'samurai') return ['idle', 'walk', 'charge', 'fight', 'death'];
  if (key === 'ashigaru') {
    return [
      'idle',
      'walk',
      'run',
      'charge',
      'fight',
      'brace',
      'climb',
      'death',
    ];
  }
  if (key === 'musketeer') {
    return ['idle', 'walk', 'run', 'reload', 'fight', 'climb', 'death'];
  }
  if (key === 'packHorse') return ['idle', 'walk', 'run', 'death'];
  if (key === 'archer') return ['idle', 'fight'];
  return ['idle', 'walk', 'run', 'haul', 'haulRun', 'work', 'climb', 'death'];
}

/** Clips that are not loops: a sheet of one shows its end as well. */
const ONCE = new Set(['death', 'reload', 'stoop', 'hoist']);
/** Those of taking a load up, which the game holds at a share of
 * themselves: shown with the load where the hand has it. */
const HANDLING = new Set(['stoop', 'hoist']);

const asked = query.get('keys')?.split(',');
const chosen = asked
  ? asked.flatMap(k => people.filter(p => p.key === k))
  : people;
const one = query.get('clip');
const good =
  GOOD_DEFS.find(d => d.key === query.get('good'))?.id ??
  (NO_GOOD as typeof NO_GOOD);
const count = Number(query.get('count') ?? 1);
const cargo: GoodAmounts = {};
for (const line of query.get('cargo')?.split(',') ?? []) {
  const [key, n] = line.split(':');
  const def = GOOD_DEFS.find(d => d.key === key);
  if (def) cargo[def.id] = Number(n ?? 1);
}
const turn = THREE.MathUtils.degToRad(Number(query.get('turn') ?? 20));

/** The moments asked for by `at`, if any. */
const moments = query.get('at')?.split(',').map(Number);

/** Moments of one clip to a row, for a pose sheet; 0 for none. */
const frames = one ? (moments?.length ?? Number(query.get('frames') ?? 0)) : 0;
const wrapAt = Number(query.get('wrap') ?? frames);
const lines = Math.ceil(frames / Math.max(1, wrapAt));

/** A column for each design with one clip asked; else a row for each design
 * and a column for each clip. With `frames`, a column for each moment. */
const spots: (Cast & {
  clip: string;
  row: number;
  column: number;
  /** This share of the way through its clip, in a pose sheet. */
  at?: number;
})[] = frames
  ? chosen.flatMap((c, row) =>
      Array.from({length: frames}, (_, n) => ({
        ...c,
        clip: one!,
        row: row * lines + Math.floor(n / wrapAt),
        column: n % wrapAt,
        at: moments?.[n] ?? (ONCE.has(one!) ? n / (frames - 1) : n / frames),
      })),
    )
  : one
    ? chosen.map((c, i) => ({
        ...c,
        clip: one,
        column: i % Math.ceil(Math.sqrt(chosen.length * 2)),
        row: Math.floor(i / Math.ceil(Math.sqrt(chosen.length * 2))),
      }))
    : chosen.flatMap((c, row) =>
        clipsOf(c.key).map((clip, column) => ({...c, clip, row, column})),
      );
const columns = Math.max(...spots.map(s => s.column)) + 1;
const rows = Math.max(...spots.map(s => s.row)) + 1;
const GAP_X = Number(query.get('gap') ?? 0.7);
const GAP_Z = GAP_X * 1.15;

/** How high a pose sheet's rows stand over one another. */
const TALL = Number(query.get('tall') ?? 0.62);
const sheetFloor = (row: number): number => ((rows - 1) / 2 - row) * TALL;

const labels =
  query.get('labels') === '0'
    ? []
    : spots.map(s => {
        const element = document.createElement('div');
        element.className = 'label';
        element.textContent =
          frames && s.column > 0 ? '' : `${s.key} · ${s.clip}`;
        document.body.append(element);
        return element;
      });

const pitch = THREE.MathUtils.degToRad(
  Number(query.get('pitch') ?? (frames ? 12 : 25)),
);
const distance = Number(
  query.get('distance') ?? Math.max(columns * 0.9, rows * 1.2, 2.2),
);
// A pose sheet is seen without perspective, so every cell looks the same.
const camera = frames
  ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200)
  : new THREE.PerspectiveCamera(35, 1, 0.1, 200);
const target = new THREE.Vector3(0, frames ? 0.22 : 0.2, 0);
// Close on one spot: so many metres before the person and up.
const aim = query.get('aim')?.split(',').map(Number);
if (aim) {
  target
    .set(0, aim[1] ?? 0, aim[0] ?? 0)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), turn)
    .divideScalar(METRES_PER_TILE);
}
if (frames) {
  // Each row stands on a strip of ground of its own.
  ground.visible = false;
  for (let row = 0; row < rows; row++) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(columns * GAP_X, 0.36).rotateX(-Math.PI / 2),
      ground.material,
    );
    strip.position.y = sheetFloor(row);
    strip.receiveShadow = true;
    scene.add(strip);
  }
}
camera.position.set(
  target.x,
  target.y + Math.sin(pitch) * distance,
  target.z + Math.cos(pitch) * distance,
);
camera.lookAt(target);
const resize = (): void => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  if (camera instanceof THREE.PerspectiveCamera) camera.aspect = aspect;
  else {
    // The whole sheet in view, whichever way the window is the narrower.
    const half = Math.max(rows * TALL, (columns * GAP_X) / aspect) / 2;
    camera.top = half;
    camera.bottom = -half;
    camera.right = half * aspect;
    camera.left = -half * aspect;
  }
  camera.updateProjectionMatrix();
};
window.addEventListener('resize', resize);
resize();

const art = await loadGameArt();
await art.ready;
const fog = new Fog(64, 0);
const layer = art.peopleLayer(fog);
const goods = new GoodsLayer(art.goods(fog));
scene.add(layer.group, goods.group);

const tint = new THREE.Color(
  SEAT_COLOURS[Number(query.get('seat') ?? 0)] ?? SEAT_COLOURS[0],
);
/** Tiles a second each moving clip is shown at: slow enough for a walk,
 * quick enough for a run (art/gait.ts); a horse walks or gallops by the
 * same. */
const PACE: Record<string, number> = {
  walk: 0.45,
  haul: 0.45,
  run: 1.3,
  haulRun: 1.3,
  charge: 2.6,
};
const moving = (clip: string): boolean => clip in PACE;
const asSpeed = query.get('speed');

const coat = (COATS as readonly string[]).indexOf(query.get('coat') ?? '');
/** The numbers the units go by: those of the coat asked for, if one is. */
const ids: number[] = [];
for (let id = 1; ids.length < spots.length; id++) {
  if (coat < 0 || coatOf(id, COATS.length) === coat) ids.push(id);
}

/** Somebody `share` of the way through the stoop or the hoist, for a load
 * that lay across its way. */
function handling(clip: string, share: number): Hands {
  return {
    good: good === NO_GOOD ? GOOD_DEFS[0]!.id : good,
    offX: 0,
    offZ: 0,
    near: 1,
    heading: null,
    busy: true,
    lift: share,
    stoop: clip === 'stoop' ? share : 0,
    hoist: clip === 'hoist' ? share : 0,
    count,
    taken: 1,
    empty: false,
    slots: [{...emptySlot(), turn}],
  };
}

function seen(spot: (typeof spots)[number], i: number): UnitSeen {
  const {clip, kind} = spot;
  const action =
    clip === 'death'
      ? Action.dead
      : clip.startsWith('work')
        ? Action.work
        : clip === 'fight' || clip === 'fight2' || clip === 'hit'
          ? Action.fight
          : moving(clip)
            ? Action.walk
            : Action.idle;
  return {
    id: ids[i]!,
    kind,
    profession: spot.profession,
    ...(spot.aloft && {aloft: true}),
    ...(clip === 'climb' && {climbing: true}),
    tint,
    x: (spot.column - (columns - 1) / 2) * GAP_X,
    floor: frames ? sheetFloor(spot.row) : 0,
    z: frames ? 0 : (spot.row - (rows - 1) / 2) * GAP_Z,
    heading: turn,
    moving: moving(clip),
    speed: moving(clip) && asSpeed ? Number(asSpeed) : (PACE[clip] ?? 0),
    action,
    ability: clip === 'brace' || (clip === 'charge' && kind === U.samurai),
    cooling: clip === 'reload',
    attacking: clip === 'charge',
    health: 255,
    good:
      (clip === 'haul' || clip === 'haulRun') && good === NO_GOOD
        ? GOOD_DEFS[0]!.id
        : good,
    count,
    ...(spot.at !== undefined && !HANDLING.has(clip) && {moment: spot.at}),
    ...(HANDLING.has(clip) && {hands: handling(clip, spot.at ?? 1)}),
    ...((clip === 'fight2' || clip === 'hit' || /^work\d/.test(clip)) && {
      clip: clip as ClipName,
    }),
    cargo: kind === U.boat || kind === U.packHorse ? cargo : undefined,
  };
}

function draw(dt: number): void {
  goods.begin();
  layer.begin();
  for (const [i, spot] of spots.entries()) layer.add(seen(spot, i), dt, goods);
  layer.end(spots.length);
  goods.end();
  renderer.render(scene, camera);
  const at = new THREE.Vector3();
  for (const [i, element] of labels.entries()) {
    const s = seen(spots[i]!, i);
    at.set(s.x, s.floor, s.z + (frames ? 0.12 : 0.2)).project(camera);
    element.style.left = `${((at.x + 1) / 2) * window.innerWidth}px`;
    element.style.top = `${((1 - at.y) / 2) * window.innerHeight}px`;
  }
}

const held = query.get('t');
let drawn = 0;
if (held !== null) {
  const steps = Math.round(Number(held) * 30);
  for (let i = 0; i < steps; i++) draw(1 / 30);
}
const manual = query.has('manual');
let last = performance.now();
const loop = (): void => {
  const now = performance.now();
  if (!manual) draw(held === null ? Math.min(0.1, (now - last) / 1000) : 0);
  // What tools/art/bench.ts counts frames by.
  renderer.getContext().flush();
  last = now;
  drawn++;
  // tools/art/bench.ts takes its pictures through these.
  wanted?.(canvas.toDataURL('image/jpeg', 0.9));
  wanted = null;
  requestAnimationFrame(loop);
};
let wanted: ((url: string) => void) | null = null;
requestAnimationFrame(loop);
Object.assign(window, {
  scene: {
    view: {stats: () => ({})},
    ready: () => drawn > 3,
    reset: () => {},
    measured: () => ({}),
    snapshot: () => new Promise<string>(done => (wanted = done)),
    /** With `manual`: moves the clock on and draws, with a picture. */
    step: (ms: number): string => {
      draw(ms / 1000);
      return canvas.toDataURL('image/jpeg', 0.9);
    },
  },
});
