import * as THREE from 'three';
import { PEEL } from '../render/orb';

const AXIS = new THREE.Vector3(0.34, 0.9, 0.28).normalize();

/**
 * The menu's orange, hanging just outside the canopy: a real dome, flattened so that text can float a finger's width
 * in front of all of it, but shaded as the full round fruit the page has. It counts as nearer than the world (which
 * can't cut into it) and farther than the cockpit (which can).
 */
export class Peel {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private spin = 0;
  private shown = 0;

  constructor(depth: number) {
    const g = new THREE.SphereGeometry(1, 64, 20, 0, Math.PI * 2, 0, Math.PI / 2);
    g.rotateX(Math.PI / 2);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'peel', transparent: true, depthWrite: false,
      uniforms: { uSpin: { value: new THREE.Matrix3() }, uAlpha: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() {
          vP = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          vec4 near = projectionMatrix * vec4(0., 0., ${(-depth).toFixed(3)}, 1.);
          gl_Position.z = near.z / near.w * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform mat3 uSpin;
        uniform float uAlpha;
        varying vec3 vP;
        ${PEEL}
        void main() {
          float d = min(length(vP.xy), .9999);
          vec3 n = vec3(vP.xy, sqrt(1. - d * d));
          float px = length(vec2(length(dFdx(vP.xy)), length(dFdy(vP.xy)))) * .7071;
          gl_FragColor = vec4(min(peel(n, vP.xy, uSpin, px / max(.12, n.z)), 1.), uAlpha);
        }`,
    }));
    this.mesh.renderOrder = 30;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `r` in meters. Swells into place when it first appears. */
  update(dt: number, show: boolean, frame: THREE.Matrix4, r: number): number {
    this.shown = Math.min(1, Math.max(0, this.shown + (show ? dt / 0.4 : -dt / 0.16)));
    this.mesh.visible = this.shown > 0;
    if (!this.mesh.visible) return 0;
    this.spin += dt * 0.012;
    this.mesh.material.uniforms.uSpin!.value.setFromMatrix4(new THREE.Matrix4().makeRotationAxis(AXIS, this.spin));
    this.mesh.material.uniforms.uAlpha!.value = Math.min(1, this.shown * 3);
    const e = 1 - (1 - this.shown) ** 3, k = r * (0.86 + 0.14 * e);
    this.mesh.matrix.copy(frame).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.2 * k - 0.006)).scale(new THREE.Vector3(k, k, k * 0.2));
    this.mesh.matrixWorldNeedsUpdate = true;
    return e;
  }
}
