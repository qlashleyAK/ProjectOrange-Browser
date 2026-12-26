/**
 * How a hand-written fragment shader ends. On a screen these do nothing: the scene is drawn in linear light and the
 * composer grades the finished picture. A headset has no composer, so there each material puts its own color through
 * the grade (vr/grade.ts) and three defines TONE_MAPPING.
 */
export const SOLID_OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/**
 * The same for additive glows. In a headset the sum happens on finished pixels, where faint light counts for far more
 * than it should, so the faint end is held back: this is close to what adding first and grading after would give over
 * a dim wall.
 */
export const GLOW_OUT = /* glsl */ `
  #ifdef TONE_MAPPING
    gl_FragColor = vec4(gl_FragColor.rgb * gl_FragColor.a, 1.);
  #endif
  ${SOLID_OUT}
  #ifdef TONE_MAPPING
    gl_FragColor.rgb *= gl_FragColor.rgb / (gl_FragColor.rgb + .35);
  #endif`;
