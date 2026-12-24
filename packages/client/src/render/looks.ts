import * as THREE from 'three';

/**
 * How each map is lit and graded. One place, so a map's sky reflections, haze and color grade are chosen
 * together. Orange (10°–50°) stays reserved for power: nothing here may push a neutral into that band.
 */
export interface Look {
  grade: {
    exposure: number; contrast: number; saturation: number;
    /** display-space tint of the darks and the lights (split tone) */
    shadow: number; light: number;
    /** how far the darks are lifted toward `shadow` */
    lift: number;
  };
  /** what metal reflects: a soft gradient sky with two studio cards */
  env: { zenith: number; horizon: number; ground: number; key: number; rim: number; intensity: number };
  /** indoor haze; outdoor maps bring their own fog in the blueprint */
  haze: { color: number; density: number };
  hemi: { sky: number; ground: number; intensity: number };
}

export const LOOKS: Record<string, Look> = {
  // a mine in blue-black rock: ink-teal darks, chalky lamps
  hollowdeep: {
    grade: { exposure: 1.42, contrast: 0.3, saturation: 1.14, shadow: 0x0b2030, light: 0xfffdf6, lift: 0.055 },
    env: { zenith: 0x1b2f45, horizon: 0x5f86a6, ground: 0x0a1016, key: 0xf2fbff, rim: 0x58d8ff, intensity: 0.34 },
    haze: { color: 0x0a1a26, density: 0.003 },
    hemi: { sky: 0x9cc3df, ground: 0x0c1017, intensity: 0.36 },
  },
  // an orbital refinery: indigo steel, crisp white machinery light
  gyre: {
    grade: { exposure: 1.36, contrast: 0.32, saturation: 1.16, shadow: 0x12143c, light: 0xfbffff, lift: 0.05 },
    env: { zenith: 0x23285a, horizon: 0x7f8fd0, ground: 0x0b0c1c, key: 0xf4f8ff, rim: 0x7fb4ff, intensity: 0.36 },
    haze: { color: 0x0f1530, density: 0.0014 },
    hemi: { sky: 0xa9b8ee, ground: 0x0e0e20, intensity: 0.34 },
  },
  // offices after dark: plum darks, city light coming through the glass
  tower: {
    grade: { exposure: 1.4, contrast: 0.28, saturation: 1.18, shadow: 0x221039, light: 0xfffbff, lift: 0.05 },
    env: { zenith: 0x1f1c48, horizon: 0xa06fb8, ground: 0x0c0a18, key: 0xeef2ff, rim: 0xff7fc4, intensity: 0.36 },
    haze: { color: 0x170f2c, density: 0.0017 },
    hemi: { sky: 0xb7b4e6, ground: 0x130f22, intensity: 0.42 },
  },
  // a drowned wood under a big moon: green-black shade, silver light
  forest: {
    grade: { exposure: 1.5, contrast: 0.3, saturation: 1.12, shadow: 0x06262a, light: 0xf4fffb, lift: 0.05 },
    env: { zenith: 0x24476a, horizon: 0x3f8c92, ground: 0x04100f, key: 0xdcefff, rim: 0x7fe9ff, intensity: 0.34 },
    haze: { color: 0x0c2a33, density: 0.00135 },
    hemi: { sky: 0x7fb0d8, ground: 0x0c1a18, intensity: 0.85 },
  },
};

/** The menu's studio: neutral key light over dark petrol, so the ship's own paint carries the picture. */
export const HANGAR_LOOK: Look = {
  grade: { exposure: 1.18, contrast: 0.24, saturation: 1.1, shadow: 0x06262b, light: 0xfffaf0, lift: 0.03 },
  env: { zenith: 0x20444c, horizon: 0x8fb9bd, ground: 0x0a1416, key: 0xffffff, rim: 0x9fe8ff, intensity: 0.85 },
  haze: { color: 0x000000, density: 0 },
  hemi: { sky: 0xd8f0f2, ground: 0x1c2b2c, intensity: 0.7 },
};

export const lookFor = (arenaId: string): Look => LOOKS[arenaId] ?? LOOKS.hollowdeep!;

const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color();
const ramp = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CARDS = [
  { at: [0.25, 1, 0.2], up: [0, 0, 1], size: [0.8, 0.34], of: 'key', gain: 9 },
  { at: [-0.9, 0.35, -0.5], up: [0, 1, 0], size: [0.16, 0.7], of: 'key', gain: 3.6 },
  { at: [1, 0.12, 0.35], up: [0, 1, 0], size: [0.7, 0.1], of: 'rim', gain: 5 },
] as const;
/** The light arriving from one direction (a unit vector) under a look: the dome below, worked out without a GPU. */
export function environmentAt({ env }: Look, d: THREE.Vector3, out: THREE.Color): THREE.Color {
  out.set(env.horizon).lerp(_c.set(d.y > 0 ? env.zenith : env.ground), Math.abs(d.y) ** (d.y > 0 ? 0.55 : 0.35));
  for (const { at, up, size, of, gain } of CARDS) {
    const f = d.dot(_n.set(at[0], at[1], at[2]).normalize());
    if (f <= 0) continue;
    _r.set(up[0], up[1], up[2]).cross(_n).normalize();
    _u.crossVectors(_n, _r);
    const out2 = Math.max(Math.abs(d.dot(_r) / f) - size[0], Math.abs(d.dot(_u) / f) - size[1]);
    out.add(_c.set(env[of]).multiplyScalar(gain * (1 - ramp(-0.1, 0.12, out2))));
  }
  return out;
}

/** A soft gradient dome with an overhead key card and a colored strip, rendered once per look into a PMREM. */
export function environmentTexture(renderer: THREE.WebGLRenderer, look: Look): THREE.Texture {
  const { env } = look;
  const c = (hex: number, k = 1) => ({ value: new THREE.Color(hex).multiplyScalar(k) });
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { zenith: c(env.zenith), horizon: c(env.horizon), ground: c(env.ground), key: c(env.key, 9), rim: c(env.rim, 5) },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      uniform vec3 zenith, horizon, ground, key, rim;
      varying vec3 vDir;
      // a softbox: a rounded rectangle facing the origin, feathered at its edge
      float card(vec3 d, vec3 n, vec3 up, vec2 size) {
        float f = dot(d, n);
        if (f <= 0.) return 0.;
        vec3 r = normalize(cross(up, n)), u = cross(n, r);
        vec2 p = abs(vec2(dot(d, r), dot(d, u)) / f) - size;
        return 1. - smoothstep(-.1, .12, max(p.x, p.y));
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = mix(horizon, d.y > 0. ? zenith : ground, pow(abs(d.y), d.y > 0. ? .55 : .35));
        col += key * card(d, normalize(vec3(.25, 1., .2)), vec3(0., 0., 1.), vec2(.8, .34));
        col += key * .4 * card(d, normalize(vec3(-.9, .35, -.5)), vec3(0., 1., 0.), vec2(.16, .7));
        col += rim * card(d, normalize(vec3(1., .12, .35)), vec3(0., 1., 0.), vec2(.7, .1));
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material);
  const scene = new THREE.Scene();
  scene.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  dome.geometry.dispose();
  material.dispose();
  return texture;
}
