import * as THREE from 'three';
import { LAMP_PARS, type Lamps } from '../lamps';

export interface CockpitUniforms {
  /** what the displays and the power gauge throw onto the parts around them */
  uPanel: { value: THREE.Color };
  uDial: { value: THREE.Color };
  /** brightness of everything that is its own light: 0 while the ship is dead */
  uPower: { value: number };
  /** a wash over the whole cockpit: hits, alarms, the moment of a kill */
  uFlash: { value: THREE.Color };
}

/**
 * Everything built into a cockpit, in one material: paint, gloss and glow come from the vertices (kit.ts). The
 * arena's own lamps light it, so a room's color slides over the dashboard as the ship turns, and glossy parts catch
 * a simple sky. It covers half the view in both eyes, so everything soft is worked out per vertex (none are more than
 * a hand apart) and only the gloss per pixel.
 */
export function cockpitMaterial(lamps: Lamps): THREE.ShaderMaterial & { userData: { uniforms: CockpitUniforms } } {
  const uniforms: CockpitUniforms = {
    uPanel: { value: new THREE.Color(0x9fd4ff) }, uDial: { value: new THREE.Color(0xff8a20) }, uPower: { value: 1 }, uFlash: { value: new THREE.Color(0) },
  };
  const m = new THREE.ShaderMaterial({
    name: 'cockpit', uniforms: { ...lamps.uniforms, ...uniforms },
    vertexShader: /* glsl */ `
      attribute vec4 aPaint, aSurface;
      uniform vec3 uPanel, uDial, uFlash, uDomeUp, uDomeDown;
      uniform float uPower, uMoonlight, uPupil;
      varying vec3 vColor, vN, vEye;
      varying vec2 vShine;
      ${LAMP_PARS}
      void main() {
        vec4 at = modelMatrix * vec4(position, 1.);
        vec3 N = normalize(mat3(modelMatrix) * normal), paint = aPaint.rgb * aPaint.rgb, direct = vec3(0.);
        float open = aPaint.a;
        for (int i = 0; i < uLamps; i++) {
          vec3 L, light; float lit;
          if (pa_lamp(i, at.xyz, N, L, lit, light)) direct += light * (uLampAt[i].w > 0. ? 1. : uMoonlight);
        }
        vec2 baked = aSurface.zw * aSurface.zw;
        // under a roof and behind glass, so darker than the room: the view and the instruments should win
        vec3 light = direct * (uPupil * PER_PI * (.12 + .5 * open)) + mix(uDomeDown, uDomeUp, .5 + .5 * N.y) * (.75 * open)
          + (uPanel * baked.x + uDial * baked.y) * (.45 + .55 * open) + uFlash * (.35 + .65 * open);
        vColor = paint * (light + aSurface.y * 4. * uPower);
        vN = N; vEye = cameraPosition - at.xyz; vShine = vec2(aSurface.x, open);
        gl_Position = projectionMatrix * viewMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uKeyTo[3], uKeyHue[3], uSky, uHorizon, uGround;
      varying vec3 vColor, vN, vEye;
      varying vec2 vShine;
      void main() {
        vec3 N = normalize(vN), eye = normalize(vEye), hard = vec3(0.);
        float gloss = vShine.x, open = vShine.y, polish = gloss * gloss, sharp = mix(6., 110., polish);
        for (int i = 0; i < 3; i++)
          hard += uKeyHue[i] * (max(dot(N, uKeyTo[i]), 0.) * pow(max(dot(N, normalize(uKeyTo[i] + eye)), 0.), sharp));
        // the sky the room makes: up is the world's up, so it slides across the gloss as the ship rolls
        float up = reflect(-eye, N).y, rim = 1. - max(dot(eye, N), 0.);
        vec3 sky = mix(uHorizon, up > 0. ? uSky : uGround, sqrt(abs(up))) + uHorizon * (5. * smoothstep(.8, .97, up));
        rim *= rim;
        vec3 col = vColor + hard * (polish * open * (.5 * sharp + 1.) * .0398) + sky * (gloss * open * (.05 + .5 * rim * rim));
        #ifdef TONE_MAPPING
          col = xrDisplay(col);
        #endif
        gl_FragColor = vec4(col + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.);
      }`,
  }) as THREE.ShaderMaterial & { userData: { uniforms: CockpitUniforms } };
  m.userData.uniforms = uniforms;
  return m;
}
