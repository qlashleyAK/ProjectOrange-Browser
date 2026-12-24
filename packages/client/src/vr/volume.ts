import * as THREE from 'three';

/** Noise cells before the pattern repeats, per texture. At the scales the walls use, that is 35 m and up. */
const LATTICE = 32, CLOUD = 16, TEXELS = 4;
/** Slopes of the clouds are stored at this scale around the middle of a byte. */
const STEEPEST = 2;

/**
 * The noise that the arena's surfaces are made of (arena/materials.ts), worked out once and kept in two small blocks
 * of texture. The page computes it afresh for every pixel, which a headset's chip can't do for two eyes. The names and
 * the averages are the same, so a surface written for one reads the same in the other.
 */
export function noiseVolumes(): { uLattice: { value: THREE.Data3DTexture }; uCloud: { value: THREE.Data3DTexture } } {
  let seed = 20407;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const lattice = new Uint8Array(LATTICE ** 3 * 4).map(() => Math.floor(rnd() * 256));

  // three octaves, each a whole number of cells across so that the block tiles
  const n = CLOUD * TEXELS, cloud = new Float32Array(n ** 3);
  for (const [cells, weight] of [[CLOUD, 0.5], [CLOUD * 2, 0.3], [CLOUD * 4, 0.2]] as const) {
    const grid = Float32Array.from({ length: cells ** 3 }, rnd), step = n / cells;
    // the corners and the blend along one side are the same for all three
    const lo = new Uint16Array(n), hi = new Uint16Array(n), mix = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const at = i / step, f = at % 1;
      lo[i] = Math.floor(at); hi[i] = (lo[i]! + 1) % cells; mix[i] = f * f * (3 - 2 * f);
    }
    for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) {
      const a = (lo[z]! * cells + lo[y]!) * cells, b = (lo[z]! * cells + hi[y]!) * cells, c = (hi[z]! * cells + lo[y]!) * cells, d = (hi[z]! * cells + hi[y]!) * cells;
      const fy = mix[y]!, fz = mix[z]!, wa = (1 - fy) * (1 - fz), wb = fy * (1 - fz), wc = (1 - fy) * fz, wd = fy * fz;
      for (let x = 0; x < n; x++, o++) {
        const l = lo[x]!, h = hi[x]!, f = mix[x]!;
        const left = grid[a + l]! * wa + grid[b + l]! * wb + grid[c + l]! * wc + grid[d + l]! * wd;
        const right = grid[a + h]! * wa + grid[b + h]! * wb + grid[c + h]! * wc + grid[d + h]! * wd;
        cloud[o]! += weight * (left + (right - left) * f);
      }
    }
  }
  const packed = new Uint8Array(n ** 3 * 4), wrap = (i: number) => (i + n) % n;
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
    const at = (i: number, j: number, k: number) => cloud[(wrap(k) * n + wrap(j)) * n + wrap(i)]!;
    // per cell, from one texel either side
    const slope = (a: number, b: number) => byte(0.5 + ((a - b) * TEXELS) / 2 / (2 * STEEPEST));
    packed[o * 4] = byte(cloud[o]!);
    packed[o * 4 + 1] = slope(at(x + 1, y, z), at(x - 1, y, z));
    packed[o * 4 + 2] = slope(at(x, y + 1, z), at(x, y - 1, z));
    packed[o * 4 + 3] = slope(at(x, y, z + 1), at(x, y, z - 1));
  }
  return { uLattice: { value: volume(lattice, LATTICE, 'lattice') }, uCloud: { value: volume(packed, n, 'clouds') } };
}

function volume(data: Uint8Array<ArrayBuffer>, size: number, name: string): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.name = name;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  // the nearest level, not a blend of two: half the memory traffic, and nobody can see where noise changes level
  t.minFilter = THREE.LinearMipmapNearestFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Stands in for NOISE in arena/materials.ts. Needs the uniforms from `noiseVolumes`. */
export const VOLUME_NOISE = /* glsl */ `
uniform sampler3D uLattice, uCloud;
float pa_hash(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
// four unrelated noises for the price of one; fw = noise cycles per pixel
vec4 pa_noise4(vec3 x, float fw) {
  vec3 i = floor(x), f = x - i;
  return textureLod(uLattice, (i + f * f * (3. - 2. * f) + .5) / ${LATTICE.toFixed(1)}, log2(max(fw, .01)));
}
float pa_noise(vec3 x) { return pa_noise4(x, 0.).r; }
float pa_noiseAA(vec3 x, float fw) { return pa_noise4(x, fw).r; }
// height in r, slope along x, y and z in gba
vec4 pa_cloud(vec3 p, float fw) { return textureLod(uCloud, p / ${CLOUD.toFixed(1)}, log2(max(fw * ${TEXELS.toFixed(1)}, .01))); }
vec3 pa_rise(vec4 cloud) { return (cloud.gba - .5) * ${(2 * STEEPEST).toFixed(1)}; }
float pa_fbm(vec3 p) { return pa_cloud(p, 0.).r; }
float pa_fbmAA(vec3 p, float fw) { return pa_cloud(p, fw).r; }
float pa_grid(vec2 uv, float cell, float w) {
  vec2 px = max(fwidth(uv), vec2(1e-4));
  vec2 f = fract(uv / cell) * cell; vec2 d = min(f, cell - f);
  vec2 ww = max(vec2(w), px);
  vec2 l = (1.0 - smoothstep(ww * 0.5, ww, d)) * (w / ww) * (1.0 - smoothstep(0.12, 0.35, px / cell));
  return max(l.x, l.y);
}
float pa_stripe(float t) {
  float fw = max(fwidth(t), 1e-4);
  vec2 e = vec2(t - fw * 0.5, t + fw * 0.5);
  vec2 i = floor(e) * 0.5 + max(fract(e) - 0.5, 0.0);
  return clamp((i.y - i.x) / fw, 0.0, 1.0);
}
float pa_contour(float n, float w, float pxw) {
  float wpx = 0.5 * w / pxw;
  float d = abs(n - 0.5) / max(fwidth(n), 1e-5);
  return clamp(max(wpx, 0.5) + 0.5 - d, 0.0, 1.0) * min(1.0, wpx * 2.0);
}
// the facets of blasted rock, looking only at the eight nearest cells
vec3 pa_facets(vec3 p, out vec3 tilt) {
  vec3 i = floor(p - .5), f = p - i, near = vec3(0.);
  float d1 = 8., d2 = 8.;
  vec4 own = vec4(.5);
  for (int k = 0; k < 8; k++) {
    ivec3 g = ivec3(k & 1, (k >> 1) & 1, k >> 2);
    vec4 cell = texelFetch(uLattice, (ivec3(i) + g) & ${LATTICE - 1}, 0);
    vec3 r = vec3(g) + cell.rgb * .7 + .15 - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; near = r; own = cell; } else d2 = min(d2, d);
  }
  tilt = own.brg - .5;
  return vec3(dot(-near, tilt), own.a, sqrt(d2) - sqrt(d1));
}
`;
