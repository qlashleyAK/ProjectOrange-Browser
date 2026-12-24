import * as THREE from 'three';
import { Effect } from 'postprocessing';
import type { Look } from './looks';

/**
 * The whole grade in one effect: exposure, vignette, highlight compression, saturation, contrast and split tone.
 *
 * Highlights are compressed by scaling the color as a whole and only then easing toward white, so an engine
 * plume or a neon strip keeps its hue instead of clipping channel by channel. That matters here: orange, the
 * team accents and the damage colors all have to read as themselves however bright they burn.
 */
export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */ `
      uniform float uExposure, uContrast, uSaturation, uLift, uVignette;
      uniform vec3 uShadow, uLight;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = max(inputColor.rgb, 0.) * uExposure;
        vec2 q = (uv - .5) * vec2(1.05, .95);
        c *= 1. - uVignette * smoothstep(.08, .62, dot(q, q) * 1.6);

        float peak = max(c.r, max(c.g, c.b));
        const float KNEE = .58;
        if (peak > KNEE) {
          float d = 1. - KNEE;
          float squeezed = 1. - d * d / (peak + d - KNEE);
          c *= squeezed / peak;
          c = mix(vec3(squeezed), c, 1. / (.055 * (peak - squeezed) + 1.));
        }

        vec3 g = pow(c, vec3(1. / 2.2));
        float l = dot(g, vec3(.2126, .7152, .0722));
        g = max(mix(vec3(l), g, uSaturation), 0.);
        // the S-curve moves brightness only: bent per channel it would drag orange toward red
        float m = max(max(g.r, max(g.g, g.b)), 1e-4), k = min(m, 1.);
        g *= mix(k, k * k * (3. - 2. * k), uContrast) / m;
        g *= mix(vec3(1.), uLight, smoothstep(.35, .95, l));
        float dark = 1. - smoothstep(0., .55, l);
        g += uShadow * uLift * 6. * dark * dark;
        outputColor = vec4(pow(min(g, 1.), vec3(2.2)), inputColor.a);
      }`, {
      uniforms: new Map<string, THREE.Uniform>([
        ['uExposure', new THREE.Uniform(1)], ['uContrast', new THREE.Uniform(0)], ['uSaturation', new THREE.Uniform(1)],
        ['uLift', new THREE.Uniform(0)], ['uVignette', new THREE.Uniform(0.42)],
        ['uShadow', new THREE.Uniform(new THREE.Color())], ['uLight', new THREE.Uniform(new THREE.Color(1, 1, 1))],
      ]),
    });
  }

  setLook({ grade }: Look): void {
    const u = this.uniforms;
    u.get('uExposure')!.value = grade.exposure;
    u.get('uContrast')!.value = grade.contrast;
    u.get('uSaturation')!.value = grade.saturation;
    u.get('uLift')!.value = grade.lift;
    // these tint display-space values, so take the hex as written instead of its linear equivalent
    (u.get('uShadow')!.value as THREE.Color).setHex(grade.shadow, THREE.LinearSRGBColorSpace);
    (u.get('uLight')!.value as THREE.Color).setHex(grade.light, THREE.LinearSRGBColorSpace);
  }
}
