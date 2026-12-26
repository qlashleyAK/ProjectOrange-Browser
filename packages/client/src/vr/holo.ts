import * as THREE from 'three';
import type { ClassId } from '@orange/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildShip } from '../ships/models';

const shapes = new Map<ClassId, THREE.BufferGeometry>();

/** A ship's whole outline as one geometry, nose along +y and roof along +z, at most 1 from the middle in any direction. */
function silhouette(classId: ClassId): THREE.BufferGeometry {
  let g = shapes.get(classId);
  if (g) return g;
  const model = buildShip(classId, 0);
  model.group.updateMatrixWorld(true);
  const parts = model.meshes.map((m) => {
    const part = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
    for (const name of Object.keys(part.attributes)) if (name !== 'position' && name !== 'normal') part.deleteAttribute(name);
    return part;
  });
  g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  model.dispose();
  g.rotateX(Math.PI / 2);
  g.computeBoundingBox();
  const middle = g.boundingBox!.getCenter(new THREE.Vector3()), size = g.boundingBox!.getSize(new THREE.Vector3());
  g.translate(-middle.x, -middle.y, -middle.z);
  const k = 2 / Math.max(size.x, size.y);
  g.scale(k, k, k);
  shapes.set(classId, g);
  return g;
}

/** A ship made of light, small enough to stand on an instrument. */
export class Hologram {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private u = { uColor: { value: new THREE.Color() }, uAlpha: { value: 1 }, uTime: { value: 0 }, uHurt: { value: 0 } };
  private classId: ClassId | null = null;

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      name: 'hologram', uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime, uHurt;
        varying vec3 vN, vV, vP;
        void main() {
          vP = position;
          // a hit knocks the picture sideways in bands
          float band = step(.6, fract(sin(floor(position.y * 9.) * 12.9 + floor(uTime * 24.)) * 437.5));
          vec4 p = modelViewMatrix * vec4(position + vec3(band * uHurt * .12, 0., 0.), 1.);
          vN = normalize(normalMatrix * normal); vV = -p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha, uTime, uHurt;
        varying vec3 vN, vV, vP;
        void main() {
          float facing = max(0., dot(normalize(vN), normalize(vV)));
          float rim = 1. - facing;
          float line = .72 + .28 * sin(vP.y * 90. - uTime * 5.);
          float sweep = exp(-20. * abs(fract(vP.y * .3 - uTime * .22) - .5));
          vec3 c = uColor * (.1 + .8 * rim * rim + .22 * sweep) * line + vec3(1., .15, .1) * uHurt * .6;
          gl_FragColor = vec4(c, uAlpha);
        }`,
    }));
    this.mesh.renderOrder = 24;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
  }

  show(classId: ClassId, frame: THREE.Matrix4, size: number, color: THREE.ColorRepresentation, alpha: number, { hurt = 0, tilt = 0, turn = 0, time = 0 } = {}): void {
    if (classId !== this.classId) { this.mesh.geometry = silhouette(classId); this.classId = classId; }
    this.mesh.visible = alpha > 0.01;
    this.u.uColor.value.set(color).convertLinearToSRGB();
    this.u.uAlpha.value = alpha;
    this.u.uHurt.value = hurt;
    this.u.uTime.value = time;
    this.mesh.matrix.copy(frame).multiply(tmp.makeRotationFromEuler(e.set(tilt, turn, 0))).scale(v.set(size, size, size));
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  hide(): void { this.mesh.visible = false; }
}
const tmp = new THREE.Matrix4(), e = new THREE.Euler(), v = new THREE.Vector3();
