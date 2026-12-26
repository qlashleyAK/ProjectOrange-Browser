import * as THREE from 'three';
import type { ArenaView } from '../arena/arenaMesh';
import { CRYSTAL_GLOW, NOISE, surfaceGlsl, type ArenaMatOpts } from '../arena/materials';
import type { LightRig } from '../render/lights';
import type { Look } from '../render/looks';
import { CANOPY_GLOW, HULL_PANELS, type HullMaterial } from '../ships/materials';
import type { ShipModel } from '../ships/models';
import { gradeColor } from './grade';
import { LAMP_PARS, type Lamps } from './lamps';
import { noiseVolumes, VOLUME_NOISE } from './volume';

/** Lamps left to three, for the few small things that still use its materials: oranges, debris, the power-up. */
const REAL_STATICS = 2, REAL_DYNAMICS = 1;

/**
 * Surfaces that lean on noise hardest, written again for the noise textures. A height map's slope comes straight out
 * of the texture here: measured from pixel to pixel, as the page does it, a filtered texture shows its steps.
 */
const RELIEF: Partial<Record<ArenaMatOpts['surface'], (o: ArenaMatOpts) => string>> = {
  minerock: (o) => `
    vec4 broad = pa_cloud(vWPos * .07, pxw * .07), lumps = pa_cloud(vWPos * .45 + 7., pxw * .45), grit = pa_cloud(vWPos * 1.2 + 3., pxw * 1.2);
    vec4 patchy = pa_noise4(vWPos * .075 + 17., .2);
    float n1 = broad.r, n2 = lumps.r;
    vec3 sway = sin(vWPos.zxy * .41 + 1.9 * sin(vWPos.yzx * .23 + 2.));
    const float CELL = 3.4;
    vec3 tilt, fc = pa_facets(vWPos / CELL + sway * .3, tilt);
    float sharp = 1. - smoothstep(.03, .12, pxw / CELL);
    float joint = (1. - smoothstep(0., max(.08, pxw * 1.5), fc.z * CELL * .5)) * sharp * smoothstep(.58, .8, patchy.r);
    float sy = vWPos.y * .16 + dot(vWPos.xz, vec2(.05, .03)) + n1 * 2.5, sfw = fwidth(sy);
    float strata = mix(.5 + .5 * sin(sy * 6.2832), .5, smoothstep(.15, .5, sfw));
    float band = mix(pa_hash(vec3(floor(sy), 1., 2.)), .5, smoothstep(.1, .4, sfw));
    float wet = smoothstep(.58, .78, pa_fbm(vec3(vWPos.x * .22, vWPos.y * .018, vWPos.z * .22) + 5.)) * (1. - dom.y);
    diffuseColor.rgb *= (.5 + .8 * n1) * mix(1., .86 + .26 * fc.y, sharp) * (.86 + .24 * n2) * (.9 + .16 * grit.r)
      * (.9 + .12 * strata + .2 * (band - .5)) * (1. - joint * .55) * (1. - wet * .35);
    detail = n2 * .6 + fc.y * .3 - wet * 1.6 - joint * .3;
    slope = tilt * (.36 * sharp) + pa_rise(lumps) * .15 + pa_rise(grit) * .08;
    ${o.veins ? `
    vec3 vq = vWPos + sway * 1.1 + (n2 - .5) * 1.2;
    float t1 = abs(fract(dot(vq, vec3(.62, .55, .56)) / 16.) - .5) * 2., t2 = abs(fract(dot(vq, vec3(-.45, .4, .8)) / 7.) - .5) * 2.;
    vec2 where = pa_noise4(vWPos * .035 + 17., 0.).rg;
    float swell = .3 + 1.3 * patchy.g, rich = smoothstep(.42, .6, where.r);
    float vein = max(pa_contour(.5 + .5 * t1, .4 * swell, pxw) * rich, pa_contour(.5 + .5 * t2, .12 * swell, pxw) * smoothstep(.55, .7, where.g) * .8);
    float hot = smoothstep(.6, .85, patchy.b);
    diffuseColor.rgb *= 1. - .7 * vein;
    totalEmissiveRadiance += pa_accent * (vein * (.15 + 1.6 * hot * hot) + exp(-t1 * 10.) * rich * (.018 + .12 * hot));
    diffuseColor.rgb *= mix(vec3(.49, .63, .81), vec3(1.25, 1.16, 1.), smoothstep(.26, .71, n1));
    detail -= vein * 1.5;` : ''}`,
  dirt: () => `
    vec4 mid = pa_cloud(vWPos * .4, pxw * .4), grit = pa_cloud(vWPos * 2.2, pxw * 2.2);
    float low = pa_fbm(vWPos * .05 + 9.) - mid.r * .06;
    float pud = smoothstep(.68, .71, low) * dom.y, damp = smoothstep(.56, .68, low) * dom.y * (1. - pud);
    diffuseColor.rgb *= (.62 + .55 * pa_fbm(vWPos * .045)) * (.84 + .26 * mid.r) * (.82 + .18 * grit.r + .16 * smoothstep(.48, .66, grit.r))
      * (1. - damp * .3) * (1. - pud * .45);
    detail = mid.r - damp - pud * 3.;
    slope = (pa_rise(mid) * .12 + pa_rise(grit) * .15) * (1. - pud);`,
  shotcrete: () => `
    vec4 big = pa_cloud(vWPos * .05, 0.), mid = pa_cloud(vWPos * .38, pxw * .38);
    float damp = smoothstep(.55, .8, pa_fbm(vec3(vWPos.x * .09, vWPos.y * .025, vWPos.z * .09) + 13.)) * (1. - dom.y);
    float drip = smoothstep(.62, .85, pa_noiseAA(vec3(vWPos.x * .9, vWPos.y * .04, vWPos.z * .9), pxw * .9)) * (1. - dom.y);
    diffuseColor.rgb *= (.6 + .55 * big.r) * (.8 + .32 * mid.r) * (.9 + .16 * pa_noiseAA(vWPos * 3.4, pxw * 3.4)) * (1. - damp * .4 - drip * .25);
    detail = mid.r - damp * 1.2;
    slope = pa_rise(mid) * .27 + pa_rise(big) * .06;`,
  moss: () => `
    vec4 mid = pa_cloud(vWPos * .19, pxw * .19), tuft = pa_cloud(vWPos + 15., pxw);
    float blade = pa_noiseAA(vWPos * vec3(5.2, 1.4, 5.2) + 2., pxw * 5.2);
    float glade = smoothstep(.3, .68, pa_fbm(vWPos * .021) * .75 + mid.r * .25);
    float wet = smoothstep(.6, .76, pa_fbm(vWPos * .043 + 8.)) * dom.y;
    diffuseColor.rgb *= mix(vec3(.36, .44, .52), vec3(.52, .98, .72), glade * (.55 + .45 * tuft.r))
      * (.72 + .4 * mid.r) * (.74 + .28 * tuft.r + .24 * blade) * (1. - wet * .45);
    totalEmissiveRadiance += vec3(.004, .034, .03) * glade * glade * smoothstep(.58, .74, tuft.r);
    detail = .55 + tuft.r * .25 - wet * 1.7;
    slope = pa_rise(mid) * .1 + pa_rise(tuft) * .22;`,
};
/** Surfaces whose relief is all edges, which can be measured from pixel to pixel. */
const EDGED = new Set<ArenaMatOpts['surface']>(['metal', 'timber', 'bark']);

const VERTEX = /* glsl */ `
varying vec3 vWPos, vWNormal;
#ifdef MOVING
  varying vec3 vAt, vFace;
#endif
void main() {
  vec4 at = modelMatrix * vec4(position, 1.);
  vec3 face = mat3(modelMatrix) * normal;
  #ifdef MOVING
    vAt = at.xyz; vFace = face; vWPos = position; vWNormal = normal;
  #else
    vWPos = at.xyz; vWNormal = face;
  #endif
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

/** How a surface looks before any light falls on it: GLSL that paints `diffuseColor`, and whatever that needs. */
interface Paint {
  code: string;
  pars?: string;
  uniforms?: Record<string, THREE.IUniform>;
  /** the pattern travels with the object */
  moving?: boolean;
  /** never hazed over */
  clear?: boolean;
}

/** One surface, one draw, one pass: pattern, relief, every lamp, the room's own light, haze and grade. */
const fragment = ({ code, pars = '', clear }: Paint) => /* glsl */ `
varying vec3 vWPos, vWNormal;
#ifdef MOVING
  varying vec3 vAt, vFace;
#else
  #define vAt vWPos
  #define vFace vWNormal
#endif
uniform vec3 uColor, uOwn;
uniform float uMetal, uRough;
uniform vec3 uFill[6], uSheen[6];
uniform vec4 uAir;
${LAMP_PARS}
${VOLUME_NOISE}
vec3 pa_bump(vec3 pos, vec3 n, float h) {
  vec3 sx = dFdx(pos), sy = dFdy(pos), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}
vec3 around(const vec3 box[6], vec3 d) {
  vec3 w = d * d;
  return box[d.x < 0. ? 1 : 0] * w.x + box[d.y < 0. ? 3 : 2] * w.y + box[d.z < 0. ? 5 : 4] * w.z;
}
${pars}
void main() {
  vec4 diffuseColor = vec4(uColor, 1.);
  vec3 totalEmissiveRadiance = uOwn;
  float roughnessFactor = uRough;
  vec3 eye = cameraPosition - vAt;
  float far = dot(eye, eye);
  eye *= inversesqrt(far);
  vec3 N = normalize(vFace);
  ${code}
  float rough = clamp(roughnessFactor, .05, 1.);
  vec3 body = diffuseColor.rgb * (1. - uMetal), metal = mix(vec3(.04), diffuseColor.rgb, uMetal);

  float a = rough * rough, a2 = a * a, facing = max(dot(N, eye), 0.);
  vec3 soft = vec3(0.), hard = vec3(0.);
  for (int i = 0; i < uLamps; i++) {
    vec3 L, light; float lit;
    if (!pa_lamp(i, vAt, N, L, lit, light)) continue;
    // the usual GGX lobe, from the angles already at hand: N.H = (N.L + N.V) / |L + V|
    float nh = lit + facing, h2 = nh * nh / (2. + 2. * dot(L, eye)), p = a / (1. - h2 * (1. - a2));
    soft += light;
    hard += light * (p * p);
  }
  // how much of its surroundings a rough surface mirrors (Karis), more at a glancing angle
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float graze_ = min(r.x * r.x, exp2(-9.28 * facing)) * r.x + r.y;
  vec3 col = body * (soft * PER_PI + around(uFill, N)) + metal * hard * (PER_PI * (.25 * rough + .25))
    + around(uSheen, reflect(-eye, N)) * (metal * (r.z - 1.04 * graze_) + r.w + 1.04 * graze_) + totalEmissiveRadiance;
  ${clear ? '' : 'col = mix(uAir.rgb, col, exp(-uAir.a * far));'}
  #ifdef TONE_MAPPING
    col = xrDisplay(col);
  #endif
  // long dark gradients show their steps without it
  gl_FragColor = vec4(col + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.);
}`;

/** three's names for what the glowing parts of its materials are given to work with. */
const NAMES = `
#define normal N
#define vViewPosition eye
`;

function arenaPaint(o: ArenaMatOpts): Paint {
  const relief = !o.bump ? '' : EDGED.has(o.surface) ? `N = pa_bump(vAt, N, height * ${o.bump.toFixed(2)});`
    : RELIEF[o.surface] ? `N = normalize(N - (slope - N * dot(slope, N)) * ${o.bump.toFixed(2)});` : '';
  const surface = RELIEF[o.surface]?.(o) ?? surfaceGlsl(o, (o.panel ?? 3).toFixed(2));
  return {
    pars: 'uniform vec3 pa_accent;', moving: o.objectSpace, uniforms: { pa_accent: { value: new THREE.Color(o.accent ?? 0xffffff).multiplyScalar(o.veins ?? 1) } },
    code: `
  vec3 an = abs(vWNormal), dom = step(vec3(max(max(an.x, an.y), an.z)), an);
  vec2 puv = dom.x > .5 ? vWPos.zy : dom.y > .5 ? vWPos.xz : vWPos.xy;
  vec3 fwp = fwidth(vWPos);
  float pxw = max(max(fwp.x, fwp.y), fwp.z);
  float detail = .5, height = 0.;
  vec3 slope = vec3(0.);
  { ${surface} }
  ${relief}
  roughnessFactor += (detail - .5) * .3;`,
  };
}

const hullPaint = ({ userData: { code, uniforms } }: HullMaterial): Paint => ({
  pars: `${NAMES}
#define vObjPos vWPos
#define vObjNormal vWNormal
#define po_noise pa_noise
#define po_fbm pa_fbm
uniform float uDamage, uTime;
uniform vec3 uPaint;
${HULL_PANELS}`,
  code: code.paint + code.rough + code.glow, uniforms: uniforms as unknown as Record<string, THREE.IUniform>, moving: true, clear: true,
});

/** What to paint one of three's own materials with, or null to leave it to three. */
function paintOf(m: THREE.MeshStandardMaterial): Paint | null {
  if (m.userData.arena) return arenaPaint(m.userData.arena as ArenaMatOpts);
  if (m.userData.code) return hullPaint(m as HullMaterial);
  switch (m.name) {
    case 'p-paint': return { code: '' };
    case 'p-crystal': return { pars: NAMES, code: `diffuseColor.rgb *= .45;${CRYSTAL_GLOW}` };
    case 'canopy': return { pars: NAMES, code: CANOPY_GLOW, moving: true, clear: true };
    case 'accent': return { code: '', moving: true, clear: true };
  }
  return null;
}

/** A material's stand-in and everything wearing it. */
interface Suit { twin: THREE.Material; meshes: Set<THREE.Mesh> }

/**
 * The match as a headset draws it. A phone's chip shades both eyes 72 times a second, so while the headset is on, the
 * walls and the ships wear stand-ins for their materials: the same surfaces from ready-made noise, lit by one short
 * loop instead of three's full light model. Taking it off puts everything back.
 */
export class Lite {
  private noise = noiseVolumes();
  private uAir = { value: new THREE.Vector4() };
  private view: ArenaView | null = null;
  private suits = new Map<THREE.Material, Suit | null>();
  private rig: LightRig | null = null;
  /** what three draws its own fog and background with, graded to match */
  readonly fog = new THREE.FogExp2(0, 0);
  readonly background = new THREE.Color();

  constructor(private lamps: Lamps) {}

  /** Put the stand-ins on this arena. A no-op once they are on. */
  arena(view: ArenaView, rig: LightRig): void {
    if (this.view === view) return;
    this.view = view;
    this.rig = rig;
    view.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) this.wear(o as THREE.Mesh); });
    rig.statics.forEach((l, i) => { l.visible = i < REAL_STATICS; });
    rig.dynamics.forEach((l, i) => { l.visible = i < REAL_DYNAMICS; });
    rig.moon.visible = rig.moon.intensity > 0;
  }

  /** And on a ship. Ask every frame: ships come and go, and change their clothes when they cloak. */
  ship({ meshes }: ShipModel): void {
    for (const m of meshes) if (m.material instanceof THREE.MeshStandardMaterial) this.wear(m);
  }

  /** Give everything its own material back. The stand-ins stay in the closet for next time. */
  undress(): void {
    for (const [own, suit] of this.suits) {
      for (const m of suit?.meshes ?? []) {
        if (m.material === suit!.twin) m.material = own;
        // what a cloaked ship will put back on when it shows itself (render/ships.ts)
        if (m.userData.mat === suit!.twin) m.userData.mat = own;
      }
      suit?.meshes.clear();
    }
    this.view = null;
    if (this.rig) for (const l of [...this.rig.statics, ...this.rig.dynamics, this.rig.moon]) l.visible = true;
    this.rig = null;
  }

  private wear(mesh: THREE.Mesh): void {
    const own = mesh.material;
    if (Array.isArray(own)) return;
    let suit = this.suits.get(own);
    if (suit === undefined) {
      const twin = this.twin(own);
      this.suits.set(own, suit = twin && { twin, meshes: new Set() });
      own.addEventListener('dispose', this.forget);
    }
    if (suit) { suit.meshes.add(mesh); mesh.material = suit.twin; }
  }

  /** A ship left or the map changed: its stand-ins go with it. */
  private forget = ({ target }: { target: THREE.Material }): void => {
    target.removeEventListener('dispose', this.forget);
    this.suits.get(target)?.twin.dispose();
    this.suits.delete(target);
  };

  private twin(m: THREE.Material): THREE.Material | null {
    if (m instanceof THREE.ShaderMaterial) {
      if (!m.fragmentShader.includes(NOISE)) return null;
      const sky = m.clone();
      sky.fragmentShader = m.fragmentShader.replace(NOISE, () => VOLUME_NOISE);
      // the clock is shared, not copied
      sky.uniforms = { ...m.uniforms, ...this.noise };
      return sky;
    }
    const paint = m instanceof THREE.MeshStandardMaterial ? paintOf(m) : null;
    if (!paint) return null;
    const { color, emissive, emissiveIntensity, metalness, roughness } = m as THREE.MeshStandardMaterial;
    return new THREE.ShaderMaterial({
      name: `${m.name}-lite`, defines: paint.moving ? { MOVING: 1 } : {},
      vertexShader: VERTEX, fragmentShader: fragment(paint),
      uniforms: {
        ...this.noise, ...this.lamps.uniforms, uAir: this.uAir, uColor: { value: color }, uOwn: { value: emissive.clone().multiplyScalar(emissiveIntensity) },
        uMetal: { value: metalness }, uRough: { value: roughness }, ...paint.uniforms,
      },
    });
  }

  /** This frame's light and air. `prize` is the lamp in the live power-up. */
  update(look: Look, fog: THREE.FogExp2, prize: THREE.PointLight, camera: THREE.Vector3): void {
    const { rig, lamps } = this;
    if (!rig) return;
    const score = (l: THREE.PointLight) => l.intensity / (1 + l.position.distanceTo(camera) * 0.05);
    lamps.begin(look, rig.hemi);
    lamps.sun(rig.moon);
    for (const l of rig.dynamics.filter((d) => d.intensity > 0).sort((a, b) => score(b) - score(a)).slice(0, 2)) lamps.lamp(l);
    if (prize.position.distanceTo(camera) < prize.distance + 120) lamps.lamp(prize);
    for (const l of rig.statics) lamps.lamp(l);
    lamps.end(camera);
    this.uAir.value.set(fog.color.r, fog.color.g, fog.color.b, fog.density * fog.density);
    gradeColor(look, this.background.copy(fog.color));
    this.fog.color.copy(this.background);
    this.fog.density = fog.density;
  }
}
