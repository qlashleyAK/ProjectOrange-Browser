import * as THREE from 'three';
import type { Faction } from '@orange/shared';
import { GLOW_OUT } from '../render/output';

/** 10 saturated accents around the hue wheel, skipping the reserved orange band (10°–50°). */
export const ACCENT_HUES = [55, 90, 125, 160, 192, 222, 255, 285, 318, 350];
export function accentColor(i: number): THREE.Color {
  const h = ACCENT_HUES[((i % ACCENT_HUES.length) + ACCENT_HUES.length) % ACCENT_HUES.length]!;
  return new THREE.Color().setHSL(h / 360, 0.91, 0.5, THREE.SRGBColorSpace);
}
/** The accent as text: the same hue, but the blues and violets lifted until they read on a dark panel. */
export function accentText(i: number): string {
  const hue = ACCENT_HUES[((i % ACCENT_HUES.length) + ACCENT_HUES.length) % ACCENT_HUES.length]!;
  return `hsl(${hue} 90% ${hue >= 210 && hue <= 300 ? 77 : 66}%)`;
}

export const HULL_NOISE = /* glsl */ `
float po_hash13(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float po_noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(po_hash13(i), po_hash13(i + vec3(1,0,0)), f.x), mix(po_hash13(i + vec3(0,1,0)), po_hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(po_hash13(i + vec3(0,0,1)), po_hash13(i + vec3(1,0,1)), f.x), mix(po_hash13(i + vec3(0,1,1)), po_hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float po_fbm(vec3 p) { return po_noise(p) * 0.55 + po_noise(p * 2.07) * 0.3 + po_noise(p * 4.3) * 0.15; }
`;

export const HULL_PANELS = /* glsl */ `
float po_hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// returns x: panel line mask, y: hatch mask
vec2 po_panels(vec2 uv) {
  float rowH = 0.85;
  float row = floor(uv.y / rowH);
  float w = 0.6 + 0.8 * po_hash12(vec2(row, 7.0));
  float xs = uv.x / w + po_hash12(vec2(row, 3.0));
  float col = floor(xs);
  vec2 f = vec2(fract(xs) * w, fract(uv.y / rowH) * rowH);
  vec2 d = min(f, vec2(w, rowH) - f);
  float aa = max(0.003, max(fwidth(uv.x), fwidth(uv.y)));
  float edge = min(d.x, d.y);
  float line = (1.0 - smoothstep(0.004, 0.014 + aa, edge)) * min(1.0, 0.018 / aa);
  // A pair of recessed fasteners and the bright milled edge beside a panel seam.
  float pin = 1.0 - smoothstep(0.008, 0.016 + aa, length(d - vec2(.052)));
  float lip = 1.0 - smoothstep(.002, .008 + aa, abs(edge - .022));
  line += (pin - .42 * lip) * (1.0 - smoothstep(.01,.039,aa));
  float h = po_hash12(vec2(col, row) + 11.0);
  vec2 c = abs(f - vec2(w, rowH) * 0.5);
  float hatch = h < 0.1 ? (1.0 - step(0.16, c.x)) * (1.0 - step(0.1, c.y)) : 0.0;
  return vec2(line, hatch * (1.0 - smoothstep(.045, .16, aa)));
}
`;

export interface HullUniforms {
  uDamage: { value: number };
  uTime: { value: number };
  uPaint: { value: THREE.Color };
}

/**
 * A hull's paint, roughness and glow, as steps in a fragment shader. They want `vObjPos`, `vObjNormal`, the uniforms
 * above and three's names for the rest. Shared with vr/lite.ts, which lights the same hull its own way.
 */
export function hullCode(machine: boolean, painted: boolean): { paint: string; rough: string; glow: string } {
  return {
    paint: `
        vec3 an = abs(normalize(vObjNormal));
        vec3 tw = an / (an.x + an.y + an.z);
        float detailDark = 0.0;
        ${!painted ? '' : machine ? `
        // the pilot's color soaks in toward the wingtips
        float soak = smoothstep(1.1, 4.6, abs(vObjPos.x) + .35 * vObjPos.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * .8, soak * .62);
        ` : `
        // squadron paint: a swept chevron over the wings with a pinstripe ahead of it, and a dipped nose
        float sweep = vObjPos.z - .62 * abs(vObjPos.x);
        float sw = max(fwidth(sweep), .002);
        float chevron = smoothstep(.35 - sw, .35 + sw, sweep) * (1. - smoothstep(1.2 - sw, 1.2 + sw, sweep));
        chevron += smoothstep(.02 - sw, .02 + sw, sweep) * (1. - smoothstep(.14 - sw, .14 + sw, sweep));
        float dipped = 1. - smoothstep(-3.95 - sw, -3.95 + sw, vObjPos.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * .82, min(1., chevron + dipped));
        `}
        ${machine ? `
        vec3 shell = vec3(abs(vObjPos.x), vObjPos.yz);
        float vein = shell.z * 1.3 - shell.x * .87 + shell.y * .42 + .33 * po_noise(shell * 2.0);
        float fw = max(fwidth(vein), .001);
        float groove = abs(fract(vein) - .5);
        detailDark = (1.0 - smoothstep(.015, .03 + fw, groove)) * min(1.0,.04/fw);
        float fleck = po_noise(shell * vec3(6.,7.,1.2));
        diffuseColor.rgb *= mix(vec3(.51,.58,.83), vec3(1.24,1.35,1.48), fleck);
        diffuseColor.rgb *= .84 + .32 * fract(vein);
        ` : `
        vec2 px = po_panels(vObjPos.zy); vec2 py = po_panels(vObjPos.xz); vec2 pz = po_panels(vObjPos.xy);
        vec2 pm = px * tw.x + py * tw.y + pz * tw.z;
        detailDark = pm.x * 0.72 + pm.y * 0.38;
        float grime = smoothstep(1.0, 4.5, vObjPos.z) * (0.5 + 0.5 * po_noise(vObjPos * 3.0));
        diffuseColor.rgb *= 1.0 - grime * 0.25;
        `}
        diffuseColor.rgb *= max(0.07, 1.0 - detailDark);
        diffuseColor.rgb *= mix(vec3(.46,.57,.72), vec3(1.), smoothstep(-1.0, .65, vObjPos.y));
        float scorchN = po_fbm(vObjPos * 1.4 + 3.1);
        float scorch = uDamage > 0.0 ? smoothstep(0.75 - uDamage * 0.35, 0.8 - uDamage * 0.3, scorchN) : 0.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.025, 0.02), scorch * 0.85);
      `,
    rough: `
        ${machine ? `roughnessFactor = clamp(roughnessFactor + (po_noise(vObjPos * 9.0) - 0.5) * 0.25, 0.04, 1.0);`
          : `roughnessFactor = clamp(roughnessFactor + (po_noise(vObjPos * 6.0) - 0.5) * 0.12 + detailDark * 0.2, 0.04, 1.0);`}
        roughnessFactor = mix(roughnessFactor, 0.95, scorch);
      `,
    glow: `
        float fres = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
        ${machine ? `
        vec3 irid = mix(vec3(0.25, 0.35, 1.0), vec3(0.65, 0.3, 1.0), 0.5 + 0.5 * sin(uTime * 0.4 + vObjPos.z * 0.8));
        float flow = .5 + .5 * cos(2.4 * shell.z - uTime * 2.2 + shell.x);
        totalEmissiveRadiance += irid * (.42 * fres + detailDark * (.085 + .42 * flow * flow)) * (1. - .8 * scorch);
        ` : `totalEmissiveRadiance += vec3(.09,.17,.24) * fres;`}
      `,
  };
}
/** The glint and bright edge of a canopy seen from outside. */
export const CANOPY_GLOW = `
      vec3 reflected = reflect(-normalize(vViewPosition), normal);
      float glint = pow(max(0., 1. - abs(reflected.y - .5)), 18.);
      float edge = pow(1. - max(0., dot(normalize(vViewPosition),normal)), 2.);
      totalEmissiveRadiance += vec3(.07,.45,.67) * (edge + .62 * glint);
    `;

export type HullMaterial = THREE.MeshStandardMaterial & { userData: { uniforms: HullUniforms; code: ReturnType<typeof hullCode> } };

/** MeshStandardMaterial with the procedural hull detail shader (object-space triplanar, no UVs). */
export function hullMaterial(name: string, faction: Faction, color: number, metal: number, rough: number, paint?: THREE.Color): HullMaterial {
  const mat = new THREE.MeshStandardMaterial({ fog: false, name, color, metalness: metal, roughness: rough });
  const uniforms: HullUniforms = { uDamage: { value: 0 }, uTime: { value: 0 }, uPaint: { value: paint ?? new THREE.Color() } };
  mat.userData.uniforms = uniforms;
  const machine = faction === 'machine', code = hullCode(machine, !!paint);
  mat.userData.code = code;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDamage = uniforms.uDamage;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uPaint = uniforms.uPaint;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvObjNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNormal;\nuniform float uDamage;\nuniform float uTime;\nuniform vec3 uPaint;\n${HULL_NOISE}\n${HULL_PANELS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${code.paint}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>${code.rough}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${code.glow}`);
  };
  mat.customProgramCacheKey = () => `hull-${faction}-${paint ? 'painted' : 'plain'}`;
  return mat as HullMaterial;
}

export interface ShipMaterials {
  hull: HullMaterial;
  dark: HullMaterial;
  canopy: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  eye: THREE.MeshBasicMaterial;
  all: THREE.Material[];
}

export function shipMaterials(faction: Faction, accentIndex: number): ShipMaterials {
  const machine = faction === 'machine';
  const acc = accentColor(accentIndex);
  const hull = machine ? hullMaterial('machineHull', faction, 0x6387a4, 0.76, 0.27, acc) : hullMaterial('fleetHull', faction, 0xd6d6cd, 0.3, 0.42, acc);
  const dark = machine ? hullMaterial('machineDark', faction, 0x232137, 0.68, 0.34) : hullMaterial('fleetDark', faction, 0x2a3848, 0.64, 0.37);
  const canopy = new THREE.MeshStandardMaterial({ fog: false,
    name: 'canopy', color: 0x0b4760, metalness: 0.78, roughness: 0.12, emissive: new THREE.Color(0x0a2030), emissiveIntensity: 0.2,
  });
  canopy.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${CANOPY_GLOW}`);
  };
  const accent = new THREE.MeshStandardMaterial({ fog: false, name: 'accent', color: acc, metalness: 0.28, roughness: 0.29, emissive: acc, emissiveIntensity: machine ? 0.95 : 0.39 });
  const glowC = new THREE.Color(machine ? 0xb43dff : 0x3fb8ff).multiplyScalar(3.6);
  const glow = new THREE.MeshBasicMaterial({ fog: false, name: machine ? 'glowMachine' : 'glowFleet', color: glowC });
  const eye = new THREE.MeshBasicMaterial({ fog: false, name: 'scannerRed', color: new THREE.Color(0xff0a3c).multiplyScalar(3.4) });
  return { hull, dark, canopy, accent, glow, eye, all: [hull, dark, canopy, accent, glow, eye] };
}

/** Cloak shimmer: fresnel rim, low alpha, slight vertex wobble. */
export function cloakMaterial(): THREE.ShaderMaterial & { uniforms: { uTime: { value: number }; uAlpha: { value: number } } } {
  return new THREE.ShaderMaterial({
    name: 'cloak',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 0.12 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec3 p = position + normal * (0.04 * sin(uTime * 9.0 + position.z * 3.0 + position.x * 2.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal); vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float f = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.5);
        gl_FragColor = vec4(vec3(0.55, 0.75, 1.0) * (f * 1.6 + 0.1), uAlpha + f * 0.25);
        ${GLOW_OUT}
      }`,
  }) as THREE.ShaderMaterial & { uniforms: { uTime: { value: number }; uAlpha: { value: number } } };
}
