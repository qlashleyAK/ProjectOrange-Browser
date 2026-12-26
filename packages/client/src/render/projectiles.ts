import * as THREE from 'three';
import type { MissileView, PickupView, ProjView } from '../view';
import type { Effects } from './effects';
import { GLOW_OUT } from './output';

const MAX_PROJ = 600;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1);

/**
 * Instanced glowing streaks. Each is one camera-facing quad shaded as a capsule of light from `tail` to
 * `head`: a white-hot thread inside a colored sheath, brightest at the head. A streak never gets thinner than
 * a couple of pixels, so distant fire stays readable, and it fades out right in front of the lens.
 */
class Streaks {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private n = 0;
  private tail: THREE.InstancedBufferAttribute;
  private head: THREE.InstancedBufferAttribute;
  private tint: THREE.InstancedBufferAttribute;

  constructor(private max: number) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.tail = attribute(3); this.head = attribute(3); this.tint = attribute(4);
    geo.setAttribute('aTail', this.tail);
    geo.setAttribute('aHead', this.head);
    geo.setAttribute('aTint', this.tint);
    geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
      vertexShader: /* glsl */ `
        attribute vec3 aTail, aHead; attribute vec4 aTint;
        varying vec2 vP; varying vec3 vShape; varying vec3 vTint;
        void main() {
          vec4 a = viewMatrix * vec4(aTail, 1.), b = viewMatrix * vec4(aHead, 1.);
          float za = max(.05, -a.z), zb = max(.05, -b.z), z = mix(za, zb, position.y);
          vec2 axis = b.xy / zb - a.xy / za;
          float len = length(axis);
          axis = len > 1e-5 ? axis / len : vec2(1., 0.);
          float r = max(aTint.w, z * .0042);
          float L = len * z;
          float s = mix(-r, L + r, position.y);
          vec4 p = mix(a, b, position.y);
          p.xy += axis * (position.y > .5 ? r : -r) + vec2(axis.y, -axis.x) * position.x * r;
          vP = vec2(position.x * r, s);
          vShape = vec3(r, L, smoothstep(.6, 4., z));
          vTint = aTint.rgb;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec3 vShape; varying vec3 vTint;
        void main() {
          float d = length(vec2(vP.x, vP.y - clamp(vP.y, 0., vShape.y))) / vShape.x;
          if (d >= 1.) discard;
          float along = clamp((vP.y + vShape.x) / (vShape.y + vShape.x), 0., 1.);
          float body = (.12 + .88 * along * along) * vShape.z;
          float thread = smoothstep(.27, .07, d), sheath = (1. - d) * (1. - d);
          float peak = max(vTint.r, max(vTint.g, vTint.b));
          vec3 col = vTint * (sheath * sheath * 1.8 + thread * 1.6) + mix(vTint, vec3(peak), .7) * thread * 1.5;
          gl_FragColor = vec4(col * body, 1.);
          ${GLOW_OUT}
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  begin(): void { this.n = 0; }

  /** `radius` is the outside of the glow; the hot thread is about a fifth of it. */
  add(tail: THREE.Vector3, head: THREE.Vector3, radius: number, color: THREE.Color): void {
    if (this.n >= this.max) return;
    this.tail.setXYZ(this.n, tail.x, tail.y, tail.z);
    this.head.setXYZ(this.n, head.x, head.y, head.z);
    this.tint.setXYZW(this.n, color.r, color.g, color.b, radius);
    this.n++;
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    this.tail.needsUpdate = this.head.needsUpdate = this.tint.needsUpdate = true;
  }
}

/** Tracers, stretched along their velocity. Length ∝ speed × 0.03 s. */
export class ProjectileRenderer {
  private streaks = new Streaks(MAX_PROJ);

  constructor(scene: THREE.Scene) { scene.add(this.streaks.mesh); }

  update(list: ProjView[]): void {
    this.streaks.begin();
    for (const p of list) {
      const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z) || 1;
      _d.set(p.vel.x / speed, p.vel.y / speed, p.vel.z / speed);
      const w = p.weapon;
      let len = Math.max(0.6, speed * 0.03), width = Math.max(0.55, w.radius * 3.6);
      switch (w.visual) {
        case 'pellet': len *= 0.55; width = 0.62; break;
        case 'spine': len *= 1.25; width = 0.6; break;
        case 'flak': len = 1.4; width = 1.9; break;
        case 'slug': len *= 1.2; width = 1.15; break;
        default: break;
      }
      // don't draw the tracer behind the muzzle on its first frame
      len *= Math.min(1, Math.max(0.15, p.age / 0.03));
      _p.set(p.pos.x, p.pos.y, p.pos.z);
      _s.copy(_p).addScaledVector(_d, -len);
      this.streaks.add(_s, _p, width, _c.set(w.color).multiplyScalar(1.35));
    }
    this.streaks.end();
  }
}

const TRAIL_SAMPLES = 32;
const TRAIL_FADE = 1.5;
const WARM = new THREE.Color(0xfff1d6);
const TORPEDO = new THREE.Color(0xff3fd0);

interface Trail {
  mesh: THREE.Mesh;
  hist: Float32Array;
  count: number;
  color: THREE.Color;
  width: number;
  lastSeen: number;
  /** seconds of fade left once the missile is gone; negative while it is still flying */
  fade: number;
  smokeT: number;
}

function ribbonMesh(): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3));
  geo.setAttribute('side', new THREE.BufferAttribute(Float32Array.from({ length: TRAIL_SAMPLES * 2 }, (_, i) => (i % 2 ? -1 : 1)), 1));
  const index = new Uint16Array((TRAIL_SAMPLES - 1) * 6);
  for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    index.set([a, b, d, a, d, c], i * 6);
  }
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute float side; varying float vSide; varying vec3 vCol; void main(){ vSide = side; vCol = color; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
    // a bright thread down a soft ribbon, so the trail has no hard edge
    fragmentShader: `varying float vSide; varying vec3 vCol; void main(){ float d = abs(vSide); gl_FragColor = vec4(vCol * ((1. - d) * (1. - d) + 1.6 * smoothstep(.3, .0, d)), 1.);
      ${GLOW_OUT}
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

const blankTrail = (): Trail => ({ mesh: ribbonMesh(), hist: new Float32Array(TRAIL_SAMPLES * 3), count: 0, color: new THREE.Color(), width: 1, lastSeen: 0, fade: -1, smokeT: 0 });

/** Missiles: a bright body, a camera-facing ribbon, and a short smoke wake. The ribbon fades for 1.5 s after impact. */
export class MissileRenderer {
  private bodies: THREE.InstancedMesh;
  private flames = new Streaks(128);
  private trails = new Map<number, Trail>();
  private pool: Trail[] = [];
  private group = new THREE.Group();
  private frame = 0;
  private side = new THREE.Vector3();

  constructor(scene: THREE.Scene, private effects: Effects) {
    const g = new THREE.CylinderGeometry(0.18, 0.55, 4.2, 8);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ fog: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
    this.bodies = new THREE.InstancedMesh(g, mat, 128);
    this.bodies.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(128 * 3), 3);
    this.bodies.frustumCulled = false;
    this.bodies.count = 0;
    scene.add(this.bodies, this.flames.mesh, this.group);
    // one ribbon is there from the start, so its shader is compiled with the scene and not when the first missile flies
    const spare = blankTrail();
    spare.mesh.visible = false;
    this.group.add(spare.mesh);
    this.pool.push(spare);
  }

  private trail(id: number, color: number, width: number): Trail {
    let t = this.trails.get(id);
    if (t) return t;
    t = this.pool.pop() ?? blankTrail();
    t.mesh.visible = true;
    t.count = 0;
    t.fade = -1;
    t.width = width;
    t.color.copy(color === TORPEDO.getHex() ? TORPEDO : WARM);
    this.group.add(t.mesh);
    this.trails.set(id, t);
    return t;
  }

  private layRibbon(t: Trail, camera: THREE.Camera, alpha: number): void {
    const pos = t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = t.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const p = pos.array as Float32Array;
    const c = col.array as Float32Array;
    const n = t.count;
    const cam = camera.position;
    for (let i = 0; i < n; i++) {
      const x = t.hist[i * 3]!, y = t.hist[i * 3 + 1]!, z = t.hist[i * 3 + 2]!;
      const j = i === 0 ? 1 : i - 1;
      const dx = t.hist[j * 3]! - x, dy = t.hist[j * 3 + 1]! - y, dz = t.hist[j * 3 + 2]! - z;
      this.side.set(dy * (cam.z - z) - dz * (cam.y - y), dz * (cam.x - x) - dx * (cam.z - z), dx * (cam.y - y) - dy * (cam.x - x));
      if (this.side.lengthSq() < 1e-6) this.side.set(0, 1, 0);
      else this.side.normalize();
      const w = t.width * Math.pow(1 - i / TRAIL_SAMPLES, 0.7);
      this.side.multiplyScalar(w);
      const o = i * 6;
      p[o] = x + this.side.x; p[o + 1] = y + this.side.y; p[o + 2] = z + this.side.z;
      p[o + 3] = x - this.side.x; p[o + 4] = y - this.side.y; p[o + 5] = z - this.side.z;
      const k = alpha * Math.pow(1 - i / TRAIL_SAMPLES, 1.3) * 1.5;
      c[o] = c[o + 3] = t.color.r * k;
      c[o + 1] = c[o + 4] = t.color.g * k;
      c[o + 2] = c[o + 5] = t.color.b * k;
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    t.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  }

  update(list: MissileView[], dt: number, camera: THREE.Camera): void {
    this.frame++;
    this.flames.begin();
    let n = 0;
    for (const m of list) {
      const speed = Math.hypot(m.vel.x, m.vel.y, m.vel.z) || 1;
      _d.set(m.vel.x / speed, m.vel.y / speed, m.vel.z / speed);
      _p.set(m.pos.x, m.pos.y, m.pos.z);
      _q.setFromUnitVectors(Z, _d);
      const big = m.kind === 'torpedo' ? 2.4 : m.kind === 'swarm' ? 0.55 : 1.15;
      _s.set(big, big, big * 1.15);
      _m.compose(_p, _q, _s);
      const glowPos = _p.clone().addScaledVector(_d, -1.3 * big);
      if (n < 128) {
        this.bodies.setMatrixAt(n, _m);
        const hot = _c.copy(m.color === TORPEDO.getHex() ? TORPEDO : WARM);
        this.bodies.setColorAt(n, hot.multiplyScalar(m.kind === 'torpedo' ? 2.6 : 1.8));
        _s.copy(_p).addScaledVector(_d, -4.6 * big);
        this.flames.add(_s, glowPos, big * 1.5, hot);
        n++;
      }
      const t = this.trail(m.id, m.color, (m.kind === 'torpedo' ? 1.8 : m.kind === 'swarm' ? 0.45 : 0.9) * 1);
      t.lastSeen = this.frame;
      t.fade = -1;
      if (t.count < TRAIL_SAMPLES) t.count++;
      t.hist.copyWithin(3, 0, (TRAIL_SAMPLES - 1) * 3);
      t.hist[0] = _p.x; t.hist[1] = _p.y; t.hist[2] = _p.z;
      this.layRibbon(t, camera, 1);
      t.smokeT -= dt;
      if (t.smokeT <= 0) {
        t.smokeT = m.kind === 'swarm' ? 0.12 : 0.08;
        this.effects.smokeAt(glowPos, _d.clone().multiplyScalar(-6), 0.7 * big, 0.9, 0x8d939c, 1.3);
      }
    }
    this.flames.end();
    this.bodies.count = n;
    this.bodies.instanceMatrix.needsUpdate = true;
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
    for (const [id, t] of this.trails) {
      if (t.lastSeen === this.frame) continue;
      if (t.fade < 0) t.fade = TRAIL_FADE;
      t.fade -= dt;
      if (t.fade <= 0 || t.count < 2) {
        this.group.remove(t.mesh);
        this.trails.delete(id);
        this.pool.push(t);
        continue;
      }
      this.layRibbon(t, camera, t.fade / TRAIL_FADE);
    }
  }
}

/** ORANGE_HEX leaned a little toward yellow, so it still reads as orange (not red) once it glows. */
const PEEL = 0xff7c12;

/** Paired folded leaves with pale midribs, cut from one indexed mesh. */
function citrusLeaves(): THREE.BufferGeometry {
  const points: number[] = [], colors: number[] = [], indices: number[] = [];
  for (const side of [1, -1]) {
    const size = side === 1 ? 1 : .72;
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, arch = Math.sin(Math.PI * t);
      const base = points.length / 3;
      for (const across of [-1, -.075, .075, 1]) {
        const fold = Math.abs(across);
        const width = across * (.235 * arch + .004);
        points.push(side * t * size, .78 + t * .39 + (.31 - .11 * fold) * arch + width * side * .5,
          width * size + t * .22);
        const color = new THREE.Color(fold < .1 ? 0xc8f381 : across < 0 ? 0x70d343 : 0x3cab47);
        colors.push(...color.multiplyScalar(.55 + .6 * t).toArray());
      }
      if (i > 0) for (let j = base; j < base + 3; j++) indices.push(j-4,j,j+1,j-4,j+1,j-3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Oranges: emissive core + halo + gentle bob/spin. Drops blink during their last seconds. */
export class PickupRenderer {
  private cores: THREE.InstancedMesh;
  private halos: THREE.InstancedMesh;
  private leaves: THREE.InstancedMesh;

  constructor(scene: THREE.Scene) {
    const core = new THREE.SphereGeometry(1, 32, 14);
    const position = core.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const rib = 1 + .018 * Math.cos(8 * Math.atan2(z, x)) * y * y;
      position.setXYZ(i, x * rib, y * (.94 - .14 * Math.pow(y, 24)), z * rib);
    }
    core.computeVertexNormals();
    const peel = new THREE.MeshStandardMaterial({
      color: PEEL, emissive: PEEL, emissiveIntensity: .8, roughness: .4, fog: false,
    });
    peel.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPeel;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPeel = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPeel;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rim = 1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
          float shade = smoothstep(-.97,.93,vPeel.y);
          float pores = sin(97.*vPeel.x+vPeel.z*26.) * sin(122.*vPeel.y+vPeel.z*88.);
          float closeUp = 1.-smoothstep(.009,.04,length(fwidth(vPeel)));
          totalEmissiveRadiance *= mix(vec3(.62,.42,.3),vec3(1.25,1.4,1.2),shade) * (1. + pores*closeUp*.12);
          totalEmissiveRadiance += vec3(1.7,.62,.08)*rim*rim*rim;
        `);
    };
    this.cores = new THREE.InstancedMesh(core, peel, 128);
    this.cores.frustumCulled = false;
    const haloTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,128,24,0.9)'); g.addColorStop(0.4, 'rgba(255,128,24,0.25)'); g.addColorStop(1, 'rgba(255,128,24,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    this.halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: haloTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, color: new THREE.Color(.95, .95, .95), fog: false,
    }), 128);
    this.halos.frustumCulled = false;
    this.leaves = new THREE.InstancedMesh(citrusLeaves(), new THREE.MeshStandardMaterial({
      vertexColors: true, emissive: 0x1c5a0e, roughness: .55, side: THREE.DoubleSide, fog: false,
    }), 128);
    this.leaves.frustumCulled = false;
    this.cores.count = this.halos.count = this.leaves.count = 0;
    scene.add(this.cores, this.halos, this.leaves);
  }

  static radius(units: number): number { return 0.9 + 0.22 * Math.min(6, units); }

  update(list: PickupView[], t: number, camera: THREE.Camera): void {
    let n = 0;
    for (const p of list) {
      if (n >= 128) break;
      const blinking = p.drop && p.expireIn < 5;
      if (blinking && Math.sin(t * Math.PI * 2 * (p.expireIn < 2 ? 6 : 3)) < -0.3) continue;
      const r = PickupRenderer.radius(p.units);
      const bob = Math.sin(t * 2 + p.id) * 0.25;
      _p.set(p.pos.x, p.pos.y + bob, p.pos.z);
      _q.setFromAxisAngle(_d.set(0.2, 1, 0.1).normalize(), t * 1.2 + p.id);
      const pulse = 1 + 0.05 * Math.sin(t * 5 + p.id * 1.7);
      _s.setScalar(r * pulse);
      _m.compose(_p, _q, _s);
      this.cores.setMatrixAt(n, _m);
      this.leaves.setMatrixAt(n, _m);
      _s.setScalar(r * 4.5 * pulse);
      _m.compose(_p, camera.quaternion, _s);
      this.halos.setMatrixAt(n, _m);
      n++;
    }
    this.cores.count = this.halos.count = this.leaves.count = n;
    this.cores.instanceMatrix.needsUpdate = this.halos.instanceMatrix.needsUpdate = this.leaves.instanceMatrix.needsUpdate = true;
  }
}
