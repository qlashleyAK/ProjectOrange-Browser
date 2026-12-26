import * as THREE from 'three';
import type { PropMaterial, Theme } from '@orange/shared';
import { SOLID_OUT } from '../render/output';

/** What the surfaces are made of. vr/volume.ts has a stand-in for headsets, with the same names. */
export const NOISE = /* glsl */ `
float pa_hash(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float pa_noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pa_hash(i), pa_hash(i + vec3(1,0,0)), f.x), mix(pa_hash(i + vec3(0,1,0)), pa_hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(pa_hash(i + vec3(0,0,1)), pa_hash(i + vec3(1,0,1)), f.x), mix(pa_hash(i + vec3(0,1,1)), pa_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float pa_fbm(vec3 p) { return pa_noise(p) * 0.5 + pa_noise(p * 2.1) * 0.3 + pa_noise(p * 4.7) * 0.2; }
// fw = noise cycles per pixel; octaves finer than a pixel settle to their mean instead of sparkling
float pa_noiseAA(vec3 x, float fw) { return mix(pa_noise(x), 0.5, smoothstep(0.25, 0.7, fw)); }
float pa_fbmAA(vec3 p, float fw) { return pa_noiseAA(p, fw) * 0.5 + pa_noiseAA(p * 2.1, fw * 2.1) * 0.3 + pa_noiseAA(p * 4.7, fw * 4.7) * 0.2; }
float pa_grid(vec2 uv, float cell, float w) {
  vec2 px = max(fwidth(uv), vec2(1e-4));
  vec2 f = fract(uv / cell) * cell; vec2 d = min(f, cell - f);
  vec2 ww = max(vec2(w), px);
  vec2 l = (1.0 - smoothstep(ww * 0.5, ww, d)) * (w / ww) * (1.0 - smoothstep(0.12, 0.35, px / cell));
  return max(l.x, l.y);
}
// box-filtered 50% square wave
float pa_stripe(float t) {
  float fw = max(fwidth(t), 1e-4);
  vec2 e = vec2(t - fw * 0.5, t + fw * 0.5);
  vec2 i = floor(e) * 0.5 + max(fract(e) - 0.5, 0.0);
  return clamp((i.y - i.x) / fw, 0.0, 1.0);
}
// coverage of a line w meters wide along the 0.5 contour of n: measured through n's slope so its width
// holds even where n is flat, never thinner than a pixel (dimmed to match instead)
float pa_contour(float n, float w, float pxw) {
  float wpx = 0.5 * w / pxw;
  float d = abs(n - 0.5) / max(fwidth(n), 1e-5);
  return clamp(max(wpx, 0.5) + 0.5 - d, 0.0, 1.0) * min(1.0, wpx * 2.0);
}
// blasted rock faces: each cell of a jittered lattice is a flat facet at its own tilt (the facet's slope, out in tilt).
// Returns (facet height in cell units, facet tone, F2 - F1 which runs to zero along the joints between facets).
vec3 pa_facets(vec3 p, out vec3 tilt) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0; vec3 id = i, rr = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 r = g + vec3(pa_hash(i + g), pa_hash(i + g + 17.3), pa_hash(i + g + 41.7)) * 0.8 + 0.1 - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = i + g; rr = r; } else if (d < d2) d2 = d;
  }
  tilt = vec3(pa_hash(id + 3.1), pa_hash(id + 7.9), pa_hash(id + 12.4)) - 0.5;
  return vec3(dot(-rr, tilt), pa_hash(id + 23.0), sqrt(d2) - sqrt(d1));
}
// view-space normal tilted by the screen-space slope of a height field in meters (Mikkelsen's bump)
vec3 pa_bump(vec3 pos, vec3 n, float h) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - grad);
}
`;

/**
 * At most one star per cell (so none straddles a border), `density` of cells lit. A star never shrinks below a
 * pixel: it spreads over one and dims to match, so distant stars fade out instead of sparkling.
 */
const STARS = /* glsl */ `
float pa_stars(vec2 p, float px, float density, float rad) {
  vec3 k = vec3(floor(p), 0.0);
  if (pa_hash(k + vec3(0.0, 0.0, 1.0)) > density) return 0.0;
  vec2 c = vec2(pa_hash(k + vec3(0.0, 0.0, 2.0)), pa_hash(k + vec3(0.0, 0.0, 3.0))) * 0.6 + 0.2;
  float r = rad * (0.6 + 0.8 * pa_hash(k + vec3(0.0, 0.0, 4.0)));
  float rr = max(r, px);
  float b = (1.0 - smoothstep(rr * 0.35, rr, length(fract(p) - c))) * (r * r) / (rr * rr);
  float m = pa_hash(k + vec3(0.0, 0.0, 5.0));
  return b * (0.25 + 1.5 * m * m * m) * (1.0 - smoothstep(0.25, 0.5, px));
}
`;

export type ArenaSurface =
  | 'metal' | 'rock' | 'hazard' | 'concrete' | 'plaster' | 'carpet' | 'tiles' | 'membrane' | 'fabric'
  | 'minerock' | 'dirt' | 'shotcrete' | 'timber' | 'grate' | 'steel' | 'bark' | 'moss';
type GrainAxis = 'x' | 'y' | 'z';

export interface ArenaMatOpts {
  name: string; color: number; surface: ArenaSurface; metal?: number; rough?: number; panel?: number; emissive?: number; emissiveIntensity?: number;
  /** texture in the mesh's own space, so the pattern rides along with moving fixtures */
  objectSpace?: boolean;
  /** concrete only: dark oil stains on upward faces */
  stains?: boolean;
  /** minerock only: ore veins glowing in `accent`, at this strength */
  veins?: number;
  /** grate only: light from below glowing through the gaps in `accent` */
  glow?: boolean;
  accent?: number;
  /** scale of the surface's procedural bump (0 = flat shading from the geometry alone) */
  bump?: number;
  /** timber and bark: the world axis the grain runs along */
  grain?: GrainAxis;
}

const GRAIN: Record<GrainAxis, string> = {
  x: 'vec3(vWPos.x * 0.12, vWPos.y * 4.0, vWPos.z * 4.0)',
  y: 'vec3(vWPos.x * 4.0, vWPos.y * 0.12, vWPos.z * 4.0)',
  z: 'vec3(vWPos.x * 4.0, vWPos.y * 4.0, vWPos.z * 0.12)',
};

/** Per-surface detail, modulating `diffuseColor` and setting `detail` (roughness wobble) and `height` (bump). */
export function surfaceGlsl(o: ArenaMatOpts, panel: string): string {
  switch (o.surface) {
    case 'minerock': return `
      // blasted rock: tilted facets with dark joints between them, broad tone, strata, grit, seepage down the walls
      float n1 = pa_fbmAA(vWPos * 0.07, pxw * 0.07);
      float n2 = pa_fbmAA(vWPos * 0.45 + 7.0, pxw * 0.45);
      float n3 = pa_noiseAA(vWPos * 2.3 + 3.0, pxw * 2.3);
      const float CELL = 3.4;
      vec3 fw3 = vec3(pa_noise(vWPos * 0.21 + 1.0), pa_noise(vWPos * 0.21 + 6.0), pa_noise(vWPos * 0.21 + 11.0)) - 0.5;
      vec3 tilt;
      vec3 fc = pa_facets(vWPos / CELL + fw3 * 1.1, tilt);
      float sharp = 1.0 - smoothstep(0.03, 0.12, pxw / CELL);
      // only some facet edges open into joints
      float joint = (1.0 - smoothstep(0.0, max(0.08, pxw * 1.5), fc.z * CELL * 0.5)) * sharp
        * smoothstep(0.58, 0.8, pa_noise(vWPos * 0.09 + 50.0));
      float sy = vWPos.y * 0.16 + dot(vWPos.xz, vec2(0.05, 0.03)) + n1 * 2.5;
      float sfw = fwidth(sy);
      float strata = mix(0.5 + 0.5 * sin(sy * 6.2832), 0.5, smoothstep(0.15, 0.5, sfw));
      float band = mix(pa_hash(vec3(floor(sy), 1.0, 2.0)), 0.5, smoothstep(0.1, 0.4, sfw));
      diffuseColor.rgb *= 0.5 + 0.8 * n1;
      diffuseColor.rgb *= mix(1.0, 0.86 + 0.26 * fc.y, sharp);
      diffuseColor.rgb *= 0.86 + 0.24 * n2;
      diffuseColor.rgb *= 0.9 + 0.16 * n3;
      diffuseColor.rgb *= 0.9 + 0.12 * strata + 0.2 * (band - 0.5);
      diffuseColor.rgb *= 1.0 - joint * 0.55;
      float wet = smoothstep(0.58, 0.78, pa_fbm(vec3(vWPos.x * 0.22, vWPos.y * 0.018, vWPos.z * 0.22) + 5.0)) * (1.0 - dom.y);
      diffuseColor.rgb *= 1.0 - wet * 0.35;
      detail = n2 * 0.6 + fc.y * 0.3 - wet * 1.6 - joint * 0.3;
      // facets step at their edges, which a derivative bump would draw as dotted seams; their slope goes in whole
      slope = tilt * 0.36 * sharp;
      height = (n2 - 0.5) * 0.25 + n3 * 0.05 - joint * 0.06;
      ${o.veins ? `
      // ore veins: two sets of jagged, wandering planar seams in patches, pinching and swelling, glowing hottest in pockets.
      // 0.5 + 0.5 * (triangle wave) only touches 0.5 at its troughs, so each period holds one seam
      vec3 vw = vec3(pa_noise(vWPos * 0.09 + 3.0), pa_noise(vWPos * 0.09 + 8.0), pa_noise(vWPos * 0.09 + 13.0)) - 0.5;
      vec3 vq = vWPos + vw * 5.0 + (pa_noise(vWPos * 0.4 + 21.0) - 0.5) * 0.9;
      float t1 = abs(fract(dot(vq, vec3(0.62, 0.55, 0.56)) / 16.0) - 0.5) * 2.0;
      float t2 = abs(fract(dot(vq, vec3(-0.45, 0.4, 0.8)) / 7.0) - 0.5) * 2.0;
      float swell = 0.3 + 1.3 * pa_noise(vWPos * 0.15 + 2.0);
      float seam = pa_contour(0.5 + 0.5 * t1, 0.4 * swell, pxw) * smoothstep(0.42, 0.6, pa_noise(vWPos * 0.035 + 17.0));
      float stringer = pa_contour(0.5 + 0.5 * t2, 0.12 * swell, pxw) * smoothstep(0.55, 0.7, pa_noise(vWPos * 0.07 + 29.0));
      float vein = max(seam, stringer * 0.8);
      float hot = smoothstep(0.6, 0.85, pa_noise(vWPos * 0.08 + 5.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.3, vein);
      totalEmissiveRadiance += pa_accent * vein * (0.15 + 1.6 * hot * hot);
      // A broad cool mineral stain continues beyond each sharp fracture.
      float spill = exp(-t1 * 10.) * smoothstep(.42,.61,pa_noise(vWPos*.035+17.));
      totalEmissiveRadiance += pa_accent * spill * (.018 + .12*hot);
      diffuseColor.rgb *= mix(vec3(.49,.63,.81), vec3(1.25,1.16,1.), smoothstep(.26,.71,n1));
      detail -= vein * 1.5;
      height -= vein * 0.05;` : ''}`;
    case 'dirt': return `
      // slate gravel: lumps, coarse and fine grit, puddles in the low spots inside a damp rim
      float big = pa_fbm(vWPos * 0.045);
      float mid = pa_fbmAA(vWPos * 0.4, pxw * 0.4);
      float g1 = pa_noiseAA(vWPos * 2.2, pxw * 2.2);
      float g2 = pa_noiseAA(vWPos * 5.3 + 4.0, pxw * 5.3);
      float low = pa_fbm(vWPos * 0.05 + 9.0) - mid * 0.06;
      float pud = smoothstep(0.68, 0.71, low) * dom.y;
      float damp = smoothstep(0.56, 0.68, low) * dom.y * (1.0 - pud);
      diffuseColor.rgb *= 0.62 + 0.55 * big;
      diffuseColor.rgb *= 0.84 + 0.26 * mid;
      diffuseColor.rgb *= 0.82 + 0.18 * g1 + 0.16 * smoothstep(0.55, 0.8, g2);
      diffuseColor.rgb *= 1.0 - damp * 0.3;
      diffuseColor.rgb *= 1.0 - pud * 0.45;
      detail = mid - damp - pud * 3.0;
      height = ((mid - 0.5) * 0.3 + g1 * 0.05 + g2 * 0.03) * (1.0 - pud);`;
    case 'shotcrete': return `
      // sprayed concrete over rock: soft lumps, rebound speckle, damp patches and drips, no seams
      float big = pa_fbm(vWPos * 0.05);
      float mid = pa_fbmAA(vWPos * 0.38, pxw * 0.38);
      float fine = pa_noiseAA(vWPos * 3.4, pxw * 3.4);
      float damp = smoothstep(0.55, 0.8, pa_fbm(vec3(vWPos.x * 0.09, vWPos.y * 0.025, vWPos.z * 0.09) + 13.0)) * (1.0 - dom.y);
      float drip = smoothstep(0.62, 0.85, pa_noiseAA(vec3(vWPos.x * 0.9, vWPos.y * 0.04, vWPos.z * 0.9), pxw * 0.9)) * (1.0 - dom.y);
      diffuseColor.rgb *= 0.6 + 0.55 * big;
      diffuseColor.rgb *= 0.8 + 0.32 * mid;
      diffuseColor.rgb *= 0.9 + 0.16 * fine;
      diffuseColor.rgb *= 1.0 - damp * 0.4 - drip * 0.25;
      detail = mid - damp * 1.2;
      height = (mid - 0.5) * 0.7 + (big - 0.5) * 1.2 + fine * 0.04;`;
    case 'steel': return `
      // seamless worn steel: mottled paint, grime streaking down the sides, scuffed speckle
      float m1 = pa_fbmAA(vWPos * 0.3, pxw * 0.3);
      float streak = pa_noiseAA(vec3(vWPos.x * 1.6, vWPos.y * 0.07, vWPos.z * 1.6), pxw * 1.6);
      float speck = pa_noiseAA(vWPos * 5.5 + 2.0, pxw * 5.5);
      diffuseColor.rgb *= 0.78 + 0.34 * m1;
      diffuseColor.rgb *= 1.0 - smoothstep(0.55, 0.9, streak) * 0.35 * (1.0 - dom.y);
      diffuseColor.rgb *= 0.94 + 0.1 * speck;
      detail = m1 * 0.6 + streak * 0.3 + speck * 0.2;
      height = (m1 - 0.5) * 0.03 + speck * 0.01;`;
    case 'timber': return `
      // weathered grey timber: grain and drying checks along the member, grime in patches
      vec3 gq = ${GRAIN[o.grain ?? 'y']};
      float grain = pa_noiseAA(gq, pxw * 4.0);
      float grain2 = pa_noiseAA(gq * vec3(2.0, 2.3, 2.3) + 5.0, pxw * 9.0);
      float chk = abs(pa_noise(gq * 0.45 + 9.0) - 0.5);
      float kfw = fwidth(chk) + 1e-4;
      float check = (1.0 - smoothstep(0.02, 0.02 + kfw * 1.5, chk)) * (1.0 - smoothstep(0.03, 0.1, kfw));
      diffuseColor.rgb *= 0.78 + 0.3 * grain;
      diffuseColor.rgb *= 0.92 + 0.12 * grain2;
      diffuseColor.rgb *= 1.0 - check * 0.5;
      diffuseColor.rgb *= 0.82 + 0.3 * pa_fbm(vWPos * 0.15);
      detail = 0.55 + grain * 0.3;
      height = grain * 0.03 - check * 0.05;`;
    case 'bark': return `
      // dark wet bark: deep furrows along the limb, knotholes, moss in the cracks
      vec3 gq = ${GRAIN[o.grain ?? 'y']};
      float furrow = pa_noiseAA(gq, pxw * 4.0);
      float furrow2 = pa_noiseAA(gq * vec3(2.4, 2.1, 2.1) + 4.0, pxw * 9.0);
      float plate = pa_fbmAA(vWPos * 0.18 + 3.0, pxw * 0.18);
      float knot = smoothstep(0.78, 0.88, pa_noiseAA(vWPos * 0.55 + 11.0, pxw * 0.55));
      float moss = smoothstep(0.55, 0.8, pa_fbm(vWPos * 0.22 + 19.0)) * (0.35 + 0.65 * (1.0 - furrow));
      diffuseColor.rgb *= 0.55 + 0.7 * plate;
      diffuseColor.rgb *= 0.62 + 0.5 * furrow;
      diffuseColor.rgb *= 0.88 + 0.18 * furrow2;
      diffuseColor.rgb *= 1.0 - knot * 0.45;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.22, 0.17), moss * 0.7);
      float spores = smoothstep(.64,.8,plate) * smoothstep(.54,.75,furrow2);
      totalEmissiveRadiance += vec3(.025,.36,.29) * spores;
      detail = 0.45 + furrow * 0.4 - moss * 0.5;
      height = (furrow - 0.5) * 0.12 + (furrow2 - 0.5) * 0.04 - knot * 0.08 + moss * 0.03;`;
    case 'moss': return `
      // moss over damp earth: broad glades and hollows that melt into each other, fine tufts and litter up close
      float big = pa_fbm(vWPos * 0.021);
      float mid = pa_fbmAA(vWPos * 0.19, pxw * 0.19);
      float tuft = pa_noiseAA(vWPos * 1.5 + 15.0, pxw * 1.5);
      float blade = pa_noiseAA(vWPos * vec3(5.2, 1.4, 5.2) + 2.0, pxw * 5.2);
      float glade = smoothstep(0.3, 0.68, big * 0.75 + mid * 0.25);
      float wet = smoothstep(0.6, 0.76, pa_fbm(vWPos * 0.043 + 8.0)) * dom.y;
      vec3 earth = vec3(0.36, 0.44, 0.52), green = vec3(0.52, 0.98, 0.72);
      diffuseColor.rgb *= mix(earth, green, glade * (0.55 + 0.45 * tuft));
      diffuseColor.rgb *= 0.72 + 0.4 * mid;
      diffuseColor.rgb *= 0.74 + 0.28 * tuft + 0.24 * blade;
      diffuseColor.rgb *= 1.0 - wet * 0.45;
      // spores catch the moon in the thick of a glade
      totalEmissiveRadiance += vec3(0.004, 0.034, 0.03) * glade * glade * smoothstep(0.62, 0.9, tuft);
      detail = 0.55 + tuft * 0.25 - wet * 1.7;
      height = (mid - 0.5) * 0.5 + (tuft - 0.5) * 0.16 + blade * 0.05;`;
    case 'grate': return `
      // flat-bar grating: dark gaps, averaged out far away
      vec2 gpx = max(fwidth(puv), vec2(1e-4));
      float bars = mix(pa_grid(puv, 1.1, 0.28), 0.44, smoothstep(0.12, 0.35, max(gpx.x, gpx.y) / 1.1));
      diffuseColor.rgb *= mix(0.07, 1.0, bars);
      detail = 0.35 + bars * 0.3;
      ${o.glow ? 'totalEmissiveRadiance += pa_accent * (1.0 - bars) * dom.y;' : ''}`;
    case 'rock': return `
      float n1 = pa_fbmAA(vWPos * 0.12, pxw * 0.12);
      float n2 = pa_fbmAA(vWPos * 0.9 + 7.0, pxw * 0.9);
      diffuseColor.rgb *= 0.6 + 0.6 * n1;
      diffuseColor.rgb *= 0.85 + 0.3 * n2;
      float strata = 0.5 + 0.5 * sin(vWPos.y * 0.7 + n1 * 6.0);
      diffuseColor.rgb *= 0.9 + 0.12 * strata;
      detail = n2;`;
    case 'hazard': return `
      float s = pa_stripe((vWPos.x + vWPos.y + vWPos.z) * 0.25);
      diffuseColor.rgb = mix(vec3(0.02), diffuseColor.rgb, s);`;
    case 'concrete': return `
      float big = pa_fbm(vWPos * 0.035);
      float mid = pa_fbmAA(vWPos * 0.25, pxw * 0.25);
      float pores = pa_noiseAA(vWPos * 2.3, pxw * 2.3);
      // rain streaks run down walls, not across floors
      float streak = pa_noiseAA(vec3(vWPos.x * 0.35, vWPos.y * 0.025, vWPos.z * 0.35), pxw * 0.35) * (1.0 - dom.y);
      float seams = pa_grid(puv, ${panel}, 0.08);
      diffuseColor.rgb *= 0.72 + 0.4 * big;
      diffuseColor.rgb *= 0.88 + 0.2 * mid;
      diffuseColor.rgb *= 0.92 + 0.12 * pores;
      diffuseColor.rgb *= 1.0 - smoothstep(0.55, 0.8, streak) * 0.25;
      diffuseColor.rgb *= 1.0 - seams * 0.25;
      detail = mid;
      ${o.stains ? `
      float oil = smoothstep(0.6, 0.7, pa_fbm(vWPos * 0.06 + 3.0)) * dom.y;
      diffuseColor.rgb *= 1.0 - oil * 0.55;
      detail -= oil * 1.2;` : ''}`;
    case 'plaster': return `
      float big = pa_fbm(vWPos * 0.05);
      float fine = pa_noiseAA(vWPos * 1.3, pxw * 1.3);
      float damp = smoothstep(0.55, 0.85, pa_fbm(vec3(vWPos.x * 0.08, vWPos.y * 0.03, vWPos.z * 0.08) + 11.0));
      diffuseColor.rgb *= 0.85 + 0.25 * big;
      diffuseColor.rgb *= 0.95 + 0.08 * fine;
      diffuseColor.rgb *= 1.0 - damp * 0.35;
      detail = 0.5 + fine * 0.3;`;
    case 'carpet': return `
      // 4 m carpet tiles laid in alternating pile directions read as a faint checker
      float sx = pa_stripe(vWPos.x / 8.0), sz = pa_stripe(vWPos.z / 8.0);
      float chk = sx + sz - 2.0 * sx * sz;
      float pile = pa_noiseAA(vWPos * 3.1, pxw * 3.1);
      float stain = smoothstep(0.6, 0.75, pa_fbm(vWPos * 0.05 + 5.0));
      diffuseColor.rgb *= 0.9 + 0.12 * chk;
      diffuseColor.rgb *= 0.85 + 0.25 * pile;
      diffuseColor.rgb *= 1.0 - stain * 0.4;
      detail = 0.6;`;
    case 'tiles': return `
      // 6 m drop-ceiling tiles on dark T-bars; some missing (the plenum shows through), some water-stained
      float bars = pa_grid(vWPos.xz, 6.0, 0.35);
      float h = pa_hash(vec3(floor(vWPos.xz / 6.0), 7.0));
      float far = smoothstep(0.1, 0.3, pxw / 6.0);
      float missing = step(h, 0.1) * (1.0 - far);
      float stained = step(0.82, h) * (1.0 - far);
      diffuseColor.rgb *= 1.0 - missing * 0.85;
      diffuseColor.rgb *= 1.0 - stained * 0.22;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.18), bars * 0.8);
      diffuseColor.rgb *= 0.9 + 0.15 * pa_noiseAA(vWPos * 2.0, pxw * 2.0);
      detail = 0.5;`;
    case 'membrane': return `
      // tar-and-gravel roofing in 14 m sheets of slightly different age, lap seams, puddles
      float big = pa_fbm(vWPos * 0.03);
      float gravel = pa_noiseAA(vWPos * 1.9, pxw * 1.9);
      float gravel2 = pa_noiseAA(vWPos * 4.3 + 2.0, pxw * 4.3);
      float sheet = mix(pa_hash(vec3(floor(vWPos.xz / 14.0), 2.0)), 0.5, smoothstep(0.1, 0.3, pxw / 14.0));
      float seam = pa_grid(vWPos.xz, 14.0, 0.25);
      float puddle = smoothstep(0.66, 0.74, pa_fbm(vWPos * 0.045 + 9.0));
      diffuseColor.rgb *= 0.75 + 0.35 * big;
      diffuseColor.rgb *= 0.85 + 0.2 * sheet;
      diffuseColor.rgb *= 0.8 + 0.15 * gravel + 0.15 * gravel2;
      diffuseColor.rgb *= 1.0 - seam * 0.3;
      diffuseColor.rgb *= 1.0 - puddle * 0.45;
      detail = gravel - puddle * 1.5;`;
    case 'fabric': return `
      diffuseColor.rgb *= 0.85 + 0.2 * pa_noiseAA(vWPos * 2.7, pxw * 2.7);
      diffuseColor.rgb *= 0.85 + 0.3 * pa_fbm(vWPos * 0.09);
      detail = 0.7;`;
    case 'metal': return `
      // cladding: tall plates between standing ribs, with milled lips along the joints. A few plates are louvred
      // vents. Tone varies by plate only a little, so a hall reads as one wall instead of a mosaic.
      vec2 size = vec2(3.4, 5.2) * ${panel};
      float side3 = dom.x * 3.0 + dom.y * 5.0;
      vec2 pl = puv / size;
      float column = floor(pl.x);
      pl.y += 0.5 * mod(column, 2.0);
      vec2 id = floor(pl), pf = fract(pl);
      vec2 away = min(pf, 1.0 - pf) * size;
      float e = min(away.x, away.y);
      vec2 fwq = max(fwidth(puv), vec2(1e-4));
      float aa = max(fwq.x, fwq.y);
      float close = 1.0 - smoothstep(0.08, 0.5, aa);
      float keep = 1.0 - smoothstep(0.12, 0.35, aa / size.y);
      float tone = pa_hash(vec3(id, side3));
      float seam = (1.0 - smoothstep(0.05, 0.07 + aa, e)) * min(1.0, 0.16 / aa) * keep;
      // the ribs: a broad raised bar down every other joint
      float bar = abs(abs(puv.x / size.x) - 2.0 * floor(abs(puv.x / size.x) * 0.5 + 0.5)) * size.x;
      float rib = (1.0 - smoothstep(0.7, 0.72 + aa, bar)) * keep;
      float shade = (1.0 - smoothstep(0.72, 2.6, bar)) * (1.0 - rib) * keep;
      float lip = (1.0 - smoothstep(0.03, 0.05 + aa, abs(e - 0.17))) * close * (1.0 - rib);
      float grime = pa_fbmAA(vWPos * 0.09, pxw * 0.09);
      float scuff = pa_noiseAA(vWPos * 1.9 + 4.0, pxw * 1.9);
      float streak = pa_noiseAA(vec3(vWPos.x * 0.9, vWPos.y * 0.05, vWPos.z * 0.9), pxw * 0.9) * (1.0 - dom.y);
      float vent = step(0.86, tone) * smoothstep(0.4, 0.42 + aa, e) * keep;
      float slat = pa_stripe(puv.y / 0.62);
      diffuseColor.rgb *= 0.9 + 0.16 * mix(0.5, tone, keep);
      diffuseColor.rgb *= 0.66 + 0.55 * grime;
      diffuseColor.rgb *= 0.93 + 0.12 * scuff;
      diffuseColor.rgb *= 1.0 - smoothstep(0.55, 0.85, streak) * 0.22;
      diffuseColor.rgb *= 1.0 - vent * mix(0.42, 0.75 * slat, close);
      diffuseColor.rgb *= 1.0 - seam * 0.6 * (1.0 - rib);
      diffuseColor.rgb *= 1.0 + rib * 0.42 - shade * 0.3;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.7 + 0.012, lip * (0.35 + 0.65 * scuff));
      float bolt = (1.0 - smoothstep(0.05, 0.07 + aa, length(away - 0.42))) * close;
      diffuseColor.rgb *= 1.0 - bolt * 0.55;
      detail = 0.35 + grime * 0.4 + scuff * 0.25 + seam * 0.6 - lip * 0.8;
      height = -seam * 0.03 + rib * 0.08 + lip * 0.015 - vent * slat * 0.05 * close;`;
  }
}

/** Triplanar material for arena geometry (no UVs); world-space unless `objectSpace`. */
export function arenaMaterial(o: ArenaMatOpts): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    name: o.name, color: o.color, metalness: o.metal ?? (o.surface === 'rock' ? 0.05 : 0.55), roughness: o.rough ?? (o.surface === 'rock' ? 0.92 : 0.6),
    emissive: o.emissive ?? 0x000000, emissiveIntensity: o.emissiveIntensity ?? 1,
  });
  // a headset draws the same surface its own way (vr/lite.ts)
  mat.userData.arena = o;
  const panel = (o.panel ?? 3).toFixed(2);
  const space = o.objectSpace
    ? 'vWPos = position;\nvWNormal = normalize(normal);'
    : 'vWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * normal);';
  const accented = !!(o.veins || o.glow);
  const accent = new THREE.Color(o.accent ?? 0xffffff).multiplyScalar(o.veins ?? 1);
  mat.onBeforeCompile = (shader) => {
    if (accented) shader.uniforms.pa_accent = { value: accent };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${space}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;\n${accented ? 'uniform vec3 pa_accent;\n' : ''}${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 an = abs(vWNormal); vec3 tw = an / (an.x + an.y + an.z);
        vec3 dom = step(vec3(max(max(an.x, an.y), an.z)), an);
        vec2 puv = dom.x > 0.5 ? vWPos.zy : dom.y > 0.5 ? vWPos.xz : vWPos.xy;
        vec3 fwp = fwidth(vWPos);
        float pxw = max(max(fwp.x, fwp.y), fwp.z);
        float detail = 0.0;
        float height = 0.0;
        vec3 slope = vec3(0.0);
        ${surfaceGlsl(o, panel)}
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (detail - 0.5) * 0.3, 0.05, 1.0);
      `);
    if (o.bump) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = pa_bump(-vViewPosition, normal, height * ${o.bump.toFixed(2)});
        vec3 vslope = (viewMatrix * vec4(slope, 0.0)).xyz;
        normal = normalize(normal - (vslope - normal * dot(vslope, normal)) * ${o.bump.toFixed(2)});
      `);
    }
  };
  // the accent is a uniform, so every accent shares one program
  mat.customProgramCacheKey = () => `arena-${o.surface}-${panel}${o.objectSpace ? '-obj' : ''}${o.stains ? '-stains' : ''}`
    + `${o.veins ? '-veins' : ''}${o.glow ? '-glow' : ''}${o.bump ? `-b${o.bump}` : ''}${o.grain ? `-g${o.grain}` : ''}`;
  return mat;
}

// Directional sky shared by window glass and the exterior. Intersect two
// distant cylindrical skylines so adjacent panes have continuous parallax.
function skyline(forest: boolean, boundary: boolean, clock: THREE.IUniform<number>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: forest ? 'polar-night' : 'meridian-dusk',
    uniforms: { uSeconds: clock },
    // Office glazing sits just inside the structural walls, often 300 m away.
    polygonOffset: !boundary, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec3 vW; varying vec3 vN;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        vW = w.xyz; vN = normal;
        gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uSeconds;
      varying vec3 vW; varying vec3 vN;
      ${NOISE}
      ${STARS}
      vec3 district(vec3 bg, vec3 dir, float radius, float density, float seed) {
        vec2 view = dir.xz / max(.0001, length(dir.xz));
        float b = dot(cameraPosition.xz, view);
        float t = sqrt(max(0., b*b + radius*radius-dot(cameraPosition.xz,cameraPosition.xz))) - b;
        vec2 at = cameraPosition.xz + view*t;
        vec2 uv = vec2((atan(at.y,at.x)/6.2831853+.5)*density, (cameraPosition.y + t*dir.y/max(.001,length(dir.xz)))/radius);
        float col = floor(uv.x);
        float id = pa_hash(vec3(col,seed,5.1));
        float roof = .065 + id*id*.43 + .07*sin(col*1.7);
        float dx = abs(fract(uv.x)-.5);
        float top = roof - .055*step(.31,dx);
        vec2 pane = uv*vec2(10.,96.);
        vec2 fw = fwidth(pane);
        float pixels = 1.-smoothstep(.42,1.,max(fw.x,fw.y));
        vec2 margins = abs(fract(pane)-.5);
        float light = step(.71,pa_hash(vec3(floor(pane),seed)));
        float windowMask = (1.-smoothstep(.22,.39,max(margins.x,margins.y)));
        vec3 lit = mix(vec3(.08,.57,.95),vec3(.85,.31,.65),id);
        vec3 block = mix(vec3(.018,.033,.078),vec3(.004,.009,.028),seed) * (.7+.5*id);
        block += lit * mix(.085,windowMask*light,pixels) * (.29+.28*seed);
        block += lit * .7 * (1.-smoothstep(.001,.005,abs(uv.y-top+.012))) * step(.6,id);
        float tower = (1.-smoothstep(.449,.459,dx))*(1.-smoothstep(top-.002,top+.002,uv.y));
        return mix(bg,block,tower * (1.-smoothstep(.55,.77,abs(dir.y))));
      }
      void main() {
        vec3 dir = normalize(vW - cameraPosition);
        vec2 q = vec2(atan(dir.x,dir.z), asin(clamp(dir.y,-1.,1.))) * 48.;
        float px = max(fwidth(q.x), fwidth(q.y));
        float stars = pa_stars(q,px,.41,.057) + .45*pa_stars(q*2.4+16.,px*2.4,.24,.053);
        float cloud = pa_fbm(dir*vec3(5.,9.,5.)+uSeconds*.004);
        float haze = exp(-abs(dir.y)*4.2);
        vec3 col = vec3(.004,.009,.032) + vec3(.025,.058,.127)*cloud*cloud;
        col += vec3(.79,.89,1.) * stars * smoothstep(-.08,.35,dir.y);
        ${forest ? `
        col += vec3(.016,.058,.071)*haze;
        vec3 moon = normalize(vec3(-.45,.52,-.72));
        float r = length(dir-moon);
        float lunar = 1.-smoothstep(.109,.112,r);
        col += vec3(.36,.57,1.)*(exp(-r*8.)+.24*exp(-r*2.1));
        col = mix(col,vec3(.72,.88,1.)*(1.64-.71*pa_fbm(dir*54.)),lunar);
        float wave = .38+.11*sin(dir.x*6.+dir.z*3.+uSeconds*.13)+.17*(cloud-.5);
        float ribbon = dir.y-wave;
        float rays = pa_noise(vec3(dir.xz*93.,uSeconds*.04));
        col += mix(vec3(.027,.41,.27),vec3(.17,.055,.39),smoothstep(.0,.32,ribbon))
             * exp(-abs(ribbon)*6.2)*smoothstep(-.07,.035,ribbon)*(.21+.79*rays);
        ` : `
        col += mix(vec3(.13,.06,.26), vec3(.39,.077,.178), cloud)*haze;
        col += vec3(.27,.13,.47)*cloud*cloud*exp(-abs(dir.y-.23)*6.);
        col = district(col,dir,920.,118.,.17);
        col = district(col,dir,525.,71.,.93);
        col = mix(col,vec3(.007,.012,.035),1.-smoothstep(-.59,-.15,dir.y));
        `}
        ${boundary ? `
        vec2 uv = abs(vN.y) > .5 ? vW.xz : (abs(vN.x) > .5 ? vW.zy : vW.xy);
        col += vec3(.09,.27,.52)*pa_grid(uv,10.,.14)*(1.-smoothstep(8.,48.,distance(cameraPosition,vW)));
        ` : ''}
        gl_FragColor = vec4(col,1.);
        ${SOLID_OUT}
      }`,
  });
}

export function glowMaterial(color: number, intensity: number, name = 'glow'): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ name, color: new THREE.Color(color).multiplyScalar(intensity) });
}

/** Lit from inside: each facet glows by how edge-on it is, so the shards keep their planes instead of going flat. */
export const CRYSTAL_GLOW = `
        float graze = 1. - abs(dot(normalize(vViewPosition), normal));
        float plane = .5 + .5 * dot(normal, vec3(.28, .84, .46));
        totalEmissiveRadiance *= .1 + .34 * plane * plane + 1.25 * pow(graze, 3.);
        totalEmissiveRadiance += vec3(.5) * pow(graze, 7.);`;
function crystalMaterial(color: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    name: 'p-crystal', color, metalness: 0.15, roughness: 0.12, emissive: color, emissiveIntensity: 1.5, flatShading: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .45;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${CRYSTAL_GLOW}`);
  };
  mat.customProgramCacheKey = () => 'arena-crystal';
  return mat;
}

type SurfaceSpec = { color: number; surface: ArenaSurface; panel: number; metal: number; rough: number; stains?: boolean; veins?: number; bump?: number };
const MINE_ROCK: SurfaceSpec = { color: 0x50586b, surface: 'minerock', panel: 3, metal: 0.04, rough: 0.86, veins: 1, bump: 1 };
const DIRT: SurfaceSpec = { color: 0x3f4146, surface: 'dirt', panel: 3, metal: 0.02, rough: 0.95, bump: 1 };
const THEME_COLORS: Record<Theme, SurfaceSpec> = {
  mine: MINE_ROCK,
  works: { color: 0x545768, surface: 'shotcrete', panel: 3, metal: 0.02, rough: 0.9, bump: 1 },
  cave: { ...MINE_ROCK, color: 0x55575f, veins: 1.6 },
  drift: { ...MINE_ROCK, veins: 0.5 },
  refinery: { color: 0x5a6788, surface: 'metal', panel: 4, metal: 0.6, rough: 0.55, bump: 1 },
  industrial: { color: 0x6b566c, surface: 'metal', panel: 3, metal: 0.65, rough: 0.6, bump: 1 },
  hangar: { color: 0x7e868f, surface: 'metal', panel: 5, metal: 0.5, rough: 0.45, bump: 1 },
  reactor: { color: 0x4a6e6c, surface: 'metal', panel: 2.5, metal: 0.7, rough: 0.5, bump: 1 },
  rock: { color: 0x565a66, surface: 'minerock', panel: 3, metal: 0.04, rough: 0.9, bump: 1 },
  machinery: { color: 0x5f676d, surface: 'metal', panel: 3.5, metal: 0.6, rough: 0.65, bump: 1 },
  tunnel: { color: 0x5a626d, surface: 'metal', panel: 2, metal: 0.55, rough: 0.6, bump: 1 },
  sewer: { color: 0x3d4440, surface: 'shotcrete', panel: 3, metal: 0.02, rough: 0.7, bump: 1 },
  office: { color: 0x62667c, surface: 'plaster', panel: 4, metal: 0, rough: 0.85 },
  garage: { color: 0x66686b, surface: 'concrete', panel: 6, metal: 0.02, rough: 0.9 },
  roof: { color: 0x45474b, surface: 'membrane', panel: 4, metal: 0.02, rough: 0.9 },
  shaft: { color: 0x5c5f63, surface: 'concrete', panel: 4, metal: 0.02, rough: 0.88 },
  forest: { color: 0x3e4a40, surface: 'moss', panel: 8, metal: 0, rough: 0.96, bump: 1 },
};

export type WallPart = 'wall' | 'floor' | 'ceiling';
/** Where a theme's floor or ceiling differs from its walls; 'sky' is the rooftop's starry box. */
const THEME_PARTS: Partial<Record<Theme, Partial<Record<WallPart, SurfaceSpec | 'sky'>>>> = {
  refinery: { floor: THEME_COLORS.rock, ceiling: THEME_COLORS.rock },
  office: {
    floor: { color: 0x27364c, surface: 'carpet', panel: 4, metal: 0, rough: 0.95 },
    ceiling: { color: 0x74777a, surface: 'tiles', panel: 6, metal: 0, rough: 0.9 },
  },
  garage: { floor: { color: 0x58595c, surface: 'concrete', panel: 6, metal: 0.02, rough: 0.85, stains: true } },
  roof: { wall: 'sky', ceiling: 'sky' },
  mine: { floor: DIRT },
  works: { floor: { color: 0x47494d, surface: 'concrete', panel: 8, metal: 0.02, rough: 0.85, stains: true }, ceiling: MINE_ROCK },
  drift: { floor: DIRT },
  sewer: { floor: { ...DIRT, color: 0x383d3e } },
  forest: { wall: 'sky', ceiling: 'sky' },
};

export class ArenaMaterials {
  readonly clock = { value: 0 };
  private cache = new Map<string, THREE.Material>();

  private get<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.cache.get(key) as T | undefined;
    if (!m) { m = make(); this.cache.set(key, m); }
    return m;
  }

  /** The landmark accent colors the ore veins in each room. */
  wall(theme: Theme, part: WallPart, floorY = 0, accent = 0xffffff): THREE.Material {
    const spec = THEME_PARTS[theme]?.[part] ?? THEME_COLORS[theme];
    if (spec === 'sky') return this.get(`sky-box-${floorY}-${theme}`, () => skyline(theme === 'forest', true, this.clock));
    const key = `wall-${spec.surface}-${spec.color.toString(16)}-${spec.panel}${spec.stains ? '-s' : ''}${spec.veins ? `-v${spec.veins}-${accent.toString(16)}` : ''}`;
    return this.get(key, () => arenaMaterial({ name: key, ...spec, accent }));
  }

  /** `grain` is the world axis a timber member runs along. */
  prop(m: PropMaterial, emissive?: number, moving = false, color?: number, grain: GrainAxis = 'y'): THREE.Material {
    const sp = moving ? '-obj' : '';
    switch (m) {
      case 'timber': return this.get(`p-timber-${grain}`, () => arenaMaterial({ name: 'p-timber', color: 0x58595b, surface: 'timber', metal: 0, rough: 0.9, grain, bump: 1 }));
      case 'grate': return this.get(`p-grate-${emissive ?? 'dark'}${sp}`, () => arenaMaterial({
        name: 'p-grate', color: 0x5a5f66, surface: 'grate', metal: 0.7, rough: 0.5, glow: emissive !== undefined, accent: emissive, objectSpace: moving,
      }));
      case 'ore': {
        const c = emissive ?? 0x9fd8ff;
        return this.get(`p-ore-${c}${sp}`, () => arenaMaterial({
          name: 'p-ore', color: 0x575a60, surface: 'minerock', metal: 0.05, rough: 0.85, accent: c, veins: 1.3, bump: 1, objectSpace: moving,
        }));
      }
      case 'metal': return this.get(`p-metal${sp}`, () => arenaMaterial({ name: 'p-metal', color: 0x6b7179, surface: 'metal', panel: 2, metal: 0.7, rough: 0.45, objectSpace: moving }));
      case 'darkMetal': return this.get(`p-dark${sp}`, () => arenaMaterial({ name: 'p-dark', color: 0x2e3238, surface: 'metal', panel: 1.5, metal: 0.75, rough: 0.5, objectSpace: moving }));
      case 'rock': return this.get(`p-rock${sp}`, () => arenaMaterial({ name: 'p-rock', color: 0x50586b, surface: 'rock', objectSpace: moving }));
      case 'hazard': return this.get(`p-hazard${sp}`, () => arenaMaterial({
        name: 'p-hazard', color: 0xc8ff3a, surface: 'hazard', metal: 0.2, rough: 0.6, emissive: 0xc8ff3a, emissiveIntensity: 0.25, objectSpace: moving,
      }));
      case 'crystal': return this.get(`p-crystal-${emissive ?? 0x9a6bff}`, () => crystalMaterial(emissive ?? 0x9a6bff));
      case 'emissive': return this.get(`p-emissive-${emissive ?? 0xffffff}`, () => glowMaterial(emissive ?? 0xffffff, 2.5, 'p-emissive'));
      case 'concrete': return this.get(`p-concrete${sp}`, () => arenaMaterial({ name: 'p-concrete', color: 0x75777a, surface: 'concrete', panel: 6, metal: 0.02, rough: 0.9, objectSpace: moving }));
      case 'plaster': return this.get(`p-plaster${sp}`, () => arenaMaterial({ name: 'p-plaster', color: 0x74787c, surface: 'plaster', metal: 0, rough: 0.85, objectSpace: moving }));
      case 'fabric': {
        const c = color ?? 0x4f5a66;
        return this.get(`p-fabric-${c}${sp}`, () => arenaMaterial({ name: 'p-fabric', color: c, surface: 'fabric', metal: 0, rough: 0.95, objectSpace: moving }));
      }
      case 'paint': {
        // a touch of self-light keeps floor markings readable in the dark
        const c = color ?? 0xd0d4da;
        return this.get(`p-paint-${c}`, () => new THREE.MeshStandardMaterial({
          name: 'p-paint', color: c, metalness: 0.1, roughness: 0.6, emissive: c, emissiveIntensity: 0.06,
        }));
      }
      case 'sky': return this.get('p-sky', () => skyline(false, false, this.clock));
      case 'bark': return this.get(`p-bark-${grain}`, () => arenaMaterial({ name: 'p-bark', color: 0x5a6058, surface: 'bark', metal: 0, rough: 0.92, grain, bump: 1 }));
      case 'moss': return this.get(`p-moss${sp}`, () => arenaMaterial({ name: 'p-moss', color: 0x4a5848, surface: 'moss', metal: 0, rough: 0.96, bump: 1, objectSpace: moving }));
    }
  }

  /** Seamless worn steel, standing in for the paneled metals in the mine. */
  steel(dark = false, moving = false): THREE.Material {
    return this.get(`p-steel${dark ? '-dark' : ''}${moving ? '-obj' : ''}`, () => arenaMaterial({
      name: 'p-steel', color: dark ? 0x34383e : 0x6d737b, surface: 'steel', metal: dark ? 0.7 : 0.65, rough: dark ? 0.55 : 0.48, bump: 1, objectSpace: moving,
    }));
  }

  glow(color: number, intensity: number): THREE.MeshBasicMaterial {
    return this.get(`glow-${color}-${intensity}`, () => glowMaterial(color, intensity));
  }

  dispose(materials = new Set<THREE.Material>()): void {
    for (const m of this.cache.values()) materials.add(m);
    for (const m of materials) m.dispose();
    this.cache.clear();
  }
}
