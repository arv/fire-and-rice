/**
 * The world view (viewApi.ts is the contract), in stand-in shapes. This file
 * puts the layers together and answers what is under the pointer.
 */
import * as THREE from 'three';
import type {BuildingSnap} from '../protocol/messages.ts';
import {inBounds, tileIdx} from '../shared/grid.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {doorTile, footprintOf, isTurned} from '../sim/footprint.ts';
import * as BuildingTypeIds from '../sim/ids/buildingTypeIdEnum.ts';
import * as Match from '../sim/ids/matchStateEnum.ts';
import type {EntityId, Owner} from '../sim/ids/types.ts';
import {ART_STEPS, loadGameArt, watchArtProgress} from './art/gameArt.ts';
import {jettyPieces, pierPieces} from './art/jettyPieces.ts';
import type {LandscapeLayer} from './art/landscapeLayer.ts';
import {roofSnow, SNOW_WHITE, snowTint} from './art/seasonShader.ts';
import {waterWinter} from './art/water.ts';
import {Buildings, floorUnder} from './buildings.ts';
import {Camera} from './camera.ts';
import {setCloudTime} from './cloudShade.ts';
import {OverlayLayer} from './debugOverlay.ts';
import {Fog} from './fog.ts';
import {batteryFramePacer} from './framePacer.ts';
import {FramesInFlight} from './framesInFlight.ts';
import {box, merge} from './geometry.ts';
import {GoodsLayer} from './goodsLayer.ts';
import {GrassField} from './grassField.ts';
import {Ground} from './ground.ts';
import {heightAt, rayGround} from './heights.ts';
import {Markers} from './markers.ts';
import {Nodes} from './nodes.ts';
import {
  EVENING,
  GHOST_BAD,
  GHOST_OK,
  GROUND_BOUNCE,
  HAZE,
  SKY,
  SKY_LIGHT,
  SKY_STRENGTH,
  SUN_HEIGHT,
  SUN_LIGHT,
  SUN_STRENGTH,
} from './palette.ts';
import {
  WINTER_BOUNCE,
  WINTER_HAZE,
  WINTER_SKY,
  WINTER_SKY_LIFT,
  WINTER_SUN,
  WINTER_SUN_DIM,
} from './palette.ts';
import type {Yard} from './pathPaint.ts';
import {People} from './people.ts';
import {nearestPerson} from './picking.ts';
import {angleTurn} from './piles.ts';
import {RainFall} from './rainFall.ts';
import {ReachLayer} from './reachLayer.ts';
import {yearLook} from './seasonLook.ts';
import type {Mark} from './selectionLayer.ts';
import {SelectionLayer} from './selectionLayer.ts';
import {tickLook} from './selectionLook.ts';
import {startMark} from './startMark.ts';
import type {Ghost, MatchView, MatchViewInit, ViewReach} from './viewApi.ts';
import {WeatherLayer} from './weatherLayer.ts';
import {setWindTime} from './wind.ts';
import {WorkMarks} from './workMarks.ts';

/** How near, in screen pixels, a click must be to take a unit. */
const PICK_RADIUS = 14;
/** How often the fog is worked out again. */
const FOG_MS = 200;
const SHADOW_MAP = 1024;
const SHADOW_BLUR = 2.5;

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
  /** Whether the art is drawn, still coming, or not to be had. */
  art: 'on' | 'loading' | 'none';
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
  /** Settles once the art is in, its shaders compiled and the first
   * frames can be drawn without a stall; where there is no art, at once.
   * Never rejects. */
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

function outline(colour: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    merge([
      box(0xffffff, 1.04, 0.04, 0.05, 0, 0, -0.5),
      box(0xffffff, 1.04, 0.04, 0.05, 0, 0, 0.5),
      box(0xffffff, 0.05, 0.04, 1, -0.5, 0, 0),
      box(0xffffff, 0.05, 0.04, 1, 0.5, 0, 0),
    ]),
    // A signal, not a thing in the scene: its colour is not graded.
    new THREE.MeshBasicMaterial({color: colour, toneMapped: false}),
  );
  mesh.visible = false;
  return mesh;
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
function markOf(b: BuildingSnap): Mark {
  const turn = isTurned(b.angle) ? angleTurn(b.angle) : 0;
  return {...footprintOf(b), turn};
}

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

/** `given` is the renderer of an earlier view on `init.canvas`, handed over
 * with the programs and uploads that view made (app/warmStart.ts). */
export function createMatchView(
  init: MatchViewInit,
  given?: THREE.WebGLRenderer,
): WorldView {
  const {canvas, world, units} = init;
  let {viewer} = init;
  // On a dense screen, edges go unsmoothed: at 5K the smoothing cost more than
  // it showed (Erik's choice). On any other the steps are twice as big.
  const renderer =
    given ??
    new THREE.WebGLRenderer({
      canvas,
      antialias: window.devicePixelRatio < 2,
    });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
  sun.shadow.bias = -0.0005;
  // How wide the shadow's edge is blurred, in shadow-map texels
  // (shadowEdges.ts takes four reads round it).
  sun.shadow.radius = SHADOW_BLUR;
  sun.shadow.normalBias = 0.03;
  const sky = new THREE.HemisphereLight(
    day.skyLight,
    day.bounce,
    day.skyStrength,
  );
  scene.add(sky, sun, sun.target);
  // The light at midwinter: paler and cooler, so that snow comes out white.
  const winterSun = new THREE.Color(WINTER_SUN);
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
    SUN_STRENGTH * (1 - WINTER_SUN_DIM),
    winterSky,
    SKY_STRENGTH * (1 + WINTER_SKY_LIFT),
    0.1,
    new THREE.Vector3(),
  );
  const lightNow = new THREE.Vector3();

  const camera = new Camera(
    canvas,
    world.map,
    init.wholeMapZoom ?? false,
    init.backdrop,
  );
  const fog = new Fog(world.map.size, viewer, init.explored, init.seats);
  const ground = new Ground(world.map, fog);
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
        );
  const nodes = new Nodes(world.map, fog);
  const buildings = new Buildings(world.map, fog, viewer);
  const goods = new GoodsLayer(fog);
  const people = new People(
    world.map,
    fog,
    viewer,
    () => buildings.decks(),
    () => buildings.piers(),
  );
  people.useFields(buildings.fields);
  people.usePosts(buildings.posts);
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
  const ghostBox = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  const ghostBase = outline(GHOST_OK);
  const ghostDoor = outline(GHOST_OK);
  ghostBox.visible = false;
  let selectedId: EntityId = -1;
  /** The art's resources, growth, water and smoke, once it is there. */
  let landscape: LandscapeLayer | null = null;
  /** The sim's tick as last heard. */
  let tick = 0;

  scene.add(
    ground.group,
    ...(grass ? [grass.group] : []),
    nodes.group,
    buildings.group,
    goods.group,
    people.group,
    overlay.group,
    weather.group,
    rain.group,
    reachPaint.group,
    workMarks.group,
    marks.group,
    markers.mesh,
    ghostBox,
    ghostBase,
    ghostDoor,
  );

  const mark = (name: string): void => {
    if (!init.backdrop) startMark(name);
  };
  // The stand-ins are drawn until the art is ready, which in a dev server
  // with the private folder is a second or so, once for the page.
  let artState: ViewStats['art'] = 'loading';
  let disposed = false;
  /** Asks for the art's whole pictures, once, after the first frame with it. */
  let sharpen: (() => void) | null = null;
  // The art's own steps, then the shaders of the three layers.
  const STEPS = ART_STEPS + 3;
  const progress = (done: number): void => init.onProgress?.(done, STEPS);
  const takeArt = async (): Promise<void> => {
    const unwatch = watchArtProgress(progress);
    const art = await loadGameArt().finally(unwatch);
    if (!art || disposed) {
      artState = 'none';
      return;
    }
    // A match may need any design; the village behind the menu only those
    // that came first.
    if (!init.backdrop) await art.complete;
    if (disposed) {
      artState = 'none';
      return;
    }
    mark('view-art-in');
    const built = art.buildingLayer(fog);
    const walking = art.peopleLayer(fog);
    // Made now, before the shaders are compiled: it reads the map as it
    // stands, and is told of every change from here on.
    const grown = art.landscape
      ? art.landscapeLayer(fog, world.map, world.buildings, tick)
      : null;
    landscape = grown;
    // The three layers' shaders compile together, so that the driver works on
    // them side by side (KHR_parallel_shader_compile), and a first frame with
    // the art does not stall.
    const compiled = (group: THREE.Object3D, name: string): Promise<void> =>
      renderer.compileAsync(group, camera.three, scene).then(() => {
        mark(name);
      });
    await Promise.all([
      compiled(built.group, 'compile-buildings'),
      compiled(walking.group, 'compile-people'),
      ...(grown ? [compiled(grown.group, 'compile-landscape')] : []),
      art.ready,
    ]);
    progress(ART_STEPS + 3);
    if (disposed) {
      built.dispose();
      walking.dispose();
      return;
    }
    // The goods first: the buildings lay their piles out by them.
    goods.useArt(art.goods(fog));
    buildings.useArt(built, good => goods.pile(good));
    people.useArt(walking);
    if (grown) {
      nodes.group.visible = false;
      ground.useWater(grown.water.material);
      buildings.useSmoke(grown.smoke, grown.fire);
      scene.add(grown.group);
    }
    showMarks();
    progress(STEPS);
    artState = 'on';
    mark('art-on');
    // Once a picture is drawn: until then there are only the small ones.
    sharpen = () => {
      void art.sharpen(renderer).catch((error: unknown) => {
        console.warn('The art stays soft:', error);
      });
    };
  };

  const frames = new FramesInFlight(
    renderer.getContext() as WebGL2RenderingContext,
  );
  const pacer = batteryFramePacer();
  let last = performance.now();
  /** How fast the game runs: 0 paused, 1 normal, 2 and 4 faster. */
  let pace = 1;
  /** The animation clock of all that the sim drives. It stands still while
   * the game is paused and runs fast when it is. Camera, fog polling and
   * the snapshot blend stay on wall time. */
  let gameMs = last;
  let gameLast = last;
  let fogAt = -Infinity;

  const resize = (): void => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    markers.resize(canvas.clientWidth, canvas.clientHeight);
    camera.resize();
  };
  resize();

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
    frames.forget();
    init.onContextLoss?.(true);
  };
  const restoreContext = (): void => {
    // three's own listener ran first (it was added in its constructor).
    ground.reupload();
    frames.forget();
    resize();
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
    const {x, z} = camera.target;
    sun.target.position.set(x, 0, z);
    sun.position.set(x - reach * 0.8, reach * day.sunHeight, z + reach * 0.55);
    // Haze from a little past the middle of the view outward.
    const haze = scene.fog as THREE.Fog;
    haze.near = camera.distance * 1.0;
    haze.far = camera.distance * 3.4;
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

  const ready = takeArt().catch((error: unknown) => {
    artState = 'none';
    console.error('The art could not be drawn:', error);
  });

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
  // The fog's end: the match is over, or the watching seat is out of it (the
  // server's seesAll, server/src/sync.ts), or a replay's watcher wants none.
  let over = false;
  const out = new Set<Owner>();
  let fogWanted = true;
  const settleFog = (): boolean =>
    fog.setOpen(over || out.has(viewer) || !fogWanted);
  /** Show the season of this tick. True if the buildings show it too, and
   * must be updated. */
  const setYear = (at: number): boolean => {
    tick = at;
    landscape?.setTime(tick);
    const look = yearLook(tick);
    ground.grass.value.set(...look.grass.colour, look.grass.amount);
    const seasonal = buildings.setTime(at);
    weather.setSnowfall(look.snowfall);
    roofSnow.value = look.roofSnow;
    ground.snow.value = look.groundSnow;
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
      const lifted = settleFog();
      const tiles = changes.allTiles ? null : changes.tiles;
      ground.refresh(tiles);
      grass?.refresh(tiles, world.buildings);
      people.prints.refresh(tiles);
      // A new map, or the editor's brush: lay the reach on it again.
      if (tiles === null) {
        reachPaint.relay();
        marks.relay();
        showMarks();
        showReach();
      }
      nodes.refresh(tiles);
      landscape?.refresh(tiles, world.buildings, msg ? gameMs : null);
      let seasonal = false;
      if (msg?.cargo) people.carrying(msg.cargo);
      if (msg) {
        seasonal = setYear(msg.tick);
        if (msg.weather) weather.set(msg.weather);
        if (msg.weather) rain.set(msg.weather);
      }
      if (
        changes.buildings ||
        seasonal ||
        lifted ||
        tiles === null ||
        tiles.length > 0
      ) {
        buildings.update(world.buildings);
        ground.setYards(yardsOf(world.buildings.values()));
        showMarks();
      }
    },
    frame(nowMs) {
      if (contextLost) return false;
      if (!frames.ready() || !pacer.due(nowMs)) return false;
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
      fog.uniforms.uGradeWarm.value = 1 - 0.9 * winterness;
      sun.color.lerpColors(dayLight.sun, winterSun, winterness);
      sky.color.lerpColors(dayLight.sky, winterSky, winterness);
      sky.groundColor.lerpColors(dayLight.bounce, winterBounce, winterness);
      sun.intensity =
        day.sunStrength *
        (1 - WINTER_SUN_DIM * winterness) *
        (1 - 0.55 * gloom);
      // Snow under any light comes out as it does at midwinter.
      snowLight(
        sun.color,
        day.sunStrength * (1 - WINTER_SUN_DIM * winterness),
        sky.color,
        day.skyStrength * (1 + WINTER_SKY_LIFT * winterness),
        1 - 0.9 * winterness,
        lightNow,
      );
      snowTint.value.copy(midwinterLight).divide(lightNow).multiply(SNOW_WHITE);
      sky.intensity =
        day.skyStrength *
        (1 + WINTER_SKY_LIFT * winterness) *
        (1 - 0.2 * gloom);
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

      if (nowMs - fogAt >= FOG_MS) {
        units.poll(nowMs);
        fog.update(units.latest, world.buildings.values());
        if (fog.on) fogAt = nowMs;
      }
      goods.begin();
      markers.begin(badgePixels(camera.distance), gameMs);
      people.frame(units, nowMs, frustum, goods, pace, gameMs);
      landscape?.begin(gameMs, frustum);
      buildings.frame(gameMs, goods, markers, frustum);
      landscape?.frame(gameMs, frustum, camera.target.x, camera.target.z);
      grass?.frame(frustum);
      rain.frame(gameMs, dt);
      // Dark under a typhoon as much as it covers the view (as last drawn).
      weather.setStormInView(rain.stormInView);
      goods.end();
      markers.end();
      renderer.render(scene, camera.three);
      frames.drawn();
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
      const {map} = world;
      if (!inBounds(tileX, tileY, map.size)) return null;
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
            : map.buildingAt[tileIdx(tileX, tileY, map.size)]!,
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
      const art = buildings.art;
      ghostBox.visible = ghost !== null && !art;
      ghostBase.visible = ghost !== null;
      ghostDoor.visible = ghost !== null;
      if (!ghost) {
        art?.showGhost(null);
        return;
      }
      const side = buildingDef(ghost.building).size;
      const colour = ghost.ok ? GHOST_OK : GHOST_BAD;
      const x = ghost.x + side / 2;
      const z = ghost.y + side / 2;
      const place = {type: ghost.building, x: ghost.x, y: ghost.y};
      const floor = floorUnder(world.map, footprintOf(place), art !== null);
      if (art) {
        const {turn, stage, jetty, pier} = buildings.preview({
          ...place,
          facing: ghost.facing,
          angle: ghost.angle,
        });
        const lifted = stage && {...stage, level: stage.level + 0.02};
        art.showGhost({
          model: art.kit.model(ghost.building),
          x: stage?.x ?? x,
          y: lifted?.level ?? floor + 0.02,
          z: stage?.z ?? z,
          turn,
          colour,
          pieces: lifted
            ? jettyPieces(art.kit, world.map, lifted, jetty)
            : pier
              ? pierPieces(art.kit, world.map, pier)
              : [],
        });
      }
      ghostBox.scale.set(side * 0.9, 0.6, side * 0.9);
      ghostBox.position.set(x, floor + 0.3, z);
      ghostBox.rotation.y = angleTurn(ghost.angle);
      (ghostBox.material as THREE.MeshLambertMaterial).color.set(colour);
      ghostBase.scale.set(side, 2, side);
      ghostBase.position.set(x, floor + 0.05, z);
      ghostBase.rotation.y = angleTurn(ghost.angle);
      const door = doorTile(footprintOf(place), ghost.facing);
      const dx = door.x + 0.5;
      const dz = door.y + 0.5;
      ghostDoor.scale.set(0.7, 2, 0.7);
      ghostDoor.position.set(dx, heightAt(world.map, dx, dz) + 0.05, dz);
      for (const mesh of [ghostBase, ghostDoor]) {
        (mesh.material as THREE.MeshBasicMaterial).color.set(colour);
      }
    },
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
    viewCorners() {
      const r = canvas.getBoundingClientRect();
      return [
        [r.left, r.top],
        [r.right, r.top],
        [r.right, r.bottom],
        [r.left, r.bottom],
      ].map(([x, y]) => planeAt(x!, y!));
    },
    fog: () => fog.grids(),
    watch(seat, withFog) {
      viewer = seat;
      fogWanted = withFog;
      fog.watch(seat);
      buildings.watch(seat);
      people.watch(seat);
      settleFog();
      units.poll(performance.now());
      fog.update(units.latest, world.buildings.values());
      buildings.update(world.buildings);
      showMarks();
    },
    resize,
    dispose() {
      disposed = true;
      // Before the layers dispose their materials, which forgets what each
      // was compiled with.
      const {textures, geometries} = holds();
      canvas.removeEventListener('webglcontextlost', loseContext);
      canvas.removeEventListener('webglcontextrestored', restoreContext);
      camera.dispose();
      frames.dispose();
      buildings.dispose();
      people.dispose();
      goods.dispose();
      landscape?.dispose();
      grass?.dispose();
      markers.dispose();
      overlay.dispose();
      weather.dispose();
      rain.dispose();
      reachPaint.dispose();
      workMarks.dispose();
      marks.dispose();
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
      art: artState,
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
    ready,
    renderer,
    holds,
    compile: async () => {
      await renderer.compileAsync(scene, camera.three);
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
