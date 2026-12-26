import * as THREE from 'three';
import type { Overlay } from './renderer';

/** Where the fruit sits, in CSS pixels from the top left. */
export interface OrbPlace { x: number; y: number; r: number }

const PLACE = new THREE.Vector3();
const AXIS = new THREE.Vector3(0.34, 0.9, 0.28).normalize();

/**
 * Orange peel, as display colors. `n` is the surface normal toward the viewer, `p` the same point across the disc
 * (-1..1), `spin` turns view space into the fruit's own, and `px` is how much peel one pixel covers.
 */
export const PEEL = /* glsl */ `
float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash3(vec3 p) { return vec3(hash(p), hash(p + 17.3), hash(p + 41.7)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// one oil gland per cell: xyz pushes the normal toward the gland's middle, w is its depth
vec4 pores(vec3 q, float px) {
  vec3 i = floor(q), f = fract(q);
  vec4 sum = vec4(0.);
  vec3 o = step(vec3(.5), f) * 2. - 1.;
  for (int k = 0; k < 8; k++) {
    vec3 g = vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1)) * o;
    vec3 h = hash3(i + g);
    vec3 v = g + .22 + .56 * h - f;
    float r = .34 + .3 * h.x;
    float d = length(v) / r;
    float w = max(0., 1. - d * d);
    sum += vec4(v / r, 1.) * w * w;
  }
  return sum * (1. - smoothstep(.16, .5, px));
}
vec3 peel(vec3 n, vec2 p, mat3 spin, float px) {
  vec3 q = spin * n;
  // big soft dimples, with finer ones between them
  vec4 pore = pores(q * 34., px * 34.) + .5 * pores(q * 71. + 5., px * 71.);
  float broad = noise(q * 2.3) * .6 + noise(q * 5.1 + 4.) * .4;
  vec3 bn = normalize(n + transpose(spin) * pore.xyz * .17);
  vec3 sun = normalize(vec3(.62, .58, .53));
  float diff = dot(bn, sun) * .5 + .5;
  float form = dot(n, sun) * .5 + .5;
  // peel: lit from the stage side, never darker than the ink it carries needs
  vec3 col = mix(vec3(.93, .33, .01), vec3(1., .49, .07), smoothstep(.2, .95, form));
  col = mix(col, vec3(1., .585, .10), .5 * smoothstep(.45, .8, broad));
  col *= .84 + .2 * diff;
  col *= 1. - .075 * pore.w;
  vec3 hv = normalize(sun + vec3(0., 0., 1.));
  col += vec3(1., .82, .52) * (.13 * pow(max(0., dot(bn, hv)), 26.) + .16 * pow(max(0., dot(bn, hv)), 5.) * smoothstep(.55, .98, length(p)));
  float fres = pow(1. - n.z, 3.);
  col = mix(col, vec3(1., .74, .33), fres * .55 * smoothstep(-.35, .7, dot(normalize(p), vec2(.8, .6))));
  col *= 1. - .3 * smoothstep(.0, 1., -dot(normalize(p + 1e-4), vec2(.6, .8))) * fres;
  return col;
}
`;

/**
 * The menu's planet: one enormous orange, sized so its limb is the edge of the menu column. A full-screen
 * triangle solves the sphere per pixel (no mesh, no texture) and is drawn after the grade, so the menu sits
 * on the same flat, bright peel over the hangar, an arena preview or a paused match.
 */
export class Orb implements Overlay {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private at = new THREE.Vector3();
  private t = 1;
  private shown = 0;
  private spin = 0;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');
  /** 0 = parked off screen, 1 = in place */
  visible = false;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uOrb: { value: new THREE.Vector3() }, uPixel: { value: 1 }, uSpin: { value: new THREE.Matrix3() } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uOrb;     // centre and radius in device pixels, y up
        uniform float uPixel;  // device pixels per CSS pixel
        uniform mat3 uSpin;    // view -> peel
        ${PEEL}
        void main() {
          vec2 p = (gl_FragCoord.xy - uOrb.xy) / uOrb.z;
          float d = length(p);
          float edge = (1. - d) * uOrb.z / uPixel;               // CSS pixels inside the limb
          float cover = smoothstep(-.75, .75, edge * uPixel);
          // zest in the air just off the limb
          float glow = exp(min(edge, 0.) / 40.) * .3 + exp(min(edge, 0.) / 170.) * .1;
          vec3 col = vec3(0.);
          if (cover > 0.) {
            vec3 n = vec3(p, sqrt(max(0., 1. - d * d)));
            col = peel(n, p, uSpin, 1. / (uOrb.z * max(.12, n.z)));
          }
          vec3 halo = vec3(1., .46, .1) * glow;
          // the halo adds light (alpha 0); the peel covers
          gl_FragColor = vec4(mix(halo, min(col, 1.), cover), cover);
        }`,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new THREE.Mesh(tri, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** Glide to a new spot (or jump there while hidden). */
  place(p: OrbPlace): void {
    PLACE.set(p.x, p.y, p.r);
    if (this.to.equals(PLACE)) return;
    if (this.shown === 0 || this.to.z === 0) { this.from.copy(PLACE); this.at.copy(PLACE); }
    else this.from.copy(this.at);
    this.to.copy(PLACE);
    this.t = 0;
  }

  /** Where the right-hand limb is right now, in CSS pixels. */
  get edge(): number { return this.at.x + this.at.z; }

  /** Returns whether there is anything to draw this frame. */
  update(dt: number): boolean {
    const still = this.reduced.matches;
    this.t = still ? 1 : Math.min(1, this.t + dt / 0.55);
    this.shown = still ? Number(this.visible) : THREE.MathUtils.clamp(this.shown + (this.visible ? dt / 0.6 : -dt / 0.3), 0, 1);
    const ease = 1 - (1 - this.t) ** 4;
    this.at.lerpVectors(this.from, this.to, ease);
    if (!still) this.spin += dt * 0.012;
    return this.shown > 0;
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (this.shown <= 0) return;
    const h = window.innerHeight;
    const k = renderer.getPixelRatio();
    const away = this.visible ? (1 - this.shown) ** 3 : 1 - this.shown ** 2;
    const portrait = this.to.y > h;
    const u = this.material.uniforms;
    const x = this.at.x - (portrait ? 0 : away * (this.at.x + this.at.z + 80));
    const y = this.at.y + (portrait ? away * (h - this.at.y + this.at.z + 80) : 0);
    (u.uOrb!.value as THREE.Vector3).set(x * k, (h - y) * k, this.at.z * k);
    u.uPixel!.value = k;
    (u.uSpin!.value as THREE.Matrix3).setFromMatrix4(new THREE.Matrix4().makeRotationAxis(AXIS, this.spin));
    const target = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.setRenderTarget(null);
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = auto;
    renderer.setRenderTarget(target);
  }
}
