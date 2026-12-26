import * as THREE from 'three';
import { environmentAt, HANGAR_LOOK, type Look } from '../render/looks';

/** Lamps a surface adds up: the rig's six, the two brightest flashes and the power-up. */
const LAMPS = 9;
/** Lamps, brightest at the pilot's seat first, that glint off the cockpit. */
const KEYS = 3;
/** The sun and the moon are lamps like any other, a very long way off. */
const FAR = 1e5;
/** How much of a moon gets into the cockpit: a big one straight onto the glass would drown the displays. */
const MOONLIGHT = 0.22;
/** Light at the pilot's seat that counts as a lot. */
const BRIGHT = 1.5;

const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
const colors = (n: number) => ({ value: Array.from({ length: n }, () => new THREE.Color(0)) });

const v = new THREE.Vector3(), white = new THREE.Vector3(0.2126, 0.7152, 0.0722);

/** Declarations for a shader that uses `Lamps.uniforms`, and how much of a lamp reaches a place. */
export const LAMP_PARS = /* glsl */ `
uniform int uLamps;
// place, and 1 / reach^2; color, and 1 for a lamp that fades with distance rather than its square
uniform vec4 uLampAt[${LAMPS}], uLampHue[${LAMPS}];
const float PER_PI = .3183099;
// light falling on a surface at \`at\` that faces N, from lamp i, which is in direction L
bool pa_lamp(int i, vec3 at, vec3 N, out vec3 L, out float lit, out vec3 light) {
  L = uLampAt[i].xyz - at;
  float d2 = dot(L, L), reach = d2 * uLampAt[i].w, inv = inversesqrt(d2);
  L *= inv;
  lit = dot(N, L);
  if (reach >= 1. || lit <= 0.) return false;
  float fade = 1. - reach * reach;
  light = uLampHue[i].rgb * (lit * fade * fade * mix(min(inv * inv, 100.), inv, uLampHue[i].w));
  return true;
}`;

/**
 * The light in the room, in one set of uniforms that everything a headset draws its own way reads (lite.ts, the
 * cockpit). Filled once a frame: `begin`, a call per lamp, `end`.
 */
export class Lamps {
  readonly uniforms = {
    uLamps: { value: 0 }, uLampAt: { value: new Float32Array(LAMPS * 4) }, uLampHue: { value: new Float32Array(LAMPS * 4) },
    /** light arriving along +x, -x, +y, -y, +z, -z: all of it, and what a sheen would pick out */
    uFill: colors(6), uSheen: colors(6),
    /** the plain light from above and below, without the reflections in it */
    uDomeUp: { value: new THREE.Color() }, uDomeDown: { value: new THREE.Color() },
    /** toward the brightest lamps from the pilot's seat, and what each adds there */
    uKeyTo: { value: Array.from({ length: KEYS }, () => new THREE.Vector3(0, 1, 0)) }, uKeyHue: colors(KEYS),
    uMoonlight: { value: 1 },
    /** how far the pilot's eyes have opened: the cockpit never gets much brighter than a well-lit room, even right under a lamp */
    uPupil: { value: 1 },
    uSky: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
  };
  private skies = new Map<Look, { fill: THREE.Color[]; sheen: THREE.Color[] }>();

  begin(look: Look, hemi: THREE.HemisphereLight): void {
    const u = this.uniforms, sky = this.sky(look), { env } = look;
    u.uLamps.value = 0;
    u.uDomeUp.value.copy(hemi.color).multiplyScalar(hemi.intensity / Math.PI);
    u.uDomeDown.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity / Math.PI);
    AXES.forEach((axis, i) => {
      u.uFill.value[i]!.lerpColors(u.uDomeDown.value, u.uDomeUp.value, 0.5 + 0.5 * axis.y).add(sky.fill[i]!);
      u.uSheen.value[i]!.copy(sky.sheen[i]!);
    });
    u.uMoonlight.value = look === HANGAR_LOOK ? 1 : MOONLIGHT;
    u.uSky.value.set(env.zenith).multiplyScalar(env.intensity * 1.4);
    u.uHorizon.value.set(env.horizon).multiplyScalar(env.intensity * 1.4);
    u.uGround.value.set(env.ground).multiplyScalar(env.intensity);
  }

  lamp(l: THREE.PointLight): void { if (l.intensity > 0) this.put(l.position, l.color, l.intensity, l.distance, l.decay); }

  sun(l: THREE.DirectionalLight): void {
    if (l.intensity > 0) this.put(v.subVectors(l.position, l.target.position).normalize().multiplyScalar(FAR), l.color, l.intensity * FAR ** 2, 0, 2);
  }

  private put(at: THREE.Vector3, c: THREE.Color, intensity: number, reach: number, decay: number): void {
    const u = this.uniforms, n = u.uLamps.value;
    if (n === LAMPS) return;
    u.uLampAt.value.set([at.x, at.y, at.z, reach > 0 ? 1 / (reach * reach) : 0], n * 4);
    u.uLampHue.value.set([c.r * intensity, c.g * intensity, c.b * intensity, decay === 1 ? 1 : 0], n * 4);
    u.uLamps.value++;
  }

  /** `seat`: where the pilot's eyes are, to pick the lamps that glint there. */
  end(seat: THREE.Vector3): void {
    const u = this.uniforms, at = u.uLampAt.value, hue = u.uLampHue.value;
    const lamps = Array.from({ length: u.uLamps.value }, (_, i) => {
      const to = new THREE.Vector3().fromArray(at, i * 4).sub(seat), d2 = to.lengthSq(), fade = Math.max(0, 1 - (d2 * at[i * 4 + 3]!) ** 2) ** 2;
      const k = fade * (hue[i * 4 + 3] ? 1 / Math.sqrt(d2) : Math.min(1 / d2, 100)) * (d2 > 1e8 ? u.uMoonlight.value : 1);
      const color = new THREE.Color().fromArray(hue, i * 4).multiplyScalar(k);
      return { to: to.normalize(), color, bright: v.set(color.r, color.g, color.b).dot(white) };
    }).sort((a, b) => b.bright - a.bright);
    u.uPupil.value = 1.7 / (1 + lamps.reduce((sum, l) => sum + l.bright, 0) / BRIGHT);
    // each gives way to the first one that didn't make it, so that nothing flicks on or off as they change places
    const next = lamps[KEYS]?.bright ?? 0;
    for (let i = 0; i < KEYS; i++) {
      const l = lamps[i];
      // a lamp out of reach is still on the list, giving nothing
      if (l && l.bright > 0) { u.uKeyTo.value[i]!.copy(l.to); u.uKeyHue.value[i]!.copy(l.color).multiplyScalar(u.uPupil.value * (1 - next / l.bright)); } else u.uKeyHue.value[i]!.setScalar(0);
    }
  }

  /** A look's reflections (render/looks.ts) boiled down to six directions, once wide and once narrower. */
  private sky(look: Look): { fill: THREE.Color[]; sheen: THREE.Color[] } {
    let s = this.skies.get(look);
    if (s) return s;
    s = { fill: colors(6).value, sheen: colors(6).value };
    const N = 3000, c = new THREE.Color(), wide = AXES.map(() => 0), narrow = AXES.map(() => 0);
    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * i + 1) / N, r = Math.sqrt(1 - y * y), t = i * 2.399963;
      environmentAt(look, v.set(Math.cos(t) * r, y, Math.sin(t) * r), c);
      AXES.forEach((axis, k) => {
        const w = Math.max(0, v.dot(axis)), w6 = w ** 6, f = s!.fill[k]!, g = s!.sheen[k]!;
        f.r += c.r * w; f.g += c.g * w; f.b += c.b * w; wide[k]! += w;
        g.r += c.r * w6; g.g += c.g * w6; g.b += c.b * w6; narrow[k]! += w6;
      });
    }
    s.fill.forEach((f, k) => f.multiplyScalar(look.env.intensity / wide[k]!));
    s.sheen.forEach((g, k) => g.multiplyScalar(look.env.intensity / narrow[k]!));
    this.skies.set(look, s);
    return s;
  }
}
