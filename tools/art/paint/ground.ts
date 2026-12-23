/**
 * The painted ground approved on the `japan` branch
 * (src/render/groundTexture.ts there), in the game's own paint, with its
 * seasons and saved pictures left out.
 */
import * as THREE from 'three';
import {PAINTINGS} from '../../../src/render/groundPaint.ts';

/** Bare patches the meadow has worn through to. */
const SOIL = 0x57411f;
/** Tiles one repeat of each painting covers. */
const GRASS_SPAN = 6;
const SOIL_SPAN = 5;

/**
 * The terrain's material. Each vertex brings its color and, in `aGround`,
 * how bare it is (x: which painting shows) and how much of a natural patch
 * of earth it is (y: which also turns the color to soil). The paint's own
 * strokes ragged both edges, so blades stand up out of the dirt.
 */
export function groundMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({vertexColors: true});
  const uniforms = {
    uGrass: {value: PAINTINGS.grass().detail()},
    uSoil: {value: PAINTINGS.soil().detail()},
    uEarth: {value: new THREE.Color(SOIL)},
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aGround;\nvarying vec2 vGround;\nvarying vec2 vGroundAt;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvGround = aGround;\nvGroundAt = (modelMatrix * vec4(transformed, 1.0)).xz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uGrass;\nuniform sampler2D uSoil;\nuniform vec3 uEarth;\nvarying vec2 vGround;\nvarying vec2 vGroundAt;',
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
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
          float patchOfEarth = smoothstep(0.34, 0.66, vGround.y + ragged);
          float bare = max(smoothstep(0.30, 0.70, vGround.x + ragged * 0.7), patchOfEarth);
          vec3 turf = blades * mix(vec3(1.0), sweep, 0.55);
          vec3 dirt = crumbs * mix(vec3(1.0), drifts, 0.45);
          diffuseColor.rgb *= mix(vColor.rgb, uEarth, patchOfEarth) * mix(turf, dirt, bare);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'painted-ground';
  return material;
}
