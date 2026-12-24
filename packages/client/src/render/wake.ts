import * as THREE from 'three';
import { GLOW_OUT } from './output';

const COUNT = 24;
const PERIOD = 1 / 60;
const LIFETIME = .32;

/** The two outboard engines share a strip batch. Samples stay in world space
 * as the ship banks. Timed sampling keeps length independent of frame rate. */
export class EngineWake {
  private readonly geo = new THREE.BufferGeometry();
  private readonly position = new THREE.BufferAttribute(new Float32Array(COUNT*4*3),3).setUsage(THREE.DynamicDrawUsage);
  private readonly direction = new THREE.BufferAttribute(new Float32Array(COUNT*4*3),3).setUsage(THREE.DynamicDrawUsage);
  private readonly along = new THREE.BufferAttribute(new Float32Array(COUNT*4),1).setUsage(THREE.DynamicDrawUsage);
  private readonly history = new Float32Array(COUNT*6);
  private readonly ages = new Float32Array(COUNT);
  private readonly port = new THREE.Vector3();
  private readonly starboard = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private count = 0;
  private elapsed = 0;
  private generation = -1;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(engines: THREE.Object3D[], color: THREE.Color) {
    this.port.copy(engines[0]!.position);
    this.starboard.copy(this.port);
    for (const e of engines) {
      if (e.position.x < this.port.x) this.port.copy(e.position);
      if (e.position.x > this.starboard.x) this.starboard.copy(e.position);
    }
    const indices: number[] = [];
    const side: number[] = [];
    for (let i = 0; i < COUNT; i++) {
      side.push(-1,1,-1,1);
      if (i+1 < COUNT) for (const j of [4*i,4*i+2]) indices.push(j,j+1,j+4,j+1,j+5,j+4);
    }
    this.geo.setIndex(indices);
    this.geo.setAttribute('sideSign',new THREE.Float32BufferAttribute(side,1));
    this.geo.setAttribute('position',this.position);
    this.geo.setAttribute('pathDirection',this.direction);
    this.geo.setAttribute('age',this.along);
    this.mesh = new THREE.Mesh(this.geo,new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float age; attribute float sideSign; attribute vec3 pathDirection;
        varying vec2 vFade;
        void main() {
          vec4 p = viewMatrix*vec4(position,1.);
          vFade = vec2(sideSign, (1.-age)*smoothstep(2.5,8.,-p.z));
          // Extrude perpendicular to the projected path, including at the edges of a wide FOV.
          vec3 d = mat3(viewMatrix)*pathDirection;
          vec2 axis = d.xy*p.z - d.z*p.xy;
          vec2 side = dot(axis,axis) > .00001 ? normalize(vec2(-axis.y,axis.x)) : vec2(1.,0.);
          p.xy += side*sideSign*(.13+.19*age);
          gl_Position = projectionMatrix*p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying vec2 vFade;
        void main() {
          float edge = 1.-smoothstep(.04,1.,abs(vFade.x));
          gl_FragColor = vec4(uColor,edge*vFade.y*vFade.y*.53);
          ${GLOW_OUT}
        }`,
    }));
    this.mesh.name = 'boost-wake';
    this.mesh.visible = this.mesh.frustumCulled = false;
    this.mesh.material.forceSinglePass = true;
  }

  clear(): void {
    this.mesh.visible = false;
    this.count = this.elapsed = 0;
  }

  update(root: THREE.Object3D, dt: number, gen: number, active: boolean): void {
    if (gen !== this.generation) {
      this.clear();
      this.generation = gen;
    }
    this.elapsed += dt;
    for (let i = 0; i < this.count; i++) this.ages[i] += dt;
    while (this.count && this.ages[this.count-1]! >= LIFETIME) this.count--;
    if (active) {
      this.point.copy(this.port).applyQuaternion(root.quaternion).add(root.position);
      if (this.count && Math.hypot(this.point.x-this.history[0]!,this.point.y-this.history[1]!,this.point.z-this.history[2]!) > 22) this.clear();
      if (!this.count || this.elapsed >= PERIOD) {
        this.count = Math.min(COUNT,this.count+1);
        this.history.copyWithin(6,0,(this.count-1)*6);
        this.ages.copyWithin(1,0,this.count-1);
        this.elapsed %= PERIOD;
      }
      this.ages[0] = 0;
      this.point.toArray(this.history,0);
      this.point.copy(this.starboard).applyQuaternion(root.quaternion).add(root.position).toArray(this.history,3);
    }
    this.mesh.visible = this.count > 1;
    if (!this.mesh.visible) return;
    for (let i = 0; i < this.count; i++) {
      for (let j = 0; j < 4; j++) {
        const start = 6*i + (j < 2 ? 0 : 3);
        const from = i === 0 ? start : start - 6;
        const to = i === this.count - 1 ? start : start + 6;
        this.position.setXYZ(4*i+j,this.history[start]!,this.history[start+1]!,this.history[start+2]!);
        this.direction.setXYZ(4*i+j, this.history[to]! - this.history[from]!,
          this.history[to+1]! - this.history[from+1]!, this.history[to+2]! - this.history[from+2]!);
        this.along.setX(4*i+j,this.ages[i]! / LIFETIME);
      }
    }
    this.geo.setDrawRange(0,(this.count-1)*12);
    this.direction.needsUpdate = this.position.needsUpdate = this.along.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mesh.material.dispose();
  }
}
