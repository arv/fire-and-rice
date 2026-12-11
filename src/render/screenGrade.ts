import * as THREE from 'three';

/**
 * The match's colour grade across the screen: a cool-to-warm multiply, a
 * soft light, a warm glow a little above the middle and a dark vignette.
 *
 * It was four full-screen layers over the canvas, blended by the page
 * (`mix-blend-mode`). The browser redid all four over every pixel of the
 * screen on every frame the canvas changed, and on a MacBook Air that alone
 * took the match from about 20 frames a second to about 9. Here, each
 * fragment works out the same blends from where it falls on the screen.
 *
 * Each step is the CSS compositing formula for that layer, with its
 * gradient worked out as CSS works out the gradient. A layer of alpha `a`
 * and colour `s` over `c` gives `mix(c, blend(c, s), a)`. A gradient's
 * stops are mixed premultiplied, as CSS mixes them.
 *
 * `p` is in pixels from the top left and `size` is the drawing buffer's
 * size. Every length is a share of `size`, so the grade is the same at any
 * pixel ratio.
 */
export const SCREEN_GRADE_FUNCTIONS = /* glsl */ `
float gradeLine(vec2 p, vec2 size, float degrees) {
  float a = radians(degrees);
  vec2 toward = vec2(sin(a), -cos(a));
  float span = abs(size.x * toward.x) + abs(size.y * toward.y);
  return clamp(0.5 + dot(p - 0.5 * size, toward) / span, 0.0, 1.0);
}
float gradeSoft(float b, float s) {
  if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return b + (2.0 * s - 1.0) * (d - b);
}
vec3 screenGrade(vec3 c, vec2 p, vec2 size) {
  // Multiply, 155deg: rgba(180, 195, 150, 0.1) to rgba(95, 130, 125, 0.16).
  vec4 m = mix(
    vec4(vec3(180.0, 195.0, 150.0) / 255.0 * 0.1, 0.1),
    vec4(vec3(95.0, 130.0, 125.0) / 255.0 * 0.16, 0.16),
    gradeLine(p, size, 155.0));
  c *= 1.0 - m.a + m.rgb;
  // Soft light, 200deg: rgba(255, 224, 156, 0.5) to rgba(110, 150, 165, 0.3)
  // at 85%.
  vec4 s = mix(
    vec4(vec3(255.0, 224.0, 156.0) / 255.0 * 0.5, 0.5),
    vec4(vec3(110.0, 150.0, 165.0) / 255.0 * 0.3, 0.3),
    clamp(gradeLine(p, size, 200.0) / 0.85, 0.0, 1.0));
  vec3 tint = s.rgb / s.a;
  c = mix(c, vec3(gradeSoft(c.r, tint.r), gradeSoft(c.g, tint.g), gradeSoft(c.b, tint.b)), s.a);
  // Overlay, an ellipse 62% by 52% at 52% 40%: rgba(255, 234, 175, 0.32)
  // to clear at 70%.
  vec3 glow = vec3(255.0, 234.0, 175.0) / 255.0;
  float r = length((p - size * vec2(0.52, 0.4)) / (size * vec2(0.62, 0.52)));
  vec3 lit = mix(2.0 * glow * c, 1.0 - 2.0 * (1.0 - glow) * (1.0 - c), step(0.5, c));
  c = mix(c, lit, 0.32 * clamp(1.0 - r / 0.7, 0.0, 1.0));
  // The vignette, an ellipse 80% by 72% at 50% 44%: clear to 62%, then to
  // rgba(10, 18, 12, 0.3) at its edge.
  r = length((p - size * vec2(0.5, 0.44)) / (size * vec2(0.8, 0.72)));
  c = mix(c, vec3(10.0, 18.0, 12.0) / 255.0, 0.3 * clamp((r - 0.62) / 0.38, 0.0, 1.0));
  return c;
}
`;

/** Applies it to `gl_FragColor`, last, where `uScreenGrade` is on. */
export const SCREEN_GRADE_APPLY = /* glsl */ `
if (uScreenGrade > 0.5 && uViewPixels.x >= 1.0) {
  vec2 onScreen = vec2(gl_FragCoord.x, uViewPixels.y - gl_FragCoord.y);
  gl_FragColor.rgb = screenGrade(gl_FragColor.rgb, onScreen, uViewPixels);
}
`;

/** The uniforms the grade reads: the fog's own (fog.ts), shared by every
 * material that draws it. */
export interface ScreenGradeUniforms {
  uViewPixels: THREE.IUniform<THREE.Vector2>;
  uScreenGrade: THREE.IUniform<number>;
}

/** Declares those uniforms and the grade's functions, for a shader of its
 * own that is not built on three's lit materials. */
export const SCREEN_GRADE_HEAD = /* glsl */ `
uniform vec2 uViewPixels;
uniform float uScreenGrade;
${SCREEN_GRADE_FUNCTIONS}`;

/**
 * The sky behind a match, graded: one quad on the far plane, in `colour`,
 * drawn first. A cleared background is not drawn by any shader, so it would
 * miss the grade and leave a hard step at the horizon whenever the camera
 * tilts up far enough to show it. `colour` is held, not copied, so that
 * changes to it (winter's haze) show at once.
 */
export function gradedSky(
  colour: THREE.Color,
  grade: ScreenGradeUniforms,
): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader:
        'void main() { gl_Position = vec4( position.xy, 1.0, 1.0 ); }',
      fragmentShader: /* glsl */ `
uniform vec3 uSky;
${SCREEN_GRADE_HEAD}
void main() {
  gl_FragColor = vec4( uSky, 1.0 );
  #include <colorspace_fragment>
  ${SCREEN_GRADE_APPLY}
}`,
      uniforms: {
        uSky: {value: colour},
        uViewPixels: grade.uViewPixels,
        uScreenGrade: grade.uScreenGrade,
      },
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}
