import * as THREE from 'three';
import { HANGAR_LOOK } from '../render/looks';
import { PickupRenderer } from '../render/projectiles';
import type { PickupView } from '../view';

const TAU = Math.PI * 2;
/** the hangar's key light, from the upper right */
const SUN = new THREE.Vector3(0.62, 0.5, 0.36).normalize();
const MOON = new THREE.Vector3(0.6, 0.3, -1).normalize();

/** The same rocks, moon and stray oranges as the page's hangar, but all the way around the cockpit. */
export class Space {
  readonly scene = new THREE.Scene();
  readonly suns: THREE.DirectionalLight[];
  readonly hemi: THREE.HemisphereLight;
  private belt: THREE.InstancedMesh;
  private fruit = new PickupRenderer(this.scene);
  private strays: PickupView[] = [];
  private time = 0;

  constructor() {
    const { scene } = this;
    let seed = 107;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    scene.add(sky(), stars(rand), moon());
    const key = new THREE.DirectionalLight(0xfff6e8, 2.5); key.position.copy(SUN);
    const rim = new THREE.DirectionalLight(0x9fe6ff, 1.1); rim.position.set(0.2, 0.3, -1);
    // the enormous orange with the menu on it hangs off the left side and throws its color back at the ship
    const bounce = new THREE.DirectionalLight(0xff7a1c, 0.85); bounce.position.set(-1, -0.1, -0.7);
    const { hemi } = HANGAR_LOOK;
    this.suns = [key, rim, bounce];
    this.hemi = new THREE.HemisphereLight(hemi.sky, hemi.ground, hemi.intensity * 0.7);
    scene.add(...this.suns, this.hemi);

    const rock = new THREE.IcosahedronGeometry(1, 1), p = rock.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = 0.87 + 0.18 * Math.sin(9 * x + 4 * y - 3 * z);
      p.setXYZ(i, x * r, y * r, z * r);
    }
    rock.computeVertexNormals();
    this.belt = new THREE.InstancedMesh(rock, new THREE.MeshLambertMaterial({ color: 0x33464a, flatShading: true, fog: false }), 260);
    const body = new THREE.Object3D();
    for (let i = 0; i < this.belt.count; i++) {
      // a tilted ring around the pilot, thickest where the moon is
      const a = rand() * TAU, far = 60 + Math.pow(rand(), 0.6) * 420, size = (0.4 + Math.pow(rand(), 7) * 9) * (far / 200 + 0.4);
      body.position.set(Math.cos(a) * far, Math.sin(a * 1 + 0.9) * far * 0.32 + (rand() - 0.5) * far * 0.22, Math.sin(a) * far);
      body.rotation.set(rand() * 6, rand() * 6, rand() * 6);
      body.scale.set(size, size * (0.5 + rand() * 0.45), size * 0.85);
      body.updateMatrix();
      this.belt.setMatrixAt(i, body.matrix);
    }
    this.belt.frustumCulled = false;
    scene.add(this.belt);

    // degrees right, degrees up, meters away: clear of the menus, where a turned head finds them
    [[46, 6, 17], [57, 19, 26], [40, 24, 38], [71, -2, 21], [1, 25, 34], [-7, 36, 44], [-47, 13, 19], [-62, 2, 33], [-80, 24, 24], [104, 12, 28], [-128, 10, 22], [150, 30, 30]]
      .forEach(([side, up, far], id) => {
        const a = side! / 180 * Math.PI, e = up! / 180 * Math.PI, r = Math.cos(e) * far!;
        this.strays.push({ id, pos: { x: Math.sin(a) * r, y: Math.sin(e) * far!, z: -Math.cos(a) * r }, units: 1 + (id % 3), drop: false, expireIn: 99, killerId: -1 });
      });
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.belt.rotation.y = this.time * 0.0035;
    this.strays.forEach((s, i) => { s.pos.x += Math.sin(this.time * 0.13 + i * 2) * dt * 0.12; s.pos.y += Math.cos(this.time * 0.17 + i) * dt * 0.1; });
    this.fruit.update(this.strays, this.time, camera);
  }
}

function noise(x: number, y: number, z: number): number {
  const h = (i: number, j: number, k: number) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - k);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(h(i, j, k), h(i + 1, j, k), u), l(h(i, j + 1, k), h(i + 1, j + 1, k), u), v), l(l(h(i, j, k + 1), h(i + 1, j, k + 1), u), l(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), u), v), w);
}
const cloud = (x: number, y: number, z: number) => noise(x, y, z) * 0.55 + noise(x * 2.1, y * 2.1, z * 2.1) * 0.29 + noise(x * 4.4, y * 4.4, z * 4.4) * 0.16;

/** Petrol dark with a river of dust across it. Soft enough to live in vertex colors. */
function sky(): THREE.Mesh {
  const g = new THREE.SphereGeometry(2200, 72, 48);
  const p = g.getAttribute('position'), c = new Float32Array(p.count * 3), d = new THREE.Vector3(), tint = new THREE.Color();
  const across = new THREE.Vector3(-0.35, 0.86, 0.32).normalize();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const n = cloud(d.x * 2.4 + 3, d.y * 2.4, d.z * 2.4), fine = cloud(d.x * 5 + 9, d.y * 5, d.z * 5);
    const river = Math.exp(-(((d.dot(across) + (n - 0.5) * 0.5) * 3) ** 2));
    const base = 0.011 + 0.014 * (d.y * 0.5 + 0.5);
    tint.setRGB(base * 0.32 + river * n * 0.022, base * 1.02 + river * (0.05 * n + 0.05 * fine * fine), base * 1.25 + river * (0.058 * n + 0.05 * fine * fine), THREE.LinearSRGBColorSpace);
    tint.toArray(c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false, dithering: true }));
  m.renderOrder = -5;
  m.frustumCulled = false;
  return m;
}

function stars(rand: () => number): THREE.Points {
  const n = 1500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = rand() * 2 - 1, a = rand() * TAU, r = Math.sqrt(1 - y * y), light = 0.12 + Math.pow(rand(), 5) * 0.95;
    pos.set([Math.cos(a) * r * 2100, y * 2100, Math.sin(a) * r * 2100], i * 3);
    col.set([light * 0.86, light * 0.97, light], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.4, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  p.renderOrder = -4;
  p.frustumCulled = false;
  return p;
}

/** Chalk, with darker seas, lit hard from the upper right: something pale for the canopy frame to stand against. */
function moon(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.ShaderMaterial({
    name: 'moon', uniforms: { uSun: { value: new THREE.Vector3(0.84, 0.5, 0.2).normalize() } },
    vertexShader: 'varying vec3 vP, vN; void main() { vP = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      varying vec3 vP, vN;
      float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { return noise(p) * .5 + noise(p * 2.1) * .26 + noise(p * 4.3) * .14 + noise(p * 8.9) * .1; }
      void main() {
        float seas = smoothstep(.42, .6, fbm(vP * 2.2 + 4.)), rough = fbm(vP * 11. + 1.) - .5;
        float lit = smoothstep(-.06, .7, dot(normalize(vN), uSun) + rough * .22);
        vec3 chalk = mix(vec3(.52, .62, .60), vec3(.24, .36, .37), seas) * (1. + rough * .6);
        gl_FragColor = vec4(chalk * lit * .5 + vec3(.003, .012, .015), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.position.copy(MOON).multiplyScalar(1500);
  m.scale.setScalar(470);
  m.renderOrder = -3;
  return m;
}
