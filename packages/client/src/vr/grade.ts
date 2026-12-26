import * as THREE from 'three';
import { HANGAR_LOOK, LOOKS, type Look } from '../render/looks';

/**
 * The color grade (render/grade.ts) for a headset, where there is no composer to run it: every material grades its
 * own output instead, through three's custom tone-mapping hook. Same curve, minus the vignette.
 *
 * The hook has one uniform, the exposure, so that number also carries which look is active: `look * STRIDE +
 * exposure`. Everything else about a look is baked in, and changing map never recompiles a shader.
 */
const STRIDE = 8;
const ALL: Look[] = [HANGAR_LOOK, ...Object.values(LOOKS)];

export function xrExposure(look: Look): number {
  return Math.max(0, ALL.indexOf(look)) * STRIDE + look.grade.exposure;
}

const f = (n: number) => n.toFixed(4);
// the tints are display-space values: take the hex as written, not its linear equivalent
const tint = (hex: number) => {
  const c = new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
  return `vec3(${f(c.r)}, ${f(c.g)}, ${f(c.b)})`;
};
const table = (type: string, name: string, value: (l: Look) => string) => `const ${type} ${name}[${ALL.length}] = ${type}[${ALL.length}](${ALL.map(value).join(', ')});`;

const GRADE = /* glsl */ `
${table('vec3', 'XR_SHADOW', (l) => tint(l.grade.shadow))}
${table('vec3', 'XR_LIGHT', (l) => tint(l.grade.light))}
// contrast, saturation, lift
${table('vec3', 'XR_CURVE', (l) => `vec3(${f(l.grade.contrast)}, ${f(l.grade.saturation)}, ${f(l.grade.lift)})`)}
// what the grade makes of a color, before the screen's own curve
vec3 xrGrade( vec3 color ) {
  int look = int( toneMappingExposure / ${f(STRIDE)} );
  vec3 curve = XR_CURVE[look];
  vec3 c = max( color, 0. ) * ( toneMappingExposure - float( look ) * ${f(STRIDE)} );
  float peak = max( c.r, max( c.g, c.b ) );
  const float KNEE = .58;
  if ( peak > KNEE ) {
    float d = 1. - KNEE;
    float squeezed = 1. - d * d / ( peak + d - KNEE );
    c *= squeezed / peak;
    c = mix( vec3( squeezed ), c, 1. / ( .055 * ( peak - squeezed ) + 1. ) );
  }
  vec3 g = pow( c, vec3( 1. / 2.2 ) );
  float l = dot( g, vec3( .2126, .7152, .0722 ) );
  g = max( mix( vec3( l ), g, curve.y ), 0. );
  float m = max( max( g.r, max( g.g, g.b ) ), 1e-4 ), k = min( m, 1. );
  g *= mix( k, k * k * ( 3. - 2. * k ), curve.x ) / m;
  g *= mix( vec3( 1. ), XR_LIGHT[look], smoothstep( .35, .95, l ) );
  float dark = 1. - smoothstep( 0., .55, l );
  g += XR_SHADOW[look] * curve.z * 6. * dark * dark;
  return min( g, 1. );
}
vec3 CustomToneMapping( vec3 color ) { return pow( xrGrade( color ), vec3( 2.2 ) ); }
// straight to the display: what the line above and three's sRGB step come to, within a 200th, without their six powers
vec3 xrDisplay( vec3 color ) {
  vec3 g = xrGrade( color );
  return max( g * ( g - .02224 ) * ( 1.17107 - .12332 * g ) / ( g + .02445 ), 0. );
}`;

/** The same grade for one color, in place: what three has to be given for fog and background to match graded walls. */
export function gradeColor(look: Look, c: THREE.Color): THREE.Color {
  const { exposure, contrast, saturation, lift } = look.grade, KNEE = 0.58, d = 1 - KNEE;
  c.multiplyScalar(exposure);
  const peak = Math.max(c.r, c.g, c.b);
  if (peak > KNEE) {
    const squeezed = 1 - (d * d) / (peak + d - KNEE), hue = 1 / (0.055 * (peak - squeezed) + 1);
    c.multiplyScalar(squeezed / peak);
    c.setRGB(squeezed + (c.r - squeezed) * hue, squeezed + (c.g - squeezed) * hue, squeezed + (c.b - squeezed) * hue);
  }
  const g = [c.r, c.g, c.b].map((v) => Math.max(v, 0) ** (1 / 2.2)), l = g[0]! * 0.2126 + g[1]! * 0.7152 + g[2]! * 0.0722;
  const vivid = g.map((v) => Math.max(l + (v - l) * saturation, 0));
  const m = Math.max(...vivid, 1e-4), k = Math.min(m, 1), curve = (k + (k * k * (3 - 2 * k) - k) * contrast) / m;
  const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const dark = 1 - step(0, 0.55, l), bright = step(0.35, 0.95, l);
  const shadow = new THREE.Color().setHex(look.grade.shadow, THREE.LinearSRGBColorSpace).toArray(), light = new THREE.Color().setHex(look.grade.light, THREE.LinearSRGBColorSpace).toArray();
  const [r, gr, b] = vivid.map((v, i) => Math.min(v * curve * (1 + (light[i]! - 1) * bright) + shadow[i]! * lift * 6 * dark * dark, 1) ** 2.2);
  return c.setRGB(r!, gr!, b!);
}

let installed = false;
/** Put the grade behind `THREE.CustomToneMapping`. Call before the first material is compiled with it. */
export function installXrGrade(): void {
  if (installed) return;
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (!chunk.includes(stub)) throw new Error('three changed its custom tone-mapping hook');
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(stub, GRADE);
  installed = true;
}
