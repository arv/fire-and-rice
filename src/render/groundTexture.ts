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
import {groundBytes} from './groundBytes.ts';
import {PAINTINGS, type GroundName} from './groundPaint.ts';
import {meadowTexture, MEADOW_RANGE} from './meadow.ts';
import {detailTexture} from './paintKit.ts';
import {
  SOIL,
  SOIL_PATCH,
  TRAIL,
  TRAIL_DUSTY,
  TRAIL_TRODDEN,
  SITE,
  TRAMPLED,
} from './palette.ts';
import type {SiteTint} from './siteTint.ts';
import {SNOW_BANKS, WEAR_SPAN, wearTexture} from './wearNoise.ts';

/** How much the grass beside a trail is trodden flat and pale, and how far
 * that turns it toward the trampled colour. */
const TRAMPLE = 0.4;
const TRAMPLE_TINT = 0.55;

/** The wash over the ground a building in hand needs: how much of the
 * ground's colour it keeps, how much of its light it gives back in the
 * wash's colour, and how far it goes. */
const SITE_KEEP = 0.5;
const SITE_LIFT = 1.6;
const SITE_STRENGTH = 0.8;

/** Tiles one repeat of each painting covers. */
const GRASS_SPAN = 6;
const SOIL_SPAN = 5;
const STONE_SPAN = 9;

let grass: THREE.DataTexture | null = null;
let slab: THREE.DataTexture | null = null;
let earth: THREE.DataTexture | null = null;

const painted = (name: GroundName): THREE.DataTexture =>
  PAINTINGS[name]().detail();

const grassDetail = (): THREE.DataTexture => (grass ??= painted('grass'));
const stoneDetail = (): THREE.DataTexture => (slab ??= painted('stone'));
const soilDetail = (): THREE.DataTexture => (earth ??= painted('soil'));

/** Paints on this thread whatever of the ground's pictures is not here yet. */
function warmGroundTextures(): void {
  grassDetail();
  stoneDetail();
  soilDetail();
  wearTexture();
}

/**
 * The ground's pictures, made once and kept: painted by workers beside each
 * other (groundBytes.ts), and here only where that fails. Settles when they
 * are all there, so that a view made after it paints nothing.
 */
export async function readyGroundTextures(): Promise<void> {
  const bytes = await groundBytes();
  if (bytes) {
    const texture = (pixels: Uint8Array<ArrayBuffer>): THREE.DataTexture =>
      detailTexture(pixels, Math.sqrt(pixels.length / 4));
    grass ??= texture(bytes.grass);
    slab ??= texture(bytes.stone);
    earth ??= texture(bytes.soil);
  }
  warmGroundTextures();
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
  /** How wet the ground is from rain, 0..1. */
  wet: THREE.IUniform<number>,
  /** The ground the building in hand needs (siteTint.ts). */
  site: SiteTint['uniforms'],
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
    uWet: wet,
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
    uSiteColour: {value: new THREE.Color(SITE)},
    ...site,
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
        `#include <common>\nuniform sampler2D uGrass;\nuniform sampler2D uSoil;\nuniform sampler2D uSlab;\nuniform vec3 uEarth;\nuniform vec3 uPatch;\nuniform float uSnow;\nuniform float uWet;\nuniform vec4 uGrassSeason;\nuniform sampler2D uPaths;\nuniform float uMapSize;\nuniform vec3 uTrail;\nuniform vec3 uTrodden;\nuniform vec3 uDusty;\nuniform vec3 uTrampled;\nuniform sampler2D uWear;\nvarying vec4 vGround;\nvarying vec2 vGroundAt;\nvarying float vGroundY;\nuniform sampler2D uMeadow;\nuniform sampler2D uSite;\nuniform float uSiteShow;\nuniform vec3 uSiteColour;\n${SNOW_UNIFORM}${SNOW_BANKS}`,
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
          // Its broad patches drawn apart more in hue than in light, so that the
          // meadow reads as one calm field from afar.
          vec3 meadowTint = mix(vec3(1.0), pow(meadow.rgb, vec3(1.25)) * 1.15 * ${MEADOW_RANGE.toFixed(1)}, vGround.z);
          float patchOfEarth = smoothstep(0.5, 0.85, meadow.a + soilEdge) * smoothstep(0.03, 0.3, meadow.a);
          // It thins out toward a trail, so that grass lies between the two.
          patchOfEarth *= 1.0 - smoothstep(0.0, 0.45, pv.r * 0.5);
          float bare = max(smoothstep(0.30, 0.70, vGround.x + ragged * 0.7), patchOfEarth);
          // The blades at half their contrast and a little cooler: a calm sward
          // that the buildings stand out on, not a busy one.
          vec3 turf = mix(vec3(1.0), blades * mix(vec3(1.0), sweep, 0.7), 0.5)
            * vec3(0.9, 0.98, 0.86);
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
          // Where many walk it is worn wider and barer.
          float busy = pv.g;
          // The grain is the soil's, without its color, and held down so that
          // its stones do not show as pale spots.
          float grain = mix(1.0, clamp(dot(dirt, vec3(0.333)), 0.5, 1.2), 0.6);
          grain *= 1.0 + near.b * 0.22;
          // How fine the pebbles' cells are on the screen, asked here: a
          // slope is not to be had inside a branch.
          vec2 cell = at * 11.0;
          float cellWidth = length(fwidth(cell));
          // Off the trails' picture altogether (most of the land), all of
          // the below comes to nothing, to the bit: it is left out there.
          float field = 0.0;
          float worn = 0.0;
          if (pv.r > 0.0) {
          float loose = min(pv.r * 5.0, 1.0) * (1.0 - pv.r * pv.r * 0.75);
          field = pv.r + (jag * 0.85 - max(tip, 0.0) * 0.45) * loose + busy * 0.1 * min(pv.r * 4.0, 1.0);
          worn = smoothstep(0.24, 0.82, field);
          // Grass that has taken root again inside it, in clumps with
          // blades: fewer where it is busy.
          float tuft = smoothstep(0.08 + busy * 0.16, 0.26 + busy * 0.16, broad.r + near.r * 0.45)
            * smoothstep(-0.12, 0.30, tip) * (1.0 - smoothstep(0.93, 1.0, pv.r) * 0.45);
          worn *= 1.0 - tuft * 0.76;
          // Beside it the grass is trodden thin and flattened, further out
          // than the bare earth and in patches: paler and duller, not yellow.
          float pressed = smoothstep(0.0, 0.55, pv.r + (near.g + near.r * 0.6) * min(pv.r * 6.0, 1.0))
            * smoothstep(-0.25, 0.2, near.g + near.b * 0.4);
          vec3 flattened = mix(diffuseColor.rgb, uTrampled * turf, ${TRAMPLE_TINT.toFixed(2)});
          diffuseColor.rgb = mix(diffuseColor.rgb, flattened, pressed * ${TRAMPLE.toFixed(2)} * (1.0 - worn));
          // Down its middle the line that is walked, single file: packed
          // hard and darker, the more so the busier. Its shoulders are the
          // loose dry earth kicked aside, paler.
          float line = smoothstep(0.62, 0.97, pv.r + near.b * 0.1 + near.r * 0.06);
          // Its color wanders: darker and damp here, dry and pale there, and
          // darker where it is walked most.
          vec3 trail = mix(uTrail, uTrodden, clamp(worn * worn * 0.3 + broad.g * 1.3, 0.0, 1.0));
          trail = mix(trail, uDusty, smoothstep(0.05, 0.38, -broad.g + near.g * 0.5) * (1.0 - line * 0.6));
          trail = mix(trail, uDusty, (1.0 - line) * smoothstep(0.3, 0.7, worn) * 0.28);
          trail = mix(trail, uTrodden * 0.86, line * (0.35 + busy * 0.4));
          // Pebbles the feet have turned up, close up only: a few small
          // stones in a cell of many, pale on top with a shadow off the sun.
          vec2 home = floor(cell);
          float pick = fract(sin(dot(home, vec2(41.31, 289.17))) * 15734.27);
          vec2 sat = vec2(fract(pick * 37.1), fract(pick * 91.7)) - 0.5;
          vec2 off = (fract(cell) - 0.5 - sat * 0.5) / (0.1 + 0.12 * fract(pick * 13.3));
          float pebble = step(0.72, pick) * smoothstep(0.3, 0.75, worn)
            * (1.0 - smoothstep(0.3, 0.7, cellWidth));
          float stone = (1.0 - smoothstep(0.75, 1.0, length(off * vec2(1.0, 1.3)))) * pebble;
          float under = (1.0 - smoothstep(0.6, 1.1, length((off - vec2(0.45, -0.3)) * vec2(1.0, 1.3)))) * pebble;
          trail *= 1.0 - under * (1.0 - stone) * 0.35;
          trail = mix(trail, vec3(0.56, 0.53, 0.47) * (0.85 + near.b * 0.5), stone * 0.85);
          // In rain the earth goes dark and wet, and water stands in the
          // hollows down the middle.
          float soaked = uWet * worn;
          trail = mix(trail, trail * vec3(0.55, 0.52, 0.5), soaked);
          float puddle = uWet * line * smoothstep(0.24, 0.32, busy * 0.1 - broad.r * 0.7 - near.r * 0.8) * (1.0 - stone);
          trail = mix(trail, vec3(0.085, 0.08, 0.075) + vec3(0.03, 0.04, 0.05) * smoothstep(-0.1, 0.3, near.g), puddle * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, trail * mix(grain, 1.0, puddle), worn * (0.86 + near.g * 0.16));
          // The trail's hollow, for the light (below): pressed down the
          // middle, the more so the busier, with a low lip along either
          // side.
          float lip = smoothstep(0.05, 0.3, pv.r) - smoothstep(0.35, 0.7, pv.r);
          groundBump = -smoothstep(0.3, 0.95, pv.r + near.g * 0.15) * (0.014 + busy * 0.014) + lip * 0.004;
          }
          // Beneath and round a building: earth packed hard, ragged at its
          // edge, the grass trodden thin beyond it, and the foot of the
          // walls in shade.
          // Likewise nothing where the yards' picture is empty.
          float yardField = 0.0;
          float packed = 0.0;
          float thin = 0.0;
          if (pv.b > 0.0) {
          yardField = pv.b + (jag * 0.9 - max(tip, 0.0) * 0.45) * min(pv.b * 4.0, 1.0) * (1.0 - pv.b * pv.b * 0.6);
          packed = smoothstep(0.34, 0.8, yardField);
          packed *= 1.0 - smoothstep(0.0, 0.4, tip) * 0.5 * (1.0 - smoothstep(0.85, 1.0, pv.b));
          thin = smoothstep(0.0, 0.6, pv.b + (near.g + near.r * 0.6) * min(pv.b * 6.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uTrampled * turf, thin * 0.5 * (1.0 - packed));
          vec3 yardEarth = mix(uTrodden, uEarth, clamp(0.3 + broad.g * 1.2, 0.0, 1.0)) * mix(1.0, clamp(dot(dirt, vec3(0.333)), 0.5, 1.2), 0.6);
          // Paler and greyer than a trail, so that a building stands on its
          // yard as on a clearing; the foot of its walls keeps its shade.
          yardEarth = mix(yardEarth, vec3(0.5, 0.45, 0.36) * (0.92 + broad.g * 0.5) * mix(1.0, clamp(dot(dirt, vec3(0.333)), 0.7, 1.15), 0.5), 0.75);
          diffuseColor.rgb = mix(diffuseColor.rgb, yardEarth, packed * 0.9);
          }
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
            vec2 sparkle = at * 14.0;
            vec2 inCell = fract(sparkle) - 0.5;
            float glint = step(0.985, fract(sin(dot(floor(sparkle), vec2(12.9898, 78.233))) * 43758.5453))
              * (1.0 - smoothstep(0.1, 0.3, length(inCell)))
              * (1.0 - smoothstep(0.15, 0.5, length(fwidth(sparkle))));
            snow += glint * (1.0 - press) * 0.35;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(snow, trodden, press), lying);
            // The lie of the snow, for the light (below): drifts several
            // tiles across, the grooves trodden down, a bank pushed up along
            // either side, and snow heaped against the walls.
            // Only smooth noise here: fine grain would flicker in the light.
            float lie = pv.r + near.g * 0.25;
            float shoulder = smoothstep(0.08, 0.3, lie) - smoothstep(0.35, 0.7, lie);
            groundBump = mix(groundBump, banks * 0.6 + broad.g * 0.4 + near.g * 0.08
              - smoothstep(0.35, 0.85, lie) * 0.03 - smoothstep(0.3, 0.85, pv.b + near.g * 0.25) * 0.01
              + shoulder * (0.012 + max(broad.r + 0.2, 0.0) * 0.03)
              + pv.a * 0.05, smoothstep(-0.3, 0.6, snowCover(uSnow) - banks));
          }
          // The ground the building in hand needs: a pale wash that keeps
          // the ground's own grain, its edge bitten as an earth patch's is.
          if (uSiteShow > 0.0) {
            vec2 site = texture2D(uSite, at / uMapSize).rg;
            float lay = smoothstep(0.35, 0.65, site.r + soilEdge * 0.25) * site.g * uSiteShow;
            vec3 c = diffuseColor.rgb;
            diffuseColor.rgb = mix(c, c * ${SITE_KEEP.toFixed(2)} + uSiteColour * dot(c, vec3(0.3, 0.59, 0.11)) * ${SITE_LIFT.toFixed(2)}, lay * ${SITE_STRENGTH.toFixed(2)});
          }
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        // The lie of the trails and the snow tilts the light the ground
        // takes, as a bump map would (Mikkelsen): its slope on the screen,
        // back on the ground.
        {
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
