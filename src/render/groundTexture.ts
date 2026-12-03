/**
 * The painted ground, brought over from the `japan` branch: a carpet of grass
 * blades and a bed of rough earth, painted when first wanted and laid as
 * detail over the terrain's own colours, so the paint carries the stroke work
 * and the map still says what is where. Trails are painted into the
 * same ground, from pathPaint.ts's picture of where they lie.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {SNOW_ALBEDO, SNOW_UNIFORM, snowTint} from './art/seasonShader.ts';
import {meadowTexture, MEADOW_RANGE} from './meadow.ts';
import {Painting, pick, random, rgb} from './paintKit.ts';
import {
  SOIL,
  SOIL_PATCH,
  TRAIL,
  TRAIL_DUSTY,
  TRAIL_TRODDEN,
  TRAMPLED,
} from './palette.ts';
import {SNOW_BANKS, WEAR_SPAN, wearTexture} from './wearNoise.ts';

const GROUND_PIXELS = 1024;
const STONE_PIXELS = 512;
/** Tiles one repeat of each painting covers. */
const GRASS_SPAN = 6;
const SOIL_SPAN = 5;
const STONE_SPAN = 9;

function paintGrass(): Painting {
  const next = random(0x9a55);
  const size = GROUND_PIXELS;
  const art = new Painting(size, {base: rgb(0x3d5624), wraps: true});
  const at = (): [number, number] => [next() * size, next() * size];
  // Broad unevenness under the blades.
  for (let i = 0; i < 170; i++) {
    const dark = next() < 0.55;
    art.blot(...at(), 24 + next() * 80, rgb(dark ? 0x1f3014 : 0x5c742a), 0.34);
  }
  const roots = [0x1a290f, 0x263a16, 0x31481a].map(rgb);
  const tips = [0x57752a, 0x66852e, 0x7c963a, 0x4a6a28].map(rgb);
  const dry = rgb(0x948a44);
  const blade = (x: number, y: number, long: number, lean: number): void => {
    art.blade(
      x,
      y,
      x + Math.sin(lean) * long,
      y + Math.cos(lean) * long,
      2.4 + next() * 1.4,
      0.6,
      pick(next, roots),
      next() < 0.035 ? dry : pick(next, tips),
      0.95,
      (next() - 0.5) * long * 0.4,
    );
  };
  for (let i = 0; i < 17000; i++) {
    blade(...at(), 9 + next() * 15, (next() - 0.5) * 2.2);
  }
  // Tussocks: a knot of longer blades over its own shadow.
  for (let i = 0; i < 380; i++) {
    const [x, y] = at();
    art.blot(x, y - 3, 12 + next() * 12, rgb(0x0f1a08), 0.5);
    const lean = (next() - 0.5) * 0.9;
    const blades = 7 + ((next() * 8) | 0);
    for (let k = 0; k < blades; k++) {
      blade(
        x + (next() - 0.5) * 14,
        y + (next() - 0.5) * 6,
        18 + next() * 22,
        lean + (next() - 0.5) * 1.5,
      );
    }
  }
  for (let i = 0; i < 1400; i++) {
    const light = next() < 0.4;
    art.disc(
      ...at(),
      1 + next(),
      1 + next(),
      rgb(light ? 0x97a94c : 0x101c08),
      0.8,
    );
  }
  return art;
}

function paintSoil(): Painting {
  const next = random(0x5011);
  const size = GROUND_PIXELS;
  const art = new Painting(size, {base: rgb(0x5c4527), wraps: true});
  const at = (): [number, number] => [next() * size, next() * size];
  for (let i = 0; i < 900; i++) {
    const tone = pick(next, [0x3a2915, 0x453118, 0x785a34, 0x6b4d2a].map(rgb));
    art.blot(...at(), 6 + next() ** 2 * 70, tone, 0.45);
  }
  // Cracks that wander a little way and give up.
  for (let i = 0; i < 90; i++) {
    let [x, y] = at();
    let heading = next() * Math.PI * 2;
    for (let k = 0; k < 7; k++) {
      heading += (next() - 0.5) * 1.3;
      const nx = x + Math.cos(heading) * 16;
      const ny = y + Math.sin(heading) * 16;
      art.blade(
        x,
        y,
        nx,
        ny,
        2.2 - k * 0.25,
        1.9 - k * 0.25,
        rgb(0x241709),
        rgb(0x241709),
        0.65,
      );
      x = nx;
      y = ny;
    }
  }
  for (let i = 0; i < 7000; i++) {
    const tone = pick(next, [0x2a1d0e, 0x7a5f3b, 0x4a3820, 0x82694a].map(rgb));
    art.disc(...at(), 1 + next() * 1.6, 1 + next() * 1.4, tone, 0.8);
  }
  // Stones, each throwing a shadow and catching the light on top.
  for (let i = 0; i < 360; i++) {
    const [x, y] = at();
    const r = 2.5 + next() ** 3 * 10;
    const stone = pick(next, [0x6c5e47, 0x57492f, 0x77674a, 0x493c28].map(rgb));
    art.disc(
      x + r * 0.35,
      y - r * 0.45,
      r * 1.15,
      r * 0.85,
      rgb(0x1c1308),
      0.6,
    );
    art.disc(x, y, r, r * 0.74, stone);
    art.disc(
      x - r * 0.25,
      y + r * 0.22,
      r * 0.55,
      r * 0.34,
      rgb(0x8e7b58),
      0.55,
    );
  }
  // Dead grass lying on it.
  for (let i = 0; i < 1500; i++) {
    const [x, y] = at();
    const lean = (next() - 0.5) * 3;
    const long = 7 + next() * 16;
    art.blade(
      x,
      y,
      x + Math.sin(lean) * long,
      y + Math.cos(lean) * long,
      1.7,
      0.5,
      rgb(0x6a5a28),
      pick(next, [0xa58e48, 0x877838, 0x54682a].map(rgb)),
      0.85,
    );
  }
  return art;
}

function paintStone(): Painting {
  const next = random(0x570e);
  const size = STONE_PIXELS;
  const art = new Painting(size, {base: rgb(0x77766a), wraps: true});
  const at = (): [number, number] => [next() * size, next() * size];
  for (let i = 0; i < 420; i++) {
    const tone = pick(next, [0x45453c, 0x56554a, 0x98968a, 0x847d68].map(rgb));
    art.blot(...at(), 5 + next() ** 2 * 54, tone, 0.55);
  }
  // Weathered unevenness, small and large; no cracks, which on a hillside
  // read as twigs lying on it.
  for (let i = 0; i < 700; i++) {
    const tone = pick(next, [0x6a695d, 0x8c8a7c, 0x5a594d].map(rgb));
    art.blot(...at(), 3 + next() ** 2 * 22, tone, 0.35);
  }
  // Broad, soft variation: pale and dark weathering over a wide reach.
  for (let i = 0; i < 160; i++) {
    const tone = pick(next, [0x62615a, 0xa4a295, 0x77766a].map(rgb));
    art.blot(...at(), 30 + next() * 70, tone, 0.4);
  }
  // A few fine specks, gathered in clusters rather than strewn evenly.
  for (let i = 0; i < 26; i++) {
    const [cx, cy] = at();
    for (let k = 0; k < 14; k++) {
      const tone = pick(next, [0x4a4a42, 0xb8b6a8].map(rgb));
      art.disc(
        cx + (next() - 0.5) * 40,
        cy + (next() - 0.5) * 40,
        0.8 + next() * 1.2,
        0.8 + next() * 1.0,
        tone,
        0.4,
      );
    }
  }
  return art;
}

let grass: THREE.DataTexture | null = null;
let slab: THREE.DataTexture | null = null;
let earth: THREE.DataTexture | null = null;

const grassDetail = (): THREE.DataTexture => (grass ??= paintGrass().detail());
const stoneDetail = (): THREE.DataTexture => (slab ??= paintStone().detail());
const soilDetail = (): THREE.DataTexture => (earth ??= paintSoil().detail());

/** Paints the ground's pictures now, which are made once and kept, so that
 * the first match does not wait for the paint: the menu does it while idle,
 * and a match started in a hurry while its world is being made. */
export function warmGroundTextures(): void {
  grassDetail();
  stoneDetail();
  soilDetail();
  wearTexture();
}

/**
 * The terrain's material. Each vertex brings its color and, in `aGround`,
 * how bare it is (x: which painting shows) and how much of a natural patch
 * of earth it is (y: which also turns the color to soil). The paint's own
 * strokes ragged both edges, so blades stand up out of the dirt. `paths` is
 * the picture of the trails, `mapSize` tiles to a side.
 */
export function groundMaterial(
  snow: THREE.IUniform<number>,
  paths: THREE.Texture,
  map: MapSnapshot,
  /** The year's tint of the grass: linear colour and how far it takes
   * (seasonLook.ts). */
  season: THREE.IUniform<THREE.Vector4>,
): THREE.MeshLambertMaterial {
  const mapSize = map.size;
  const material = new THREE.MeshLambertMaterial({vertexColors: true});
  const uniforms = {
    uGrass: {value: grassDetail()},
    uSoil: {value: soilDetail()},
    uSlab: {value: stoneDetail()},
    uEarth: {value: new THREE.Color(SOIL)},
    uPatch: {value: new THREE.Color(SOIL_PATCH)},
    uSnow: snow,
    uSnowTint: snowTint,
    uGrassSeason: season,
    uPaths: {value: paths},
    uMapSize: {value: mapSize},
    uTrail: {value: new THREE.Color(TRAIL)},
    uTrodden: {value: new THREE.Color(TRAIL_TRODDEN)},
    uDusty: {value: new THREE.Color(TRAIL_DUSTY)},
    uTrampled: {value: new THREE.Color(TRAMPLED)},
    uWear: {value: wearTexture()},
    uMeadow: {value: meadowTexture(map)},
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aGround;\nvarying vec4 vGround;\nvarying vec2 vGroundAt;\nvarying float vGroundY;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvGround = aGround;\nvGroundAt = (modelMatrix * vec4(transformed, 1.0)).xz;\nvGroundY = (modelMatrix * vec4(transformed, 1.0)).y;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform sampler2D uGrass;\nuniform sampler2D uSoil;\nuniform sampler2D uSlab;\nuniform vec3 uEarth;\nuniform vec3 uPatch;\nuniform float uSnow;\nuniform vec4 uGrassSeason;\nuniform sampler2D uPaths;\nuniform float uMapSize;\nuniform vec3 uTrail;\nuniform vec3 uTrodden;\nuniform vec3 uDusty;\nuniform vec3 uTrampled;\nuniform sampler2D uWear;\nvarying vec4 vGround;\nvarying vec2 vGroundAt;\nvarying float vGroundY;\nuniform sampler2D uMeadow;\n${SNOW_UNIFORM}${SNOW_BANKS}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        float groundBump = 0.0;
        {
          vec2 at = vGroundAt;
          vec2 turned = mat2(0.809, -0.588, 0.588, 0.809) * at;
          vec3 blades = texture2D(uGrass, at / ${GRASS_SPAN.toFixed(1)}).rgb * 2.0;
          // Read again, larger and turned, so the repeat never shows.
          vec3 sweep = texture2D(uGrass, turned / 19.0).rgb * 2.0;
          vec3 crumbs = texture2D(uSoil, at / ${SOIL_SPAN.toFixed(1)}).rgb * 2.0;
          vec3 drifts = texture2D(uSoil, turned / 14.0).rgb * 2.0;
          float tip = dot(blades, vec3(0.333)) - 1.0;
          float rough = dot(drifts, vec3(0.333)) - 1.0;
          float ragged = rough * 0.45 - tip * 0.30;
          vec4 pv = texture2D(uPaths, at / uMapSize);
          // The meadow's broad patches, and where it has worn through to earth.
          vec4 meadow = texture2D(uMeadow, at / uMapSize);
          // An earth patch's edge is bitten at three sizes: broad bays, the
          // dirt's own lumps and the grass's blades.
          float bays = dot(texture2D(uSoil, turned / 37.0).rgb * 2.0, vec3(0.333)) - 1.0;
          float lumps = dot(crumbs, vec3(0.333)) - 1.0;
          float soilEdge = ragged + bays * 0.55 + lumps * 0.4;
          vec3 meadowTint = mix(vec3(1.0), meadow.rgb * ${MEADOW_RANGE.toFixed(1)}, vGround.z);
          float patchOfEarth = smoothstep(0.3, 0.7, meadow.a + soilEdge) * smoothstep(0.03, 0.3, meadow.a);
          // It thins out toward a trail, so that grass lies between the two.
          patchOfEarth *= 1.0 - smoothstep(0.0, 0.45, pv.r * 0.5);
          float bare = max(smoothstep(0.30, 0.70, vGround.x + ragged * 0.7), patchOfEarth);
          vec3 turf = blades * mix(vec3(1.0), sweep, 0.55);
          vec3 dirt = crumbs * mix(vec3(1.0), drifts, 0.45);
          // Where the ground is rock the bare part is stone: split and
          // pale, laid by world position at two sizes so it never repeats.
          vec3 slab = texture2D(uSlab, at / ${STONE_SPAN.toFixed(1)}).rgb * 2.0
            * mix(vec3(1.0), texture2D(uSlab, turned / 23.0).rgb * 2.0, 0.5);
          slab = mix(vec3(dot(slab, vec3(0.333))), slab, 0.7);
          dirt = mix(dirt, slab, smoothstep(0.25, 0.6, vGround.w + ragged * 0.3 * (1.0 - smoothstep(0.7, 1.0, vGround.w))));
          diffuseColor.rgb *= mix(vColor.rgb * meadowTint, uPatch, patchOfEarth) * mix(turf, dirt, bare);
          // Noise that roughs the paths up. Clumps and crumbs shift their
          // edges; the broad stretches color them.
          vec3 near = texture2D(uWear, at / ${WEAR_SPAN.toFixed(1)}).rgb - 0.5;
          vec3 broad = texture2D(uWear, turned / ${(WEAR_SPAN * 1.9).toFixed(1)}).rgb - 0.5;
          float jag = near.r + near.b * 0.55;
          // A worn trail. The picture's cover fades out slowly, and the noise
          // pushes that fade in and out, hardly at all down the middle, so
          // that the edge breaks into bites and crumbs but the track holds.
          float loose = min(pv.r * 5.0, 1.0) * (1.0 - pv.r * pv.r * 0.75);
          float field = pv.r + (jag * 0.85 - max(tip, 0.0) * 0.45) * loose;
          float worn = smoothstep(0.24, 0.82, field);
          // Grass that has taken root again inside it, in clumps with blades.
          float tuft = smoothstep(0.08, 0.26, broad.r + near.r * 0.45)
            * smoothstep(-0.12, 0.30, tip) * (1.0 - smoothstep(0.93, 1.0, pv.r) * 0.45);
          worn *= 1.0 - tuft * 0.76;
          // Beside it the grass is trodden thin and yellow, further out than
          // the bare earth and in patches.
          float trodden = smoothstep(0.0, 0.55, pv.r + (near.g + near.r * 0.6) * min(pv.r * 6.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uTrampled * turf, trodden * 0.55 * (1.0 - worn));
          // The grain is the soil's, without its color, and held down so that
          // its stones do not show as pale spots.
          float grain = mix(1.0, clamp(dot(dirt, vec3(0.333)), 0.5, 1.2), 0.6);
          grain *= 1.0 + near.b * 0.22;
          // Its color wanders: darker and damp here, dry and pale there, and
          // darker where it is walked most.
          vec3 trail = mix(uTrail, uTrodden, clamp(worn * worn * 0.35 + broad.g * 1.3, 0.0, 1.0));
          trail = mix(trail, uDusty, smoothstep(0.05, 0.38, -broad.g + near.g * 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, trail * grain, worn * (0.86 + near.g * 0.16));
          // Beneath and round a building: earth packed hard, ragged at its
          // edge, the grass trodden thin beyond it, and the foot of the
          // walls in shade.
          float yardField = pv.b + (jag * 0.9 - max(tip, 0.0) * 0.45) * min(pv.b * 4.0, 1.0) * (1.0 - pv.b * pv.b * 0.6);
          float packed = smoothstep(0.34, 0.8, yardField);
          packed *= 1.0 - smoothstep(0.0, 0.4, tip) * 0.5 * (1.0 - smoothstep(0.85, 1.0, pv.b));
          float thin = smoothstep(0.0, 0.6, pv.b + (near.g + near.r * 0.6) * min(pv.b * 6.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uTrampled * turf, thin * 0.5 * (1.0 - packed));
          vec3 yardEarth = mix(uTrodden, uEarth, clamp(0.3 + broad.g * 1.2, 0.0, 1.0)) * mix(1.0, clamp(dot(dirt, vec3(0.333)), 0.5, 1.2), 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, yardEarth, packed * 0.9);
          diffuseColor.rgb *= 1.0 - pv.a * 0.55;
          bare = max(bare, worn);
          // The year turns the grass, and only the grass: not the soil, the
          // stone, the paths or a yard's packed earth.
          {
            float turfOnly = (1.0 - bare) * (1.0 - packed) * (1.0 - thin * 0.5);
            vec3 c = diffuseColor.rgb;
            float lum = dot(c, vec3(0.3, 0.59, 0.11));
            vec3 seasonal = uGrassSeason.rgb * clamp(pow(lum / 0.1, 0.8), 0.3, 2.0);
            diffuseColor.rgb = mix(c, seasonal, uGrassSeason.a * turfOnly);
          }
          // Snow. It lies everywhere but along the shores and, as it melts
          // (uSnow falls), where it thaws first, drawing back in soft banks.
          // People do not wear it away but tread it down: a trail is a
          // groove of packed, bluer snow with banks thrown up at its sides,
          // dirtier where many meet, and trodden through to wet earth down
          // the middle only where the ground is busiest or the snow thin. A
          // yard is the same, a trodden floor. Its edge is wide and thin and
          // the ground beside it wet: darker and duller, but still itself.
          if (uSnow > 0.001) {
            float banks = snowBanks(uWear, at);
            float shore = 1.0 - smoothstep(-0.18, 0.04, vGroundY + (near.r + banks * 0.3) * 0.1);
            // How thin the snow is, as it comes and as it goes.
            float thinSnow = 1.0 - smoothstep(0.45, 0.95, uSnow);
            float busy = pv.g;
            float tread = smoothstep(0.26, 0.78, field);
            float floorTread = smoothstep(0.3, 0.85, yardField + bays * 0.25 * min(pv.b * 3.0, 1.0));
            float press = max(tread, floorTread);
            float thaw = banks + near.r * 0.16 + near.b * 0.08
              + press * thinSnow * (1.3 + busy)
              + shore * (0.3 + thinSnow * 1.5);
            float depth = snowCover(uSnow) - thaw;
            // Blades stand out of what is thin.
            float lying = smoothstep(-0.12, 0.42, depth - clamp(tip, -0.4, 0.8) * 0.3 * (1.0 - bare));
            float wet = max(smoothstep(-0.7, 0.0, depth) * 0.6, smoothstep(0.6, 0.95, uSnow)) * (1.0 - lying);
            vec3 c = diffuseColor.rgb;
            float lum = dot(c, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(c, mix(c, vec3(lum) * vec3(1.0, 0.98, 0.94), 0.45) * 0.78, wet);
            // White, softly uneven: bluer in the hollows of the drifts, and
            // in the lee at the foot of a wall.
            vec3 snow = ${SNOW_ALBEDO} * (0.94 + broad.g * 0.08 + near.b * 0.04);
            snow = mix(snow, snow * vec3(0.82, 0.89, 1.0), smoothstep(-0.1, 0.35, broad.g + banks * 0.15) * 0.55);
            snow *= mix(vec3(1.0), vec3(0.8, 0.86, 0.97), pv.a);
            // Trodden snow: packed and broken by feet, greyer and wetter as
            // it gets busy, and earth where it is trodden through.
            float centre = max(pv.r, pv.b * pv.b * pv.b);
            float through = centre * (busy * 0.8 + thinSnow * 1.1 + 0.15)
              + (broad.r * 0.55 + near.r * 0.3 + lumps * 0.1) * min(centre * 3.0, 1.0);
            float slush = smoothstep(0.15, 0.6, through);
            float mud = smoothstep(0.6, 0.9, through);
            vec3 packed = snow * vec3(0.72, 0.77, 0.87) * (0.93 + lumps * 0.14 + near.b * 0.16);
            vec3 grey = vec3(dot(packed, vec3(0.333))) * vec3(0.7, 0.67, 0.63);
            vec3 trodden = mix(packed, grey, slush * 0.75);
            trodden = mix(trodden, mix(uTrodden, vec3(0.05, 0.048, 0.045), 0.45) * grain, mud);
            // A glint here and there on fresh snow, close up only: a round
            // dot in one cell of many, gone once a cell is under a pixel.
            vec2 cell = at * 14.0;
            vec2 inCell = fract(cell) - 0.5;
            float glint = step(0.985, fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453))
              * (1.0 - smoothstep(0.1, 0.3, length(inCell)))
              * (1.0 - smoothstep(0.15, 0.5, length(fwidth(cell))));
            snow += glint * (1.0 - press) * 0.35;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(snow, trodden, press), lying);
            // The lie of the snow, for the light (below): drifts several
            // tiles across, the grooves trodden down, a bank pushed up along
            // either side, and snow heaped against the walls.
            // Only smooth noise here: fine grain would flicker in the light.
            float lie = pv.r + near.g * 0.25;
            float shoulder = smoothstep(0.08, 0.3, lie) - smoothstep(0.35, 0.7, lie);
            groundBump = (banks * 0.6 + broad.g * 0.4 + near.g * 0.08
              - smoothstep(0.35, 0.85, lie) * 0.03 - smoothstep(0.3, 0.85, pv.b + near.g * 0.25) * 0.01
              + shoulder * (0.012 + max(broad.r + 0.2, 0.0) * 0.03)
              + pv.a * 0.05) * smoothstep(-0.3, 0.6, snowCover(uSnow) - banks);
          }
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        // The snow's lie tilts the light it takes, as a bump map would
        // (Mikkelsen): its slope on the screen, back on the ground.
        if (uSnow > 0.001) {
          vec2 dH = vec2(dFdx(groundBump), dFdy(groundBump));
          vec3 dpx = dFdx(-vViewPosition);
          vec3 dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal);
          vec3 r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
        }`,
      );
  };
  material.customProgramCacheKey = () => 'painted-ground';
  return material;
}
