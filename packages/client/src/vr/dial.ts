import * as THREE from 'three';
import { MAX_POWER } from '@orange/shared';
import type { Round } from './cockpit/furniture';

/**
 * The power gauge: half an orange under a glass dome, one segment per unit of power. Segments fill with juice as you
 * eat, leaves open on the rim where a tier starts, and the whole thing lights the hood it sits on.
 */
export class PowerDial {
  readonly group = new THREE.Group();
  private u = {
    uPower: { value: 0 }, uTime: { value: 0 }, uPulse: { value: 0 }, uOn: { value: 1 },
    /** power each leaf stands for, 0 = no leaf */
    uTiers: { value: new Float32Array(5) }, uTier: { value: 0 },
  };
  private shown = 0;
  private pulse = 0;

  constructor() {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.ShaderMaterial({
      name: 'power-dial', uniforms: this.u, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        uniform float uPower, uTime, uPulse, uOn, uTier;
        uniform float uTiers[5];
        varying vec2 vP;
        const float N = ${MAX_POWER.toFixed(1)}, TAU = 6.2831853;
        float hash(float n) { return fract(sin(n * 91.7) * 43758.5); }
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + 1.), f.x), f.y);
        }
        void main() {
          float r = length(vP), px = fwidth(r);
          vec4 o = vec4(0.);
          // clockwise from the top, like a clock
          float turn = fract(atan(vP.x, vP.y) / TAU + 1.) * N;
          float seg = floor(turn), f = fract(turn) - .5;
          if (r < 1.02) {
            // peel, pith, then the segments between their membranes
            vec3 col = mix(vec3(1., .953, .863), vec3(1., .43, .07) * (.86 + .22 * noise(vP * 34.)), smoothstep(.925 - px, .925 + px, r));
            float half_ = .5 - .032 / max(r, .05) * N / TAU * 1.35;
            float side = (abs(f) - half_) * r * TAU / N;
            // rounded wedge: distance to the two membranes, the core and the pith
            float d = max(max(side, r - .865), .3 - r);
            float corner = length(max(vec2(side, r - .865) + .07, 0.)) - .07;
            d = max(d, corner);
            float inside = 1. - smoothstep(-px, px, d);
            float fill = clamp(uPower - seg, 0., 1.);
            // juice sacs: long thin drops running out from the core
            vec2 q = vec2(f * 15. + 2.2 * noise(vec2(seg * 7. + f * 5., r * 9.)), r * 6.5 - hash(seg + floor(f * 15.)) * 4.);
            float sac = noise(q);
            float glint = pow(noise(q * vec2(2.1, 1.7) + 5.), 5.);
            vec3 juicy = mix(vec3(1., .42, .02), vec3(1., .72, .22), smoothstep(.25, .9, sac * .7 + (r - .3) * .7)) + glint * .5;
            juicy *= .94 + .1 * sin(uTime * 1.7 + seg * 2.4) + uPulse * .5;
            vec3 dry = vec3(.2, .098, .045) * (.75 + .5 * sac);
            col = mix(col * mix(.34, 1., .25 + .75 * smoothstep(0., 3., uPower)), mix(dry, juicy, fill), inside);
            float core = 1. - smoothstep(.27 - px, .27 + px, r);
            col = mix(col, vec3(.085, .04, .016), core);
            float a = 1. - smoothstep(1. - px * 1.5, 1. + px * .5, r);
            o = vec4(col * a, a);
            // light bleeding out of the lit side
            o.rgb += vec3(1., .45, .1) * fill * .1 * (1. - inside) * a;
          } else {
            // leaves on the rim where each tier begins
            for (int i = 0; i < 5; i++) {
              if (uTiers[i] <= 0.) continue;
              float at = (uTiers[i] / N) * TAU;
              vec2 q = mat2(cos(at), sin(at), -sin(at), cos(at)) * vP - vec2(0., 1.145);
              float leaf = max(length(q - vec2(.075, 0.)), length(q + vec2(.075, 0.))) - .145;
              float cover = 1. - smoothstep(-px, px, leaf);
              float vein = 1. - smoothstep(.006, .006 + px, abs(q.x));
              vec3 green = float(i) <= uTier ? mix(vec3(.56, .82, .31), vec3(.75, .95, .5), vein) : vec3(.12, .19, .1);
              o = mix(o, vec4(green, 1.), cover);
            }
            float halo = max(0., 1. - (r - 1.) / .3);
            o.rgb += vec3(1., .45, .08) * halo * halo * (.05 + .3 * uPower / N + .5 * uPulse) * (1. - o.a);
          }
          gl_FragColor = o * uOn;
        }`,
    }));
    face.renderOrder = 21;
    // the glass: a shallow dome that only shows where it catches light
    const dome = new THREE.SphereGeometry(1.03, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.rotateX(Math.PI / 2);
    dome.scale(1, 1, 0.42);
    const glass = new THREE.Mesh(dome, new THREE.ShaderMaterial({
      name: 'power-dome', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN, vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: /* glsl */ `
        varying vec3 vN, vV;
        void main() {
          vec3 n = normalize(vN), v = normalize(vV);
          float rim = pow(1. - max(0., dot(n, v)), 3.);
          vec3 r = reflect(-v, n);
          float card = smoothstep(.86, .93, r.y) * smoothstep(-.42, -.3, r.x) * (1. - smoothstep(.3, .42, r.x));
          gl_FragColor = vec4(vec3(.8, .9, 1.) * (rim * .3 + card * .34), 1.);
        }`,
    }));
    glass.renderOrder = 23;
    this.group.add(face, glass);
    this.group.matrixAutoUpdate = false;
  }

  mount({ frame, r }: Round): void {
    // proud of its ring, so the leaves can lie across it
    this.group.matrix.copy(frame).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.0105)).scale(new THREE.Vector3(r, r, r));
    this.group.matrixWorldNeedsUpdate = true;
  }

  setTiers(units: number[], reached: number): void {
    for (let i = 0; i < 5; i++) this.u.uTiers.value[i] = units[i] ?? 0;
    this.u.uTier.value = reached;
  }

  /** Something was eaten, or a tier was reached. */
  bump(strength: number): void { this.pulse = Math.max(this.pulse, strength); }

  update(dt: number, power: number, on: number): void {
    // segments fill one after another rather than all at once
    const step = Math.max(2.5, Math.abs(power - this.shown) * 4) * dt;
    this.shown += Math.max(-step, Math.min(step, power - this.shown));
    this.pulse = Math.max(0, this.pulse - dt * 1.6);
    this.u.uPower.value = this.shown;
    this.u.uPulse.value = this.pulse;
    this.u.uTime.value += dt;
    this.u.uOn.value = on;
    this.group.visible = on > 0.01;
  }

  /** How much light it gives off, 0..1.5. */
  get glow(): number { return (this.shown / MAX_POWER) * 0.9 + 0.12 + this.pulse * 0.6; }
}
