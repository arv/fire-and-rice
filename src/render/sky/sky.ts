/**
 * The photographed sky (tools/art/sky.ts bakes it, and says how its pictures
 * are laid out): what the menu's village stands before, and what water
 * mirrors. No match looks up at it (camera.ts, `LOW_PITCH`).
 */
import * as THREE from 'three';
import domeUrl from './dome.webp';
import {SKY_PEAK, STRIP_HIGH, STRIP_WIDE} from './shape.ts';
import stripUrl from './strip.webp';

/** An even sky, until there is a picture and where none comes. */
function evenSky(): THREE.Texture {
  const even = Math.round(255 / SKY_PEAK);
  const texture = new THREE.DataTexture(
    new Uint8Array([even, even, even, 255]),
    1,
    1,
  );
  texture.needsUpdate = true;
  return texture;
}

/** What the mirror below reads, shared by every water. */
export const skyUniforms = {
  uSkyDome: {value: evenSky()} as THREE.IUniform<THREE.Texture>,
  /** How far cloud has closed over the sky, which leaves it all one grey. */
  uOvercast: {value: 0},
};

const strip: THREE.IUniform<THREE.Texture> = {value: evenSky()};

/**
 * `mirroredSky(from, normal)`: the light of the sky that a surface facing
 * `normal` mirrors to the camera at the world's `from`, as a share of the
 * sky's mean in each channel. Times the scene's own sky light it is a colour.
 */
export const SKY_MIRROR = /* glsl */ `
uniform sampler2D uSkyDome;
uniform float uOvercast;
vec3 mirroredSky(vec3 from, vec3 normal) {
  vec3 to = reflect(normalize(from - cameraPosition), normal);
  vec2 at = vec2(to.x, -to.z) / (1.0 + max(to.y, 0.0));
  vec3 sky = texture2D(uSkyDome, 0.5 + 0.5 * at).rgb * ${SKY_PEAK.toFixed(1)};
  return mix(sky, vec3(1.0), uOvercast);
}`;

async function picture(url: string): Promise<THREE.Texture> {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Fetches a picture once into its uniform. One that does not come leaves the
 * even sky: a match is not worth stopping for it, and the next view asks
 * again. */
function once(
  uniform: THREE.IUniform<THREE.Texture>,
  url: string,
): () => Promise<void> {
  let coming: Promise<void> | undefined;
  return () =>
    (coming ??= picture(url).then(
      texture => {
        uniform.value = texture;
      },
      () => {
        coming = undefined;
      },
    ));
}

/** Resolves once the sky that water mirrors is in, or is not to be had. */
export const loadDome = once(skyUniforms.uSkyDome, domeUrl);
/** The same for the sky behind the menu. */
export const loadStrip = once(strip, stripUrl);

/**
 * The evening sky behind the menu's village, drawn first on the far plane. It
 * comes out of `haze` at the horizon, the colour the land goes into, so that
 * no line shows where the land ends. `light` is its mean colour before the
 * tone mapping.
 */
export function eveningSky(haze: THREE.Color, light: THREE.Color): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
varying vec3 vLook;
void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec3 seen = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
  vLook = transpose(mat3(viewMatrix)) * seen;
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D uStrip;
uniform vec3 uHaze;
uniform vec3 uLight;
varying vec3 vLook;
void main() {
  float up = atan(vLook.y, length(vLook.xz));
  float bearing = atan(vLook.x, -vLook.z);
  vec2 at = vec2(0.5 + bearing / ${STRIP_WIDE.toFixed(6)}, up / ${STRIP_HIGH.toFixed(6)});
  gl_FragColor = vec4(texture2D(uStrip, at).rgb * ${SKY_PEAK.toFixed(1)} * uLight, 1.0);
  #include <tonemapping_fragment>
  gl_FragColor.rgb = mix(uHaze, gl_FragColor.rgb, smoothstep(0.0, 0.07, up));
  #include <colorspace_fragment>
}`,
      uniforms: {uStrip: strip, uHaze: {value: haze}, uLight: {value: light}},
      depthWrite: false,
      fog: false,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}
