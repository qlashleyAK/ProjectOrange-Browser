import * as THREE from 'three';
import { settings } from '../settings';

/** How far away the glass counts as being: outside every cockpit part, inside everything else. */
const GLASS = 1.9;
const RAD = Math.PI / 180;

/** Per comfort setting: where the darkening starts and ends when it is fully closed (degrees from the gaze), and how dark. */
const TUNNEL = { off: null, light: { from: 24, to: 50, dark: 0.72 }, strong: { from: 15, to: 34, dark: 0.97 } } as const;
/** turn rates, rad/s, between which the tunnel goes from open to closed */
const CALM = 0.55, HARD = 2.2;

/**
 * The canopy glass, between the pilot and the world. It clears from the nose outward when the ship comes alive,
 * closes in from the edges while the ship turns hard, and dims for menus and wrecks. The cockpit in front of it is
 * never touched: a frame that holds still is what keeps a stomach settled.
 */
export class Shade {
  readonly mesh: THREE.Mesh;
  private u = {
    uTunnel: { value: new THREE.Vector3(1, 2, 0) }, uIris: { value: 4 }, uDim: { value: 0 },
    uNose: { value: new THREE.Vector3(0, 0, -1) }, uTint: { value: new THREE.Color(0.012, 0.03, 0.038) },
  };
  private tunnel = 0;
  private dim = 0;
  private open = 1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'canopy glass', uniforms: this.u, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        uniform vec3 uNose;
        varying vec3 vDir;
        flat varying vec3 vNose;
        void main() {
          vec4 glass = projectionMatrix * vec4(0., 0., ${(-GLASS).toFixed(2)}, 1.);
          gl_Position = vec4(position.xy, glass.z / glass.w, 1.);
          // each eye's frustum is lopsided in its own way, so ask the matrix where this corner looks
          vDir = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.);
          vNose = (viewMatrix * vec4(uNose, 0.)).xyz;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTunnel, uTint;
        uniform float uIris, uDim;
        varying vec3 vDir;
        flat varying vec3 vNose;
        void main() {
          vec3 dir = normalize(vDir);
          float gaze = acos(clamp(-dir.z, -1., 1.)), nose = acos(clamp(dot(dir, vNose), -1., 1.));
          float dark = max(smoothstep(uTunnel.x, uTunnel.y, gaze) * uTunnel.z, uDim);
          dark = max(dark, smoothstep(uIris - .05, uIris + .02, nose));
          // the edge of the clearing patch runs bright
          float rim = exp(-abs(nose - uIris) * 26.) * step(uIris, 3.);
          gl_FragColor = vec4(uTint * dark + vec3(.35, 1., .86) * rim * .5, dark);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  /** Go dark, to clear from the nose outward: the ship just came alive somewhere else. */
  close(): void { this.open = 0; }

  /** `turning` in rad/s, `dim` 0..1 for how dark the world should be behind a menu, `nose` the way the ship points. */
  update(dt: number, turning: number, dim: number, nose: THREE.Vector3): void {
    const t = TUNNEL[settings.vrComfort];
    const want = t ? Math.min(1, Math.max(0, (turning - CALM) / (HARD - CALM))) : 0;
    // quick to close, slow to open, so it never flickers with the stick
    this.tunnel += (want - this.tunnel) * (1 - Math.exp(-dt * (want > this.tunnel ? 9 : 2.6)));
    this.dim += (dim - this.dim) * (1 - Math.exp(-dt * 7));
    this.open = Math.min(1, this.open + dt / 0.9);
    const { uTunnel, uIris, uDim, uNose } = this.u;
    if (t) {
      const wide = 1 - this.tunnel;
      uTunnel.value.set((t.from + 34 * wide) * RAD, (t.to + 34 * wide) * RAD, t.dark * Math.min(1, this.tunnel * 1.6));
    } else uTunnel.value.z = 0;
    uIris.value = this.open >= 1 ? 4 : this.open * this.open * 3.2;
    uDim.value = this.dim;
    uNose.value.copy(nose);
    this.mesh.visible = uTunnel.value.z > 0.004 || this.dim > 0.004 || this.open < 1;
  }
}
