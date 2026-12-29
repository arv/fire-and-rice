/**
 * The world view (viewApi.ts is the contract). This file puts the layers
 * together and answers what is under the pointer.
 */
import * as THREE from 'three';
import type {BuildingSnap, Cargo} from '../protocol/messages.ts';
import {inBounds} from '../shared/grid.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {footprintOf} from '../sim/footprint.ts';
import * as BuildingTypeIds from '../sim/ids/buildingTypeIdEnum.ts';
import * as Match from '../sim/ids/matchStateEnum.ts';
import type {EntityId, Owner} from '../sim/ids/types.ts';
import {AmbientOcclusion} from './ambientOcclusion.ts';
import {Effects} from './art/effects.ts';
import type {GameArt} from './art/gameArt.ts';
import {jettyPieces, pierPieces} from './art/jettyPieces.ts';
import {roofSnow, SNOW_WHITE, snowTint} from './art/seasonShader.ts';
import {waterWinter} from './art/water.ts';
import {Fords} from './bridge.ts';
import {Buildings} from './buildings.ts';
import {Camera} from './camera.ts';
import {setCloudTime} from './cloudShade.ts';
import {compileAsync} from './compileAsync.ts';
import {OverlayLayer} from './debugOverlay.ts';
import {floorUnder} from './floor.ts';
import {Fog} from './fog.ts';
import {batteryFramePacer} from './framePacer.ts';
import {FramesInFlight} from './framesInFlight.ts';
import {GoodsLayer} from './goodsLayer.ts';
import {GrassField} from './grassField.ts';
import {Ground} from './ground.ts';
import {Heaps} from './heaps.ts';
import {rayGround} from './heights.ts';
import {Markers} from './markers.ts';
import {
  EVENING,
  GHOST_BAD,
  GHOST_OK,
  GROUND_BOUNCE,
  RAIN_SUN,
  HAZE,
  SKY,
  SKY_LIGHT,
  SKY_STRENGTH,
  SUN_FROM,
  SUN_HEIGHT,
  SUN_LIGHT,
  SUN_STRENGTH,
} from './palette.ts';
import {
  WINTER_BOUNCE,
  WINTER_HAZE,
  WINTER_SKY,
  WINTER_SKY_LIFT,
  WINTER_SKY_STRENGTH,
  WINTER_SUN,
  WINTER_SUN_DIM,
  WINTER_SUN_STRENGTH,
} from './palette.ts';
import type {Yard} from './pathPaint.ts';
import {People} from './people.ts';
import {buildingOn, nearestPerson} from './picking.ts';
import {RainFall} from './rainFall.ts';
import {ReachLayer} from './reachLayer.ts';
import {Reflection} from './reflection.ts';
import {RenderScale} from './renderScale.ts';
import {gradedSky} from './screenGrade.ts';
import {yearLook} from './seasonLook.ts';
import {markOf, SelectionLayer} from './selectionLayer.ts';
import {tickLook} from './selectionLook.ts';
import {edgeSpread, sunShadowMap} from './shadowEdges.ts';
import {eveningSky, loadDome, loadStrip, skyUniforms} from './sky/sky.ts';
import {startMark} from './startMark.ts';
import {setShafts} from './sunShafts.ts';
import type {Ghost, MatchView, MatchViewInit, ViewReach} from './viewApi.ts';
import {WeatherLayer} from './weatherLayer.ts';
import {Wildlife, type Walkers} from './wildlife/wander.ts';
import {setWindTime} from './wind.ts';
import {WorkMarks} from './workMarks.ts';

/** The steps `onProgress` counts: the shaders of the buildings, the people and
 * the landscape. */
export const VIEW_STEPS = 3;

/** How near, in screen pixels, a click must be to take a unit. */
const PICK_RADIUS = 14;
/** How often the fog is worked out again. */
const FOG_MS = 200;
/** Seconds of game time for rain to soak the ground, and for it to dry. */
const SOAK_S = 40;
const DRY_S = 120;
const SHADOW_MAP = 1024;

const DAY = {
  sky: SKY,
  haze: HAZE,
  sun: SUN_LIGHT,
  sunStrength: SUN_STRENGTH,
  sunHeight: SUN_HEIGHT,
  skyLight: SKY_LIGHT,
  bounce: GROUND_BOUNCE,
  skyStrength: SKY_STRENGTH,
  exposure: 1.42,
} as const;

/** Not part of the contract: for the test scene. */
export interface ViewStats {
  drawCalls: number;
  triangles: number;
  /** People drawn in the last frame. */
  people: number;
  distance: number;
  /** Whether `ready` has resolved: until then nothing is drawn. */
  ready: boolean;
  /** What the renderer holds on the graphics chip (the leak test's gauge). */
  geometries: number;
  textures: number;
  programs: number;
  /** The shader programs compiled so far, by name, for tools/perf. */
  programNames: string[];
}

export interface WorldView extends MatchView {
  stats(): ViewStats;
  /** Set the camera's distance, within its limits. */
  setDistance(distance: number): void;
  /** Swing a backdrop's camera a little: -1 to 1, left to right and down to
   * up. */
  lean(x: number, y: number): void;
  /** Show the season of this tick, where no sim says it. */
  setYear(tick: number): void;
  /** What boats and pack horses carry, and who leads each horse, where no
   * sim says it. */
  carrying(loads: readonly Cargo[]): void;
  /** Resolves once the shaders are compiled and the textures in, so that the
   * first frames can be drawn without a stall. Nothing is drawn before it;
   * rejects if the textures do not come. */
  ready: Promise<void>;
  /** What it draws with: a later view may be made on it (`release`). */
  renderer: THREE.WebGLRenderer;
  /** What the scene draws with, as uploaded. */
  holds(): Held;
  /** Compile every program the scene needs, side by side where the driver
   * can, rather than one by one in the next frame. */
  compile(): Promise<void>;
  /** Hand the renderer over to `next`, made on it, and dispose of all of
   * this view but what `next` draws with too. */
  release(next: WorldView): void;
}

interface Held {
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
  geometries: Set<THREE.BufferGeometry>;
}

/** Badge size in CSS pixels: a little smaller from far off. */
function badgePixels(distance: number): number {
  return Math.max(30, Math.min(40, 42 - distance * 0.2));
}

/** How far inside a paddy's square its worn earth begins to thin, in tiles. */
const PADDY_YARD_IN = 0.3;

/** The ground that wants a worn yard and shaded feet: every building's
 * square but a tea field's or a pier's, which are ground already, and
 * a fishery's, which is on piles. A paddy's is smaller than its square: its
 * banks go down into worn earth that thins out into the grass. */
function yardsOf(buildings: Iterable<BuildingSnap>): Yard[] {
  const out: Yard[] = [];
  for (const b of buildings) {
    if (b.type === BuildingTypeIds.ricePaddy) {
      const mark = markOf(b);
      out.push({
        ...mark,
        x: mark.x + PADDY_YARD_IN,
        y: mark.y + PADDY_YARD_IN,
        side: mark.side - PADDY_YARD_IN * 2,
      });
      continue;
    }
    if (b.type === BuildingTypeIds.teaPlantation) continue;
    const def = buildingDef(b.type);
    if ('nearWater' in def && def.nearWater) continue;
    // A fishery stands on piles at the bank, off the middle of its tile.
    if (b.type === BuildingTypeIds.fishery) continue;
    if (b.type === BuildingTypeIds.harbour) {
      // Only its storehouse, in the middle: the rest of its square is left
      // as the ground is.
      out.push({x: b.x + 0.5, y: b.y + 0.5, side: def.size - 1});
      continue;
    }
    const busy =
      b.type === BuildingTypeIds.headquarters ||
      b.type === BuildingTypeIds.castle
        ? 0.7
        : 0;
    out.push({...markOf(b), busy});
  }
  return out;
}

/** A building's footprint, turned as it stands. */
/** Every texture a material draws with: its own, its shader's uniforms and
 * the uniforms three.js compiled it with (which is where an
 * onBeforeCompile's extras end up). */
function texturesOf(
  renderer: THREE.WebGLRenderer,
  material: THREE.Material,
): Set<THREE.Texture> {
  const found = new Set<THREE.Texture>();
  const take = (value: unknown): void => {
    if (value instanceof THREE.Texture) found.add(value);
    else if (Array.isArray(value)) value.forEach(take);
  };
  for (const value of Object.values(material)) take(value);
  const compiled = renderer.properties.get(material) as {
    uniforms?: Record<string, {value: unknown}>;
  };
  for (const uniforms of [
    (material as Partial<THREE.ShaderMaterial>).uniforms,
    compiled.uniforms,
  ]) {
    for (const uniform of Object.values(uniforms ?? {})) take(uniform.value);
  }
  return found;
}

/** `art` is what everything is drawn with. A match or the editor may come to
 * need any design, so theirs is whole (gameArt.ts, `loadWholeArt`).
 * `given` is the renderer of an earlier view on `init.canvas`, handed over
 * with the programs and uploads that view made (app/warmStart.ts). */
export function createMatchView(
  init: MatchViewInit & {art: GameArt},
  given?: THREE.WebGLRenderer,
): WorldView {
  const {canvas, world, units, art} = init;
  let {viewer} = init;
  // On a dense screen, edges go unsmoothed: at 5K the smoothing cost more than
  // it showed (Erik's choice). On any other the steps are twice as big.
  const renderer =
    given ??
    new THREE.WebGLRenderer({
      canvas,
      antialias: window.devicePixelRatio < 2,
    });
  const fullRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(fullRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // The light of an ordinary day, or the menu's evening.
  const day = init.backdrop ? EVENING : DAY;
  renderer.toneMappingExposure = day.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // For the cut across a building still going up (art/buildingLayer.ts).
  renderer.localClippingEnabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(day.sky);
  scene.fog = new THREE.Fog(day.haze, 50, 150);
  const sun = new THREE.DirectionalLight(day.sun, day.sunStrength);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.map = sunShadowMap(SHADOW_MAP, renderer.extensions);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  const sky = new THREE.HemisphereLight(
    day.skyLight,
    day.bounce,
    day.skyStrength,
  );
  scene.add(sky, sun, sun.target);
  // The light at midwinter: paler and cooler, so that snow comes out white.
  const winterSun = new THREE.Color(WINTER_SUN);
  const rainSun = new THREE.Color(RAIN_SUN);
  const winterSky = new THREE.Color(WINTER_SKY);
  const winterBounce = new THREE.Color(WINTER_BOUNCE);
  const dayHaze = new THREE.Color(day.haze);
  const daySky = new THREE.Color(day.sky);
  const winterHaze = new THREE.Color(WINTER_HAZE);
  const dayLight = {
    sun: new THREE.Color(day.sun),
    sky: new THREE.Color(day.skyLight),
    bounce: new THREE.Color(day.bounce),
  };
  /** How far the light has turned to winter's, by the sim's tick
   * (seasonLook.ts). */
  let winterness = 0;
  /** The light that falls on snow at midwinter, graded, by channel: what
   * snow's colour is tinted against at other times (seasonShader.ts,
   * `snowTint`). */
  const snowLight = (
    sunColour: THREE.Color,
    sunStrength: number,
    skyColour: THREE.Color,
    skyStrength: number,
    warm: number,
    out: THREE.Vector3,
  ): THREE.Vector3 =>
    out.set(
      (sunColour.r * sunStrength + skyColour.r * skyStrength) *
        (1 + 0.05 * warm),
      sunColour.g * sunStrength + skyColour.g * skyStrength,
      (sunColour.b * sunStrength + skyColour.b * skyStrength) *
        (1 - 0.08 * warm),
    );
  const midwinterLight = snowLight(
    winterSun,
    WINTER_SUN_STRENGTH * (1 - WINTER_SUN_DIM),
    winterSky,
    WINTER_SKY_STRENGTH * (1 + WINTER_SKY_LIFT),
    0.1,
    new THREE.Vector3(),
  );
  const lightNow = new THREE.Vector3();
  const toSun = new THREE.Vector3();

  // The rivers' fords are drawn as water, and bridged: view only.
  const fords = new Fords(world.map);
  const camera = new Camera(
    canvas,
    world.map,
    init.wholeMapZoom ?? false,
    init.backdrop,
  );
  const fog = new Fog(world.map.size, viewer, init.explored);
  fog.uniforms.uSunDepth.value = sun.shadow.map.texture;
  fog.uniforms.uScreenGrade.value = init.backdrop ? 0 : 1;
  // The plain sky is a cleared colour, which no shader grades; draw it
  // instead.
  const farSky = init.backdrop
    ? eveningSky(daySky, new THREE.Color(EVENING.skyColour))
    : gradedSky(scene.background as THREE.Color, fog.uniforms);
  scene.add(farSky);
  /** The sim's tick as last heard. */
  let tick = 0;
  const landscape = art.landscapeLayer(fog, world.map, world.buildings, tick);
  landscape.setBridges(fords.bridges);
  const ground = new Ground(world.map, fog, landscape.water.material);
  // Standing clumps of grass; ?clumps=0 leaves them out, to compare.
  const grass =
    new URLSearchParams(location.search).get('clumps') === '0'
      ? null
      : new GrassField(
          world.map,
          fog,
          ground.snow,
          ground.grass,
          world.buildings,
          {
            year: landscape.season.uBloom,
            spring: landscape.season.uSpringBloom,
          },
        );
  const goods = new GoodsLayer(art.goods(fog));
  const buildingArt = art.buildingLayer(fog);
  const effects = new Effects(fog, landscape.smoke.puff);
  const buildings = new Buildings(world.map, fog, viewer, buildingArt, {
    piles: good => goods.pile(good),
    smoke: landscape.smoke,
    fire: landscape.fire,
    effects,
  });
  const heaps = new Heaps(world.map, fog, viewer, good => goods.pile(good));
  const peopleArt = art.peopleLayer(fog);
  const people = new People(
    world.map,
    fog,
    viewer,
    peopleArt,
    () => buildings.decks(),
    () => buildings.piers(),
  );
  // Deer and foxes for company: scenery the sim never hears of.
  const wildArt = art.wildlifeLayer(fog);
  const wildlife = wildArt.any ? new Wildlife(world.map) : null;
  const walkers: Walkers = {
    get count() {
      return units.latest.count;
    },
    x: i => units.latest.xs[i]!,
    z: i => units.latest.ys[i]!,
  };
  people.useEffects(effects);
  people.useFields(buildings.fields);
  people.useBridges(() => fords.bridges);
  people.usePosts(buildings.posts);
  people.useLookouts(buildings.lookouts);
  people.usePiles(buildings, good => goods.art(good).height, init.unhurried);
  const markers = new Markers();
  const overlay = new OverlayLayer(world.map);
  const weather = new WeatherLayer(world.map);
  const rain = new RainFall(world);
  const reachPaint = new ReachLayer(world.map);
  const workMarks = new WorkMarks(world.map);
  let shownReach: ViewReach | null = null;
  buildings.update(world.buildings);
  ground.setYards(yardsOf(world.buildings.values()));
  // At once if the sim has spoken, so that nobody who asks for the fog before
  // the first frame (the minimap) is told there is none.
  units.poll(performance.now());
  fog.update(units.latest, world.buildings.values());

  const marks = new SelectionLayer(world.map);
  let hoveredId: EntityId = -1;
  let selectedId: EntityId = -1;

  scene.add(
    ground.group,
    ...(grass ? [grass.group] : []),
    landscape.group,
    buildings.group,
    goods.group,
    people.group,
    effects.group,
    wildArt.group,
    overlay.group,
    weather.group,
    rain.group,
    reachPaint.group,
    workMarks.group,
    marks.group,
    markers.mesh,
  );

  const asked = new URLSearchParams(location.search);
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  // Not on a phone or a tablet: it draws the solid things twice, and there no
  // render scale makes up for a frame that comes late. ?ao=0 leaves it out,
  // to compare.
  const occlusion =
    touch || asked.get('ao') === '0' || !AmbientOcclusion.supported(renderer)
      ? null
      : new AmbientOcclusion(
          renderer,
          fog.uniforms,
          [
            ground.group,
            landscape.group,
            buildings.group,
            goods.group,
            people.group,
            wildArt.group,
          ],
          landscape.airy,
        );

  // Reflections in the water; ?reflections=0 leaves them out, to compare.
  const reflected = asked.get('reflections') !== '0';
  const reflection = new Reflection();
  /** Whether a picture has been drawn on this context, and with it the shadow
   * map. The reflection takes that as it was last drawn, and in the first
   * picture, which may be the only one, draws it itself. */
  let shadowed = false;
  /** What the water does not mirror: itself, the sky, which it has a picture
   * of (sky.ts), and the marks, the weather and the grass. */
  const unmirrored = [
    ground.water,
    farSky,
    ...(grass ? [grass.group] : []),
    ...landscape.airy,
    ...people.marks,
    ...buildings.marks,
    effects.group,
    overlay.group,
    weather.group,
    rain.group,
    reachPaint.group,
    workMarks.group,
    marks.group,
    markers.mesh,
  ];
  // The counts are a frame's, every pass of it, not the last one's.
  renderer.info.autoReset = false;

  const mark = (name: string): void => {
    if (!init.backdrop) startMark(name);
  };
  let drawable = false;
  /** Asks for the art's whole pictures, once, after the first frame. */
  let sharpen: (() => void) | null = () => {
    void art.sharpen(renderer).catch((error: unknown) => {
      console.warn('The art stays soft:', error);
    });
  };
  const prepare = async (): Promise<void> => {
    mark('view-art-in');
    let done = 0;
    void loadDome();
    // The three layers' shaders compile together, so that the driver works on
    // them side by side (KHR_parallel_shader_compile).
    const compiled = async (
      group: THREE.Object3D,
      name: string,
    ): Promise<void> => {
      await compileAsync(renderer, group, camera.three, scene);
      mark(name);
      init.onProgress?.(++done);
    };
    await Promise.all([
      compiled(buildingArt.group, 'compile-buildings'),
      compiled(peopleArt.group, 'compile-people'),
      compileAsync(renderer, wildArt.group, camera.three, scene),
      compiled(landscape.group, 'compile-landscape'),
      art.ready,
      // The menu's village has time to wait for its sky, and may be drawn only
      // once. A match does not wait: the water mirrors an even sky until then.
      init.backdrop && Promise.all([loadDome(), loadStrip()]),
    ]);
    drawable = true;
    mark('art-on');
  };

  // For measuring from the dev server's page (tools/art/bench.ts --eval):
  // the parts of the view, to switch off one at a time. No build has it.
  if (import.meta.env.DEV) {
    Object.assign(globalThis, {
      __match: {
        scene,
        renderer,
        sun,
        camera,
        ground,
        grass,
        landscape,
        buildings,
        people,
        goods,
        effects,
        wildlife,
        wildArt,
        walkers,
      },
    });
  }
  const frames = new FramesInFlight(
    renderer.getContext() as WebGL2RenderingContext,
  );
  const pacer = batteryFramePacer();
  // The pixel count follows the load: a loaded GPU turns sixty a second into
  // thirty, and the ratio is the one cost to hand back at once. Not on the
  // menu's backdrop, nor on a screen that is capped to thirty on purpose,
  // nor where the address says (?renderscale=off) for measuring.
  const renderScale =
    init.backdrop || touch || asked.get('renderscale') === 'off'
      ? null
      : new RenderScale(fullRatio);
  let last = performance.now();
  /** How fast the game runs: 0 paused, 1 normal, 2 and 4 faster. */
  let pace = 1;
  /** The animation clock of all that the sim drives. It stands still while
   * the game is paused and runs fast when it is. Camera, fog polling and
   * the snapshot blend stay on wall time. */
  let gameMs = last;
  let gameLast = last;
  let fogAt = -Infinity;

  /** Counts the times the canvas was sized, so that what depends on its
   * place can tell without asking the page for it (a layout). */
  let sizeVersion = 0;
  /** Sizing the drawing buffer clears it, and the page shows the cleared
   * one, black, until a picture is drawn into it. So the buffer is sized
   * only in a frame that goes on to draw: asked for between pictures, the
   * old one stays up, stretched, until the next. The camera follows the
   * page at once, as what is aimed at the canvas reads its place there. */
  let fitted = false;
  /** The pixel ratio the next picture is drawn at. */
  let ratio = renderer.getPixelRatio();
  const fit = (): void => {
    fitted = true;
    // three sizes the buffer on setting the ratio, too.
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    const pixels = fog.uniforms.uViewPixels.value;
    renderer.getDrawingBufferSize(pixels);
    occlusion?.setSize(pixels);
  };
  const resize = (): void => {
    sizeVersion++;
    fitted = false;
    markers.resize(canvas.clientWidth, canvas.clientHeight);
    camera.resize();
  };
  resize();
  fit();

  // A GPU process kill (a phone short of memory), a driver reset or a sleep
  // takes the context. three.js stops drawing on loss and, on restore,
  // forgets what it had uploaded so that every texture, buffer, shader and
  // shadow map goes up again on first use; what is ours to do is to stop
  // asking, drop the fences that died with the context, and re-send the
  // pictures we update in strips.
  let contextLost = false;
  const loseContext = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    shadowed = false;
    frames.forget();
    init.onContextLoss?.(true);
  };
  const restoreContext = (): void => {
    // three's own listener ran first (it was added in its constructor).
    ground.reupload();
    frames.forget();
    fit();
    fogAt = -Infinity;
    contextLost = false;
    init.onContextLoss?.(false);
  };
  canvas.addEventListener('webglcontextlost', loseContext);
  canvas.addEventListener('webglcontextrestored', restoreContext);

  const ray = new THREE.Raycaster();
  const aim = (clientX: number, clientY: number): THREE.Ray => {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera.three,
    );
    return ray.ray;
  };
  const groundAt = (
    clientX: number,
    clientY: number,
  ): {x: number; y: number} | null => {
    const {origin, direction} = aim(clientX, clientY);
    return rayGround(world.map, origin, direction, ground.range);
  };
  /** Where the pointer meets the level plane, for corners off the map. */
  const planeAt = (
    clientX: number,
    clientY: number,
  ): {x: number; y: number} => {
    const hit = aim(clientX, clientY).intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      new THREE.Vector3(),
    );
    return hit ? {x: hit.x, y: hit.z} : {x: 0, y: 0};
  };

  // viewCorners' last answer and what it was for.
  let cornersOf: {x: number; y: number}[] | null = null;
  let cornersSize = -1;
  const cornersView = new THREE.Matrix4();
  const cornersProjection = new THREE.Matrix4();

  const projected = new THREE.Vector3();
  const toScreen = (
    rect: DOMRect,
    u: {x: number; y: number; z: number},
  ): {x: number; y: number} => {
    projected.set(u.x, u.y, u.z).project(camera.three);
    return {
      x: rect.left + ((projected.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - projected.y) / 2) * rect.height,
    };
  };

  const showMarks = (): void => {
    const own = (id: EntityId) => {
      const b = world.buildings.get(id);
      return b ? markOf(b) : null;
    };
    marks.selected(own(selectedId));
    marks.hovered(hoveredId === selectedId ? null : own(hoveredId));
  };

  const showReach = (): void => {
    const helped = (shownReach?.helped ?? []).flatMap(id => {
      const b = world.buildings.get(id);
      return b ? [markOf(b)] : [];
    });
    reachPaint.set(shownReach?.area ?? null, helped);
  };

  /** The sun's shadow covers the ground in view and no more. */
  const aimSun = (): void => {
    const reach = Math.min(world.map.size * 0.6, camera.distance * 0.75 + 4);
    // Haze from a little past the middle of the view outward.
    const haze = scene.fog as THREE.Fog;
    haze.near = camera.distance;
    haze.far = camera.distance * 3.4;
    // Over the middle of the ground in view, which a low camera sees far
    // beyond its target; and over the near end of more than it can cover.
    const {from, to} = camera.groundInView(haze.far);
    const ahead = Math.min((from + to) / 2, from + reach);
    const x = camera.target.x + Math.sin(camera.heading) * ahead;
    const z = camera.target.z - Math.cos(camera.heading) * ahead;
    sun.target.position.set(x, 0, z);
    sun.position.set(
      x + reach * SUN_FROM.x,
      reach * day.sunHeight,
      z + reach * SUN_FROM.z,
    );
    const s = sun.shadow.camera;
    if (s.right !== reach) {
      s.left = s.bottom = -reach;
      s.right = s.top = reach;
      s.near = 1;
      s.far = reach * 4;
      s.updateProjectionMatrix();
    }
  };

  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();

  const ready = prepare();
  // Whoever waits for it is told; a view left before then has nobody waiting.
  ready.catch(() => undefined);

  const holds = (): Held => {
    const held: Held = {
      materials: new Set(),
      textures: new Set(),
      geometries: new Set(),
    };
    scene.traverse(thing => {
      const {geometry, material} = thing as Partial<THREE.Mesh>;
      if (geometry) held.geometries.add(geometry);
      for (const m of [material ?? []].flat()) {
        held.materials.add(m);
        for (const t of texturesOf(renderer, m)) held.textures.add(t);
      }
    });
    return held;
  };
  // The fog's end: the match is over, or the watching seat is out of it
  // (seesAll, protocol/seatMemory.ts), or a replay's watcher wants none.
  let over = false;
  const out = new Set<Owner>();
  let fogWanted = true;
  const settleFog = (): boolean =>
    fog.setOpen(over || out.has(viewer) || !fogWanted);
  /** How hard it snows, as the year last set it. */
  let snowfall = 0;
  /** Whether any weather has been heard of yet. */
  let weatherSeen = false;
  /** Show the season of this tick. True if the buildings show it too, and
   * must be updated. */
  const setYear = (at: number): boolean => {
    tick = at;
    landscape.setTime(tick);
    const look = yearLook(tick);
    ground.grass.value.set(...look.grass.colour, look.grass.amount);
    const seasonal = buildings.setTime(at);
    weather.setSnowfall(look.snowfall);
    roofSnow.value = look.roofSnow;
    ground.snow.value = look.groundSnow;
    snowfall = look.snowfall;
    // The light turns with the snow, so that snow is never lit warm: a
    // little of it while snow lingers into spring.
    winterness = Math.max(look.winterLight, look.groundSnow * 0.6);
    return seasonal;
  };
  /** Set while the view is released: the renderer is the next view's. */
  let handedOn = false;

  return {
    update(changes, msg) {
      if (msg?.explored) fog.remember(msg.explored);
      // A decided match hides nothing, and neither does being out of one:
      // the server then sends everything.
      if (msg) {
        over ||= msg.outcome.state === Match.over;
        for (const p of msg.players ?? []) if (!p.alive) out.add(p.id);
      }
      buildings.heardOf(msg?.events ?? []);
      const lifted = settleFog();
      const bridges = fords.version;
      const tiles = fords.refresh(changes.allTiles ? null : changes.tiles);
      if (fords.version !== bridges) landscape.setBridges(fords.bridges);
      ground.refresh(tiles);
      // The ground may have risen under a camera that is down by it.
      if (!tiles || tiles.length > 0) camera.apply();
      grass?.refresh(tiles, world.buildings);
      people.prints.refresh(tiles);
      people.refresh(tiles);
      // A new map, or the editor's brush: lay the reach on it again.
      if (tiles === null) {
        reachPaint.relay();
        marks.relay();
        showMarks();
        showReach();
      }
      landscape.refresh(tiles, world.buildings, msg ? gameMs : null);
      let seasonal = false;
      if (msg?.cargo) people.carrying(msg.cargo);
      if (msg?.heaps) heaps.set(msg.heaps);
      if (msg) {
        seasonal = setYear(msg.tick);
        if (msg.weather) weather.set(msg.weather);
        if (msg.weather) {
          rain.set(msg.weather);
          // Come upon in the rain, the ground is wet already.
          if (!weatherSeen) ground.wet.value = rain.raining;
          weatherSeen = true;
        }
      }
      if (
        changes.buildings ||
        seasonal ||
        lifted ||
        tiles === null ||
        tiles.length > 0
      ) {
        // A resync or a new map is a new picture of the world, not buildings
        // coming down in front of the viewer.
        buildings.update(world.buildings, tiles !== null && !msg?.fullMap);
        ground.setYards(yardsOf(world.buildings.values()));
        showMarks();
      }
    },
    frame(nowMs) {
      if (contextLost || !drawable) return false;
      // A capped screen draws oftener while the ground is under a finger.
      if (!frames.ready() || !pacer.due(nowMs, camera.gripped)) return false;
      if (!fitted) fit();
      const wall = Math.min(0.1, Math.max(0, (nowMs - last) / 1000));
      camera.step(wall);
      last = nowMs;
      const dt = wall * pace;
      gameMs += Math.min(100, Math.max(0, nowMs - gameLast)) * pace;
      gameLast = nowMs;
      camera.three.updateMatrixWorld();
      viewProjection.multiplyMatrices(
        camera.three.projectionMatrix,
        camera.three.matrixWorldInverse,
      );
      frustum.setFromProjectionMatrix(viewProjection);
      aimSun();
      setCloudTime(gameMs / 1000);
      setWindTime(gameMs / 1000);
      tickLook(nowMs);
      const gloom = weather.frame(
        gameMs,
        dt,
        camera.target.x,
        camera.target.z,
        camera.three,
        canvas.height,
      );
      sun.shadow.radius = edgeSpread(sun.shadow.camera, gloom);
      fog.uniforms.uGradeWarm.value = 1 - 0.9 * winterness;
      sun.color.lerpColors(dayLight.sun, winterSun, winterness);
      // Under rain's gloom the golden sun goes grey.
      sun.color.lerp(rainSun, 0.6 * gloom);
      sky.color.lerpColors(dayLight.sky, winterSky, winterness);
      sky.groundColor.lerpColors(dayLight.bounce, winterBounce, winterness);
      // The summer's strengths ease to winter's as winter comes.
      const sunDay =
        day.sunStrength + (WINTER_SUN_STRENGTH - day.sunStrength) * winterness;
      const skyDay =
        day.skyStrength + (WINTER_SKY_STRENGTH - day.skyStrength) * winterness;
      sun.intensity =
        sunDay * (1 - WINTER_SUN_DIM * winterness) * (1 - 0.55 * gloom);
      setShafts(
        sun,
        toSun.subVectors(sun.position, sun.target.position),
        gloom,
      );
      // Snow under any light comes out as it does at midwinter.
      snowLight(
        sun.color,
        sunDay * (1 - WINTER_SUN_DIM * winterness),
        sky.color,
        skyDay * (1 + WINTER_SKY_LIFT * winterness),
        1 - 0.9 * winterness,
        lightNow,
      );
      snowTint.value.copy(midwinterLight).divide(lightNow).multiply(SNOW_WHITE);
      sky.intensity =
        skyDay * (1 + WINTER_SKY_LIFT * winterness) * (1 - 0.2 * gloom);
      // Winter's haze is pale and cold and comes nearer.
      const haze = scene.fog as THREE.Fog;
      haze.color.lerpColors(dayHaze, winterHaze, winterness);
      (scene.background as THREE.Color).lerpColors(
        daySky,
        winterHaze,
        winterness * 0.6,
      );
      haze.near *= 1 - 0.35 * winterness;
      haze.far *= 1 - 0.3 * winterness;
      waterWinter.value = winterness;
      skyUniforms.uOvercast.value = gloom;

      if (nowMs - fogAt >= FOG_MS) {
        units.poll(nowMs);
        fog.update(units.latest, world.buildings.values());
        if (fog.on) fogAt = nowMs;
      }
      // The ground soaks up the rain over a minute, and dries slower.
      ground.wet.value += THREE.MathUtils.clamp(
        rain.raining - ground.wet.value,
        -dt / DRY_S,
        dt / SOAK_S,
      );
      ground.step(dt);
      const underfoot = {
        snow: ground.snow.value,
        snowfall,
        wet: ground.wet.value,
      };
      people.prints.setWeather(underfoot);
      effects.setWeather(underfoot);
      effects.time(gameMs);
      goods.begin();
      markers.begin(badgePixels(camera.distance), gameMs);
      people.heading = buildings.heading = camera.heading;
      people.frame(units, nowMs, frustum, goods, pace, gameMs);
      if (wildlife) {
        wildlife.step(dt, walkers);
        wildArt.frame(wildlife.animals, world.map, fog, frustum);
      }
      landscape.begin(gameMs, frustum);
      buildings.frame(gameMs, goods, markers, frustum);
      heaps.frame(goods);
      marks.waiting(buildings.waiting);
      landscape.frame(gameMs, frustum, camera.target.x, camera.target.z);
      grass?.frame(frustum, camera.three);
      rain.frame(gameMs, dt);
      // Dark under a typhoon as much as it covers the view (as last drawn).
      weather.setStormInView(rain.stormInView);
      goods.end();
      markers.end();
      renderer.info.reset();
      if (reflected && ground.waterInView(frustum)) {
        reflection.draw(
          renderer,
          scene,
          camera.three,
          camera.distance,
          fog.uniforms,
          unmirrored,
          !shadowed,
        );
      } else reflection.skip();
      if (occlusion) occlusion.render(scene, camera.three);
      else renderer.render(scene, camera.three);
      shadowed = true;
      frames.drawn();
      const next = renderScale?.drawn(nowMs);
      if (next != null) {
        // Taken up by the next picture: sized now, the screen would go
        // black until then, and a step down comes when pictures are late.
        ratio = next;
        fitted = false;
      }
      sharpen?.();
      sharpen = null;
      return true;
    },
    pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const hitBuilding = buildings.hit(aim(clientX, clientY));
      let at = groundAt(clientX, clientY);
      // A tall building's walls cover ground behind it.
      if (!at && hitBuilding.id < 0) return null;
      at ??= planeAt(clientX, clientY);
      const tileX = Math.floor(at.x);
      const tileY = Math.floor(at.y);
      if (!inBounds(tileX, tileY, world.map.size)) return null;
      const unitId = nearestPerson(
        people.drawn,
        camera.three,
        rect,
        clientX,
        clientY,
        PICK_RADIUS,
        hitBuilding.id >= 0 ? hitBuilding.distance : Infinity,
      );
      return {
        x: at.x,
        y: at.y,
        tileX,
        tileY,
        unitId,
        buildingId:
          hitBuilding.id >= 0
            ? hitBuilding.id
            : buildingOn(world, tileX, tileY),
      };
    },
    screenOf(unitId) {
      const unit = people.drawn.find(u => u.id === unitId);
      return unit ? toScreen(canvas.getBoundingClientRect(), unit) : null;
    },
    unitsInRect(x0, y0, x1, y1) {
      const rect = canvas.getBoundingClientRect();
      const out: number[] = [];
      for (const u of people.drawn) {
        const s = toScreen(rect, u);
        if (
          s.x >= Math.min(x0, x1) &&
          s.x <= Math.max(x0, x1) &&
          s.y >= Math.min(y0, y1) &&
          s.y <= Math.max(y0, y1)
        ) {
          out.push(u.id);
        }
      }
      return out;
    },
    setSelection(selection) {
      people.select(selection.unitIds);
      selectedId = selection.buildingId;
      showMarks();
    },
    setGhost(ghost: Ghost | null) {
      if (!ghost) {
        marks.placing(null);
        buildingArt.showGhost(null);
        return;
      }
      const side = buildingDef(ghost.building).size;
      const colour = ghost.ok ? GHOST_OK : GHOST_BAD;
      const x = ghost.x + side / 2;
      const z = ghost.y + side / 2;
      const place = {type: ghost.building, x: ghost.x, y: ghost.y};
      const {kit} = buildingArt;
      // On the floor it will be built on: a field's is the ground's mean.
      const floor = floorUnder(
        world.map,
        footprintOf(place),
        kit.isField(ghost.building),
      );
      const {turn, stage, jetty, pier} = buildings.preview({
        ...place,
        facing: ghost.facing,
        angle: ghost.angle,
      });
      const lifted = stage && {...stage, level: stage.level + 0.02};
      buildingArt.showGhost({
        model: kit.model(ghost.building),
        x: stage?.x ?? x,
        y: lifted?.level ?? floor + 0.02,
        z: stage?.z ?? z,
        turn,
        colour,
        pieces: lifted
          ? jettyPieces(kit, world.map, lifted, jetty)
          : pier
            ? pierPieces(kit, world.map, pier)
            : [],
      });
      marks.placing({
        x: ghost.x,
        y: ghost.y,
        side,
        angle: ghost.angle,
        ok: ghost.ok,
      });
    },
    setPlacing: building => ground.hold(building),
    setHover(buildingId) {
      hoveredId = buildingId;
      showMarks();
    },
    setReach(reach) {
      shownReach = reach;
      showReach();
    },
    setWorkMarks: tiles => workMarks.set(tiles),
    setDebugOverlay: next => overlay.set(next),
    setPace(next) {
      pace = next;
    },
    focusOn: (x, y) => camera.focusOn(x, y),
    heading: () => camera.heading,
    turn: steps => camera.turn(steps),
    faceStart: at => camera.faceStart(at),
    holdCamera: held => camera.hold(held),
    workBeat: id => people.workBeat(id),
    viewCorners() {
      // The minimap asks every frame, and the answer only changes when the
      // camera or the canvas does: the same view matrix and the same size
      // give the same four points, with no layout read to find the size.
      if (
        cornersOf !== null &&
        cornersSize === sizeVersion &&
        cornersView.equals(camera.three.matrixWorldInverse) &&
        cornersProjection.equals(camera.three.projectionMatrix)
      ) {
        return cornersOf;
      }
      const r = canvas.getBoundingClientRect();
      cornersSize = sizeVersion;
      cornersView.copy(camera.three.matrixWorldInverse);
      cornersProjection.copy(camera.three.projectionMatrix);
      cornersOf = [
        [r.left, r.top],
        [r.right, r.top],
        [r.right, r.bottom],
        [r.left, r.bottom],
      ].map(([x, y]) => planeAt(x!, y!));
      return cornersOf;
    },
    fog: () => fog.grids(),
    watch(seat, withFog) {
      viewer = seat;
      fogWanted = withFog;
      fog.watch(seat);
      buildings.watch(seat);
      heaps.watch(seat);
      people.watch(seat);
      settleFog();
      units.poll(performance.now());
      fog.update(units.latest, world.buildings.values());
      // What this seat has explored comes with the frame that follows
      // (`update`): draw the fog again before the next picture, not a fifth
      // of a second into it.
      fogAt = -Infinity;
      // The roster is that seat's by now: what the other was shown and this
      // one is not has not come down in front of the viewer.
      buildings.update(world.buildings, false);
      showMarks();
    },
    resize,
    dispose() {
      // Before the layers dispose their materials, which forgets what each
      // was compiled with.
      const {textures, geometries} = holds();
      canvas.removeEventListener('webglcontextlost', loseContext);
      canvas.removeEventListener('webglcontextrestored', restoreContext);
      camera.dispose();
      frames.dispose();
      buildings.dispose();
      people.dispose();
      effects.dispose();
      wildArt.dispose();
      // The art's materials are given back untaught, for whoever has them
      // next.
      goods.dispose();
      landscape.dispose();
      grass?.dispose();
      markers.dispose();
      overlay.dispose();
      weather.dispose();
      rain.dispose();
      reachPaint.dispose();
      workMarks.dispose();
      marks.dispose();
      reflection.dispose();
      fog.dispose();
      // Whatever the layers above left, the ground and the goods among it.
      scene.traverse(thing => {
        const {geometry, material} = thing as Partial<THREE.Mesh>;
        geometry?.dispose();
        for (const m of [material ?? []].flat()) {
          m.dispose();
        }
      });
      // Textures are often one per page, not per view (the grass, the wear
      // noise, the atlas): three.js hangs a listener on each that reaches
      // this renderer, so left alone, the first match's context stays
      // reachable for the life of the page.
      for (const texture of textures) texture.dispose();
      // Likewise the art kit's shapes, shared by every match of the page.
      for (const geometry of geometries) geometry.dispose();
      occlusion?.dispose();
      sun.shadow.dispose();
      if (handedOn) return;
      renderer.dispose();
      // Give the context back now, not whenever the collector gets to the
      // canvas: five matches in a row otherwise hold five contexts and all
      // that is uploaded to them.
      renderer.forceContextLoss();
    },
    stats: () => ({
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      people: people.count,
      distance: camera.distance,
      ready: drawable,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      programNames: (renderer.info.programs ?? []).map(
        p => `${p.id}:${p.cacheKey.slice(0, 200)}`,
      ),
    }),
    setDistance: d => camera.setDistance(d),
    lean: (x, y) => camera.lean(x, y),
    setYear(at) {
      if (setYear(at)) buildings.update(world.buildings);
    },
    carrying: loads => people.carrying(loads),
    ready,
    renderer,
    holds,
    compile: async () => {
      await compileAsync(renderer, scene, camera.three);
    },
    release(next) {
      // A dispose is heard by every renderer that uploaded the thing, so what
      // the next view draws with too is spared it here: the layers below
      // dispose of the art kit's shared shapes as their own. Spared by
      // shadowing each one's dispose for the length of the call.
      const {materials, textures, geometries} = next.holds();
      const spared = [...materials, ...textures, ...geometries];
      for (const thing of spared) thing.dispose = () => {};
      handedOn = true;
      try {
        this.dispose();
      } finally {
        for (const thing of spared) Reflect.deleteProperty(thing, 'dispose');
      }
    },
  };
}
