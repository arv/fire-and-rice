/**
 * The view on a made-up town (fakeTown.ts), for looking at it and measuring
 * it. Dev server only: /src/render/dev/scene.html. Options in the address:
 *
 *   walkers=500            how many people
 *   size=112               the map's playable side, up to 144
 *   whole=1                zoom out as far as the editor may, over the middle
 *   nofog=1                publish no units, so no fog is drawn (as the editor)
 *   view=near|mid|far      where the camera starts (far: all the way out)
 *   distance=10            or at this camera distance
 *   at=-10,-6              look this many tiles from the town's middle
 *   on=smithy.1            or at the door of the viewer's second smithy
 *   debug=1                a made-up debug overlay
 *   bare=1                 no panel, for screenshots
 *   tick=7200              the time of year the fields and snow show
 *   weather=rain|typhoon   a rain day, or a typhoon raging over the view (in summer, unless tick says otherwise)
 *   slope=0.4              tilt the ground under every small building, paddy and tea field, this much a tile
 *   cliff=1.5              step the ground down this much on the east side of each mine
 *   noease=1               with level: skip the easing of the hill round the footprint
 *   of=0                   with on: look at the building, not its door (a number shifts the view that many tiles)
 *   worker=0.7             with on: look at the building's worker, who may be out at a tree or a rock: this share of the way from where the sim has it to what it works at
 *   level=1                with slope: level each footprint to its mean, as the builders do
 *   deposit=flat|slope|water  lay a deposit of iron sand (more=sulfur,rock beside) on grass, a hillside or a lake shore, and look at it
 *   nopaths=1              strip the trails, so walkers cross grass and leave prints
 *   noclouds=1             no cloud shadows (cloudShade.ts), for comparing pictures
 *   noshafts=1             no shafts of sunlight (sunShafts.ts), likewise
 *   shore=east|west|north|south  dig water along that side of each fishery and harbour (shore.ts)
 *   bank=0                 stand a fisher at the map's own shore beside a school, away from any jetty, and look at it: the first such place, or the one this many on
 *   ford=0                 look at the nth ford of the map: the river over it, its bridge and people crossing on it (lanes=0,1.5,-1.5 says how far along the river from the bridge's line each crosses)
 *   turn=1                 turn the camera this many steps
 *   explored=14            only the ground this far round the town is explored: the fog of war shows round it
 *   follow=horse           keep the first pack horse in the middle of the view
 *
 * Click for what is under the pointer. Keys 1, 2, 3 jump between views.
 */
import type {StructuralUpdate} from '../../protocol/messages.ts';
import {PUBLISH_INTERVAL_MS, SAB_BYTES} from '../../protocol/sabLayout.ts';
import {SabReader, SabWriter} from '../../protocol/sabLayout.ts';
import {buildingDef} from '../../sim/defs/buildings.ts';
import {SEASON_TICKS, TYPHOON_RADIUS} from '../../sim/defs/seasons.ts';
import {
  doorTile,
  footprintOf,
  forEachFootprintTile,
} from '../../sim/footprint.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {easeHeights} from '../../sim/systems/construction.ts';
import {loadWholeArt} from '../art/gameArt.ts';
import {MAX_DISTANCE} from '../camera.ts';
import {cloudUniforms} from '../cloudShade.ts';
import {FrameMeter, type FrameReading} from '../frameMeter.ts';
import {createMatchView} from '../matchView.ts';
import {shaftUniforms} from '../sunShafts.ts';
import {stepTown, townCargo} from '../town.ts';
import {makeTown} from './fakeTown.ts';
import {crossTheFord, fordOf} from './ford.ts';
import {carveShores, standAtBank, type Shore} from './shore.ts';

const params = new URLSearchParams(location.search);
const walkers = Number(params.get('walkers') ?? 500);
const town = makeTown(walkers, Number(params.get('size') ?? 112));
const followed =
  params.get('follow') === 'horse'
    ? town.units.find(u => u.ledBy !== undefined)
    : undefined;
if (params.has('shore')) carveShores(town, params.get('shore') as Shore);
const ford = params.has('ford')
  ? fordOf(town, Number(params.get('ford')))
  : null;
if (ford) {
  const lanes = (params.get('lanes') ?? '0,0,0,0').split(',').map(Number);
  crossTheFord(town, ford, lanes);
}
const whole = params.has('whole');
const slope = Number(params.get('slope') ?? 0);
// A drop of this many tiles on the downhill side of each mine, a step in the
// hill that the footprint's levelling stands on the edge of.
const cliff = Number(params.get('cliff') ?? 0);
if (slope > 0 || cliff > 0) {
  const {map} = town;
  for (const b of town.buildings.values()) {
    const def = buildingDef(b.type);
    const tilted = ['ricePaddy', 'teaPlantation'];
    // Every small building, and the fields.
    if (def.size !== 1 && !tilted.includes(def.key)) continue;
    // A tilt that fades out over a dozen tiles, so there is a hill, not a
    // cliff, at the edge of it.
    for (let y = b.y - 12; y < b.y + 12; y++) {
      for (let x = b.x - 12; x < b.x + 12; x++) {
        const fade = Math.max(0, 1 - Math.hypot(x - b.x, y - b.y) / 12);
        map.height[y * map.size + x]! += (x - b.x) * slope * fade;
      }
    }
    for (let y = b.y - 8; y < b.y + 8; y++) {
      for (let x = b.x + 2; x < b.x + 8; x++) {
        map.height[y * map.size + x]! -= cliff;
      }
    }
    // The builders level the footprint to its mean (construction.ts), which
    // leaves a cliff to the hill around it.
    if (params.has('level')) {
      const tiles: number[] = [];
      forEachFootprintTile(footprintOf(b), (x, y) =>
        tiles.push(y * map.size + x),
      );
      const mean = tiles.reduce((s, i) => s + map.height[i]!, 0) / tiles.length;
      for (const i of tiles) map.height[i] = mean;
      if (!params.has('noease')) easeHeights(map, footprintOf(b), mean);
    }
  }
}
// A deposit of iron sand on plain grass, on a slope or by water, for looking
// at how it lies on the ground.
let depositAt: {dx: number; dy: number} | null = null;
const depositKind = params.get('deposit');
if (depositKind) {
  const {map} = town;
  const centre = {x: Math.floor(town.centre.x), y: Math.floor(town.centre.y)};
  const at = (x: number, y: number): number => y * map.size + x;
  const clear = (x: number, y: number, r: number, wet: boolean): boolean => {
    let water = false;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const i = at(x + dx, y + dy);
        if (map.terrain[i] === Terrain.water) water = true;
        else if (
          map.terrain[i] !== Terrain.flat ||
          map.node[i] !== Node.none ||
          map.buildingAt[i] !== -1
        ) {
          return false;
        }
      }
    }
    return wet ? water : !water;
  };
  const wet = depositKind === 'water';
  search: for (let r = 6; r < 40; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = centre.x + dx;
        const y = centre.y + dy;
        if (wet) {
          // Land at the tile, water two tiles on.
          if (!clear(x, y, 1, false) || !clear(x, y, 2, true)) continue;
        } else if (!clear(x, y, 4, false)) continue;
        map.node[at(x, y)] = Node.ironSand;
        map.nodeAmt[at(x, y)] = 20;
        if (params.has('more')) {
          map.node[at(x + 3, y + 2)] = Node.sulfurVent;
          map.node[at(x - 3, y + 1)] = Node.rock;
        }
        if (depositKind === 'slope') {
          for (let ty = y - 8; ty <= y + 8; ty++) {
            for (let tx = x - 8; tx <= x + 8; tx++) {
              const fade = Math.max(0, 1 - Math.hypot(tx - x, ty - y) / 8);
              map.height[at(tx, ty)]! += (tx - x) * 0.45 * fade;
            }
          }
        }
        depositAt = {dx: x - centre.x, dy: y - centre.y};
        break search;
      }
    }
  }
}
// Once the ground is as it will be drawn: where a jetty is used hangs on it.
const bank = params.has('bank')
  ? standAtBank(town, Number(params.get('bank')))
  : null;
if (params.has('nopaths')) town.map.pathLevel.fill(0);
if (params.has('bare')) document.body.classList.add('bare');
if (params.has('noclouds')) cloudUniforms.uCloudDepth.value = 0;
if (params.has('noshafts')) shaftUniforms.uShaftDensity.value = 0;

const buffer = new ArrayBuffer(SAB_BYTES);
const writer = new SabWriter(buffer);
let tick = 0;
let sent = performance.now();
const publish = (dt: number): void => {
  writer.publish(stepTown(town, dt), ++tick);
};
if (!params.has('nofog')) {
  publish(0);
  setInterval(() => {
    const now = performance.now();
    publish(Math.min(0.25, (now - sent) / 1000));
    sent = now;
  }, PUBLISH_INTERVAL_MS);
}

/** With explored=14: only the ground this many tiles round the town has been
 * seen, so the fog of war shows round it. */
function exploredAround(radius: number): Uint8Array {
  const {size} = town.map;
  const c = town.centre;
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ragged = 1 + 0.25 * Math.sin(x * 0.7) * Math.cos(y * 0.5);
      if (Math.hypot(x - c.x, y - c.y) < radius * ragged) out[y * size + x] = 1;
    }
  }
  return out;
}

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const view = createMatchView({
  canvas,
  world: town,
  art: await loadWholeArt(),
  units: new SabReader(buffer),
  viewer: 0,
  wholeMapZoom: whole,
  ...(params.has('explored')
    ? {explored: exploredAround(Number(params.get('explored')))}
    : {}),
});

if (params.has('explored')) view.watch(0, true);

const DISTANCES: Record<string, number> = {
  near: 16,
  mid: 20,
  far: MAX_DISTANCE,
};

function show(name: string): void {
  const [dx, dy] = params.has('at')
    ? params.get('at')!.split(',').map(Number)
    : depositAt
      ? [depositAt.dx + 0.5, depositAt.dy + 0.5]
      : [0, 1];
  const [key, nth] = (params.get('on') ?? '').split('.');
  const on = [...town.buildings.values()].filter(
    b => b.owner === 0 && buildingDef(b.type).key === key,
  )[Number(nth ?? 0)];
  if (ford) {
    view.focusOn(ford.x, ford.y);
  } else if (bank) {
    view.focusOn(bank.x, bank.y);
  } else if (on) {
    const door = doorTile(footprintOf(on), on.facing);
    // `on` looks at the door, `of` at the building's middle, `worker` at
    // whoever works there, who may be out at a tree or a rock.
    const trade = buildingDef(on.type).worker;
    const near = (u: {x: number; y: number}): number =>
      Math.hypot(u.x - door.x, u.y - door.y);
    const [worker] = town.units
      .filter(u => u.role === 'worker' && u.profession === trade)
      .sort((a, b) => near(a) - near(b));
    if (params.has('worker') && worker) {
      // Out on the land it is walked up to what it works at.
      const look = worker.look ?? worker;
      const toward = Number(params.get('worker'));
      view.focusOn(
        worker.x + (look.x - worker.x) * toward,
        worker.y + (look.y - worker.y) * toward,
      );
    } else if (params.has('of'))
      view.focusOn(on.x + 0.5, on.y + Number(params.get('of')) - 1);
    else view.focusOn(door.x + 0.5, door.y + 0.5);
  } else {
    view.focusOn(town.centre.x + dx!, town.centre.y + dy!);
  }
  view.setDistance(
    Number(params.get('distance') ?? DISTANCES[name] ?? DISTANCES['mid']),
  );
}
const weatherKind = params.get('weather');
/** Show the fields and the weather at this point in the year. */
function setTick(at: number): void {
  const c = town.centre;
  view.update({tiles: [], allTiles: false, buildings: true}, {
    tick: at,
    ...(weatherKind && {
      weather: {
        rain: weatherKind === 'rain',
        typhoon:
          weatherKind === 'typhoon'
            ? {
                x: Math.floor(c.x),
                y: Math.floor(c.y),
                radius: TYPHOON_RADIUS,
                atTick: at,
                raging: true,
              }
            : null,
      },
    }),
    mapDeltas: [],
    admin: {enabled: false, instantBuild: false},
    events: [],
    outcome: {state: 0},
    invariantViolations: [],
  } as unknown as StructuralUpdate);
}

view.resize();
show(params.get('view') ?? 'mid');
if (params.has('turn')) view.turn(Number(params.get('turn')));
if (params.has('tick') || weatherKind) {
  // The middle of summer, when it rains and the paddies stand in water.
  setTick(Number(params.get('tick') ?? SEASON_TICKS * 1.5));
}
if (whole) {
  view.focusOn(town.map.size / 2, town.map.size / 2);
  view.setDistance(Infinity);
}
window.addEventListener('resize', () => view.resize());
window.addEventListener('keydown', e => {
  const name = {Digit1: 'near', Digit2: 'mid', Digit3: 'far'}[e.code];
  if (name) show(name);
});

if (params.has('debug')) {
  const {size} = town.map;
  const c = town.centre;
  const heat = [];
  for (let y = -12; y <= 12; y++) {
    for (let x = -12; x <= 12; x++) {
      const value = 1 - Math.hypot(x, y) / 12;
      if (value > 0.05) {
        heat.push({
          tile: Math.floor(c.y + y) * size + Math.floor(c.x + x),
          value,
        });
      }
    }
  }
  view.setDebugOverlay({
    lines: [],
    heat,
    arrows: [...town.buildings.values()]
      .filter(b => b.owner === 0)
      .slice(1, 12)
      .map(b => ({x0: b.x + 0.5, y0: b.y + 0.5, x1: c.x, y1: c.y})),
  });
}

let picked = '';
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const at = view.pick(e.clientX, e.clientY);
  view.setSelection({
    unitIds: at && at.unitId >= 0 ? [at.unitId] : [],
    buildingId: at && at.unitId < 0 ? at.buildingId : -1,
  });
  picked = at
    ? `picked tile ${at.tileX},${at.tileY} unit ${at.unitId} building ${at.buildingId}`
    : 'picked nothing';
});

const links = document.getElementById('links')!;
for (const v of Object.keys(DISTANCES)) {
  const a = document.createElement('a');
  a.href = `#${v}`;
  a.textContent = v;
  a.addEventListener('click', e => {
    e.preventDefault();
    show(v);
  });
  links.append(a);
}

const meter = new FrameMeter();
let reading: FrameReading | null = null;
const stats = document.getElementById('stats')!;
/** Main-thread time spent drawing, since the last reading. */
const cost = {ms: 0, frames: 0};
let cpuMs = 0;
/** The same since `window.scene.reset()`, and the longest wait between two
 * frames. */
const measured = {ms: 0, frames: 0, worstMs: 0, last: 0};
/** Someone waiting for a picture of the next frame. */
let wanted: ((url: string) => void) | null = null;
const loop = (): void => {
  const now = performance.now();
  view.carrying(townCargo(town));
  if (followed) view.focusOn(followed.x, followed.y);
  if (view.frame(now)) {
    // Right after the draw, while the buffer still holds it.
    wanted?.(canvas.toDataURL('image/jpeg', 0.86));
    wanted = null;
    const spent = performance.now() - now;
    cost.ms += spent;
    cost.frames++;
    measured.ms += spent;
    if (measured.frames++ > 0) {
      measured.worstMs = Math.max(measured.worstMs, now - measured.last);
    }
    measured.last = now;
    const next = meter.drawn(now);
    if (next) {
      reading = next;
      cpuMs = cost.ms / cost.frames;
      cost.ms = cost.frames = 0;
      const s = view.stats();
      stats.textContent = `${next.fps} fps drawn, worst gap ${next.worstMs} ms
${cpuMs.toFixed(1)} ms of main thread a frame
${s.people} people drawn of ${town.units.length}
${s.drawCalls} draw calls, ${(s.triangles / 1000).toFixed(0)}k triangles
camera distance ${s.distance.toFixed(0)}
${picked}`;
    }
  }
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

// For scripted measuring and screenshots (tools/art/bench.ts).
Object.assign(window, {
  scene: {
    view,
    town,
    show,
    setTick,
    reading: () => reading,
    cpuMs: () => cpuMs,
    ready: () => view.stats().ready,
    /** A picture of the next frame drawn, as a data URL. */
    snapshot: () => new Promise<string>(done => (wanted = done)),
    reset: () => {
      measured.ms = measured.frames = measured.worstMs = 0;
    },
    measured: () => ({
      ...view.stats(),
      cpuMs: measured.ms / Math.max(1, measured.frames),
      worstMs: measured.worstMs,
    }),
  },
});
