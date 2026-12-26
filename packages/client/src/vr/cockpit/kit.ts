import * as THREE from 'three';
import { mirrorX, smoothNormals } from '../../ships/builders';

/** What a part is made of. `gloss` 0 (felt) to 1 (glass); `glow` makes it a light, `tint` gives it the pilot's own color. */
export interface Finish { color: number; gloss: number; glow?: number; tint?: boolean }
export type V3 = [number, number, number];

/** A light that never moves relative to the cockpit, so what it does to the parts around it is worked out once. */
export interface FixedLight { at: V3; toward: V3; reach: number; channel: 'panel' | 'dial' }

interface Part { geometry: THREE.BufferGeometry; finish: Finish }

/** Everywhere a strapped-in pilot can put their eyes. */
const HEAD: V3[] = [-0.38, 0.38].flatMap((x) => [-0.32, 0.3].flatMap((y) => [-0.5, 0.36].map((z): V3 => [x, y, z])));

/** Collects the parts of a cockpit and turns them into one mesh: one draw call however much is bolted on. */
export class Kit {
  private parts: Part[] = [];

  add(geometry: THREE.BufferGeometry, finish: Finish, at?: THREE.Matrix4 | V3, turn?: V3): this {
    if (at instanceof THREE.Matrix4) geometry.applyMatrix4(at);
    else if (at) geometry.applyMatrix4(pose(at, turn));
    this.parts.push({ geometry, finish });
    return this;
  }

  /** The part and its mirror image on the other side of the cockpit. */
  pair(geometry: THREE.BufferGeometry, finish: Finish, at?: THREE.Matrix4 | V3, turn?: V3): this {
    this.add(geometry, finish, at, turn);
    this.parts.push({ geometry: mirrorX(geometry), finish });
    return this;
  }

  /**
   * One geometry with paint, gloss, baked contact shadow and baked light per vertex. `fixed` parts never move, so
   * the faces that no pilot could lean far enough to see are dropped (about half) once they have cast their shadow.
   * Takes a good part of a second on a headset, so it stops for breath often: see `advance`.
   */
  *build({ lights = [] as FixedLight[], fixed = false } = {}): Work<THREE.BufferGeometry> {
    const { parts } = this, shade = new Shade(lights), corners = new Corners(shade), faces: number[] = [];
    this.parts = [];
    for (const part of parts) {
      if (part.geometry.index) part.geometry = part.geometry.toNonIndexed();
      yield* shade.block(part.geometry.getAttribute('position').array);
    }
    for (const { geometry, finish } of parts) {
      const p = geometry.getAttribute('position').array, n = geometry.getAttribute('normal').array;
      for (let i = 0; i < p.length; i += 9) {
        if (i % 1152 === 0) yield;
        if (fixed && !seen(p, i)) continue;
        for (let k = i; k < i + 9; k += 3) faces.push(corners.add([p[k]!, p[k + 1]!, p[k + 2]!], [n[k]!, n[k + 1]!, n[k + 2]!], finish));
      }
      geometry.dispose();
    }
    const index = yield* refine(faces, corners);
    const { count } = corners, paint = new Uint8Array(count * 4), surface = new Uint8Array(count * 4), n8 = new Int8Array(count * 4);
    const c = new THREE.Color(), tinted: number[] = [];
    for (let i = 0; i < count; i++) {
      if (i % 4096 === 0) yield;
      const f = corners.finish[i]!, v = i * 3, k = i * 4;
      if (f.tint) tinted.push(i);
      c.set(f.color);
      // square roots spend the 8 bits where the eye does: in the darks
      paint[k] = Math.sqrt(c.r) * 255; paint[k + 1] = Math.sqrt(c.g) * 255; paint[k + 2] = Math.sqrt(c.b) * 255; paint[k + 3] = corners.light[v]! * 255;
      surface[k] = f.gloss * 255; surface[k + 1] = Math.min(1, (f.glow ?? 0) / 4) * 255;
      surface[k + 2] = corners.light[v + 1]! * 255; surface[k + 3] = corners.light[v + 2]! * 255;
      for (let j = 0; j < 3; j++) n8[k + j] = corners.normal[v + j]! * 127;
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n8, 4, true));
    g.setAttribute('aPaint', new THREE.BufferAttribute(paint, 4, true));
    g.setAttribute('aSurface', new THREE.BufferAttribute(surface, 4, true));
    g.userData.tinted = tinted;
    return g;
  }
}

/** Give the `tint` parts of a built geometry this color. */
export function tint(g: THREE.BufferGeometry, color: THREE.Color): void {
  const paint = g.getAttribute('aPaint') as THREE.BufferAttribute;
  for (const i of g.userData.tinted as number[]) paint.setXYZ(i, Math.sqrt(color.r), Math.sqrt(color.g), Math.sqrt(color.b));
  paint.needsUpdate = true;
}

/** Something slow that can be done a little at a time. */
export type Work<T> = Generator<void, T>;

/** Get on with it for `ms` milliseconds; returns the result once there is one. */
export function advance<T>(work: Work<T>, ms = Infinity): T | null {
  const until = performance.now() + ms;
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() >= until) return null;
  }
}

/** Whether a triangle shows its front to anywhere the pilot's head can be. */
function seen(p: ArrayLike<number>, i: number): boolean {
  const ux = p[i + 3]! - p[i]!, uy = p[i + 4]! - p[i + 1]!, uz = p[i + 5]! - p[i + 2]!;
  const vx = p[i + 6]! - p[i]!, vy = p[i + 7]! - p[i + 1]!, vz = p[i + 8]! - p[i + 2]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  return HEAD.some(([x, y, z]) => (x - p[i]!) * nx + (y - p[i + 1]!) * ny + (z - p[i + 2]!) * nz > 0);
}

/** The vertices of a cockpit being built, shared wherever triangles agree on place, direction and finish, and what light each gets. */
class Corners {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly finish: Finish[] = [];
  /** openness, light from the screens, light from the dial: 0..1 each */
  readonly light: number[] = [];
  /** one number per point in space, whatever faces meet there */
  readonly spot: number[] = [];
  private known = new Map<string, number>();
  private spots = new Map<string, number>();
  private finishes = new Map<Finish, number>();

  constructor(readonly shade: Shade) {}
  get count(): number { return this.finish.length; }

  add(p: V3, n: V3, finish: Finish): number {
    let f = this.finishes.get(finish);
    if (f === undefined) this.finishes.set(finish, f = this.finishes.size);
    const where = `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)},${Math.round(p[2] * 2e4)}`;
    const key = `${where},${Math.round(n[0] * 60)},${Math.round(n[1] * 60)},${Math.round(n[2] * 60)},${f}`;
    let i = this.known.get(key);
    if (i !== undefined) return i;
    this.known.set(key, i = this.count);
    let spot = this.spots.get(where);
    if (spot === undefined) this.spots.set(where, spot = this.spots.size);
    this.position.push(...p); this.normal.push(...n); this.finish.push(finish); this.spot.push(spot);
    this.light.push(...this.shade.at(p, n));
    return i;
  }

  /** The point between some vertices of one face, and the way it faces. */
  between(...of: number[]): [p: V3, n: V3] {
    const mean = (a: number[], j: number) => of.reduce((sum, i) => sum + a[i * 3 + j]!, 0) / of.length;
    const p = [0, 1, 2].map((j) => mean(this.position, j)) as V3, n = [0, 1, 2].map((j) => mean(this.normal, j)) as V3, l = Math.hypot(...n) || 1;
    return [p, [n[0] / l, n[1] / l, n[2] / l]];
  }

  /** Whether blending the light at these corners would come out visibly wrong between them. */
  off(...of: number[]): boolean {
    const real = this.shade.at(...this.between(...of));
    return real.some((v, j) => Math.abs(v - of.reduce((sum, i) => sum + this.light[i * 3 + j]!, 0) / of.length) > (j ? 0.07 : 0.2));
  }

  apart(a: number, b: number): number {
    const p = this.position;
    return Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!);
  }
}

/** No triangle has a side longer than the first of these, and sides shorter than the second are left alone. Meters. */
const COARSE = 0.34, FINE = 0.08;

/**
 * Cut the triangles until the light at their corners describes the light on them. Whether to halve a side is settled
 * once for everything that meets along it, so no cracks open between a face cut fine and its neighbor.
 */
function* refine(faces: number[], c: Corners): Work<number[]> {
  const settled = new Map<number, boolean>(), done: number[] = [];
  const edge = (a: number, b: number) => (a < b ? a * 0x4000000 + b : b * 0x4000000 + a);
  for (let pass = 0; pass < 9 && faces.length; pass++) {
    const halved = new Set<number>(), live: number[] = [];
    for (let i = 0; i < faces.length; i += 3) {
      if (i % 768 === 0) yield;
      const t = [faces[i]!, faces[i + 1]!, faces[i + 2]!] as const;
      const sides = [c.apart(t[0], t[1]), c.apart(t[1], t[2]), c.apart(t[2], t[0])], longest = Math.max(sides[0]!, sides[1]!, sides[2]!);
      // most of a cockpit is knobs and bolts, too small to cut
      if (longest <= FINE) { done.push(...t); continue; }
      live.push(...t);
      let clean = true;
      for (let k = 0; k < 3; k++) {
        if (sides[k]! <= FINE) continue;
        const a = t[k]!, b = t[(k + 1) % 3]!, id = edge(a, b);
        let cut = settled.get(id);
        if (cut === undefined) settled.set(id, cut = sides[k]! > COARSE || c.off(a, b));
        if (cut) { halved.add(edge(c.spot[a]!, c.spot[b]!)); clean = false; }
      }
      if (clean && longest > FINE * 2 && c.off(...t)) { const k = sides.indexOf(longest); halved.add(edge(c.spot[t[k]!]!, c.spot[t[(k + 1) % 3]!]!)); }
    }
    faces = live;
    if (!halved.size) break;
    const next: number[] = [];
    for (let i = 0; i < faces.length; i += 3) {
      if (i % 768 === 0) yield;
      const t = [faces[i]!, faces[i + 1]!, faces[i + 2]!];
      const mid = t.map((a, k) => { const b = t[(k + 1) % 3]!; return halved.has(edge(c.spot[a]!, c.spot[b]!)) ? c.add(...c.between(a, b), c.finish[a]!) : -1; });
      const n = mid.filter((m) => m >= 0).length;
      if (n === 0) next.push(...t);
      else if (n === 3) next.push(t[0]!, mid[0]!, mid[2]!, mid[0]!, t[1]!, mid[1]!, mid[2]!, mid[1]!, t[2]!, mid[0]!, mid[1]!, mid[2]!);
      else {
        // turn it so that the first side is halved, and with two halved the second is as well
        const k = n === 1 ? mid.findIndex((m) => m >= 0) : (mid.findIndex((m) => m < 0) + 1) % 3;
        const [x, y, z] = [t[k]!, t[(k + 1) % 3]!, t[(k + 2) % 3]!], m = mid[k]!, o = mid[(k + 1) % 3]!;
        if (n === 1) next.push(x, m, z, m, y, z);
        else if (c.apart(x, o) < c.apart(m, z)) next.push(m, y, o, x, m, o, x, o, z);
        else next.push(m, y, o, x, m, z, m, o, z);
      }
    }
    faces = next;
  }
  for (const i of faces) done.push(i);
  return done;
}

const CELL = 0.02;
const BOUNDS = { x: -1.4, y: -1.4, z: -2, nx: 140, ny: 120, nz: 170 };
const REACH = [0.03, 0.05, 0.08, 0.12, 0.17, 0.24, 0.33];
const WAYS: V3[] = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
  const l = Math.hypot(x, y, z);
  if (l) WAYS.push([x / l, y / l, z / l]);
}

/**
 * Light that never changes: how open each point is to the world around it, and what the instruments throw on it. The
 * parts are dropped into a coarse grid and every point looks out in thirteen-odd directions for something close by.
 * Creases, footwells and the undersides of hoods darken, which is most of what makes a pile of boxes read as one
 * built thing.
 */
class Shade {
  private solid = new Uint8Array(BOUNDS.nx * BOUNDS.ny * BOUNDS.nz);
  constructor(private lights: FixedLight[]) {}

  private cell(x: number, y: number, z: number): number {
    const i = Math.floor((x - BOUNDS.x) / CELL), j = Math.floor((y - BOUNDS.y) / CELL), k = Math.floor((z - BOUNDS.z) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= BOUNDS.nx || j >= BOUNDS.ny || k >= BOUNDS.nz ? -1 : (k * BOUNDS.ny + j) * BOUNDS.nx + i;
  }

  /** Something solid stands here: triangles, nine numbers each. */
  *block(p: ArrayLike<number>): Work<void> {
    let done = 0;
    for (let t = 0; t < p.length; t += 9) {
      const ax = p[t]!, ay = p[t + 1]!, az = p[t + 2]!, bx = p[t + 3]!, by = p[t + 4]!, bz = p[t + 5]!, cx = p[t + 6]!, cy = p[t + 7]!, cz = p[t + 8]!;
      const size = Math.max(Math.hypot(ax - bx, ay - by, az - bz), Math.hypot(bx - cx, by - cy, bz - cz), Math.hypot(cx - ax, cy - ay, cz - az));
      const steps = Math.ceil(size / (CELL * 0.7));
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const u = i / steps, w = j / steps, v = 1 - u - w;
          const c = this.cell(ax * u + bx * w + cx * v, ay * u + by * w + cy * v, az * u + bz * w + cz * v);
          if (c >= 0) this.solid[c] = 1;
        }
      }
      done += steps * steps;
      if (done > 20_000) { done = 0; yield; }
    }
    yield;
  }

  at([x, y, z]: V3, [a, b, c]: V3): [open: number, panel: number, dial: number] {
    let blocked = 0, total = 0;
    const lift = CELL * 1.3, sx = x + a * lift, sy = y + b * lift, sz = z + c * lift;
    for (const w of WAYS) {
      const facing = w[0] * a + w[1] * b + w[2] * c;
      if (facing <= 0.1) continue;
      total += facing;
      for (const r of REACH) {
        const hit = this.cell(sx + w[0] * r, sy + w[1] * r, sz + w[2] * r);
        if (hit >= 0 && this.solid[hit]) { blocked += facing * (1 - r / 0.42); break; }
      }
    }
    let panel = 0, dial = 0;
    for (const l of this.lights) {
      const dx = l.at[0] - x, dy = l.at[1] - y, dz = l.at[2] - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) + 1e-4;
      const arriving = (dx * a + dy * b + dz * c) / d, leaving = -(dx * l.toward[0] + dy * l.toward[1] + dz * l.toward[2]) / d;
      if (arriving <= 0 || leaving <= 0) continue;
      const e = (arriving * leaving * l.reach * l.reach) / (d2 + l.reach * l.reach * 0.35);
      if (l.channel === 'panel') panel += e; else dial += e;
    }
    return [Math.pow(1 - blocked / Math.max(total, 1e-3), 1.25), Math.min(1, Math.sqrt(panel)), Math.min(1, Math.sqrt(dial))];
  }
}

// ------------------------------------------------------------------ placing
const RAD = Math.PI / 180;
const ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);

export function pose(at: V3, turn: V3 = [0, 0, 0]): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0] * RAD, turn[1] * RAD, turn[2] * RAD));
  return new THREE.Matrix4().compose(new THREE.Vector3(...at), q, ONE);
}

/** A point `azimuth` degrees to the right of straight ahead and `elevation` above it, as far from the eye as `distance`. */
export const polar = (azimuth: number, elevation: number, distance: number): V3 => [
  Math.sin(azimuth * RAD) * Math.cos(elevation * RAD) * distance, Math.sin(elevation * RAD) * distance, -Math.cos(azimuth * RAD) * Math.cos(elevation * RAD) * distance,
];

/** A frame at `at` whose front (+z) looks at `target` (the pilot's eye unless told otherwise), upright, then rolled. */
export function facing(at: V3, target: V3 = [0, 0, 0], roll = 0): THREE.Matrix4 {
  const p = new THREE.Vector3(...at);
  const z = new THREE.Vector3(...target).sub(p).normalize();
  const x = new THREE.Vector3().crossVectors(Math.abs(z.y) > 0.98 ? SIDE : UP, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(p);
  return roll ? m.multiply(new THREE.Matrix4().makeRotationZ(roll * RAD)) : m;
}

/** A point on a placed frame. */
export function on(frame: THREE.Matrix4, x: number, y: number, z = 0): V3 {
  const v = new THREE.Vector3(x, y, z).applyMatrix4(frame);
  return [v.x, v.y, v.z];
}
export function frontOf(frame: THREE.Matrix4): V3 {
  const z = new THREE.Vector3().setFromMatrixColumn(frame, 2);
  return [z.x, z.y, z.z];
}
/** `frame` with something offset and turned on it. */
export const mount = (frame: THREE.Matrix4, at: V3, turn?: V3): THREE.Matrix4 => frame.clone().multiply(pose(at, turn));

// ------------------------------------------------------------------ shapes
/** Bend a geometry in place, then smooth it again. */
export function warp(g: THREE.BufferGeometry, bend: (p: THREE.Vector3) => void, crease = 40): THREE.BufferGeometry {
  const a = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) { bend(v.fromBufferAttribute(a, i)); a.setXYZ(i, v.x, v.y, v.z); }
  return smoothNormals(g, crease);
}

/**
 * A chamfered bar swept along a curve: canopy frames, sills, ribs. Its flat face, `width` across, keeps looking at
 * `toward` (the pilot) all the way along; `depth` runs away from them.
 */
export function rail(points: V3[], width: number | ((t: number) => number), depth: number | ((t: number) => number), { toward = [0, 0, 0] as V3, steps = 24, straight = false, chamfer = 0.28 } = {}): THREE.BufferGeometry {
  const pts = points.map((p) => new THREE.Vector3(...p));
  const curve = straight ? null : new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const n = straight ? pts.length - 1 : steps;
  const eye = new THREE.Vector3(...toward);
  const rings: THREE.Vector3[][] = [], out: THREE.Vector3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve ? curve.getPointAt(t) : pts[i]!;
    const along = curve ? curve.getTangentAt(t) : new THREE.Vector3().subVectors(pts[Math.min(i + 1, n)]!, pts[Math.max(i - 1, 0)]!).normalize();
    const front = eye.clone().sub(p);
    front.addScaledVector(along, -front.dot(along)).normalize();
    const side = new THREE.Vector3().crossVectors(along, front);
    const w = (typeof width === 'number' ? width : width(t)) / 2, d = (typeof depth === 'number' ? depth : depth(t)) / 2, c = Math.min(w, d) * 2 * chamfer;
    // the section: a rectangle with its corners cut, walked so that every face ends up looking outward
    const section: [number, number][] = [[w - c, d], [w, d - c], [w, -d + c], [w - c, -d], [-w + c, -d], [-w, -d + c], [-w, d - c], [-w + c, d]];
    rings.push(section.map(([s, f]) => p.clone().addScaledVector(side, s).addScaledVector(front, f)));
    out.push(section.map(([s, f], k) => {
      const [s1, f1] = section[(k + 1) % 8]!;
      return new THREE.Vector3().addScaledVector(side, f - f1).addScaledVector(front, s1 - s).normalize();
    }));
  }
  const pos: number[] = [], nor: number[] = [];
  const put = (p: THREE.Vector3, v: THREE.Vector3) => { pos.push(p.x, p.y, p.z); nor.push(v.x, v.y, v.z); };
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 8; k++) {
      const k1 = (k + 1) % 8;
      const a = rings[i]![k]!, b = rings[i]![k1]!, c = rings[i + 1]![k1]!, d = rings[i + 1]![k]!;
      const na = out[i]![k]!, nb = out[i + 1]![k]!;
      put(a, na); put(c, nb); put(b, na); put(a, na); put(d, nb); put(c, nb);
    }
  }
  for (const [ring, sign] of [[rings[0]!, -1], [rings[n]!, 1]] as const) {
    const v = new THREE.Vector3().crossVectors(ring[2]!.clone().sub(ring[0]!), ring[5]!.clone().sub(ring[0]!)).normalize();
    const along = new THREE.Vector3().subVectors(rings[sign < 0 ? 0 : n]![0]!, rings[sign < 0 ? 1 : n - 1]![0]!);
    if (v.dot(along) < 0) v.negate();
    for (let k = 1; k < 7; k++) {
      const tri = [ring[0]!, ring[k]!, ring[k + 1]!];
      const facingOut = new THREE.Vector3().crossVectors(tri[1]!.clone().sub(tri[0]!), tri[2]!.clone().sub(tri[0]!)).dot(v) > 0;
      for (const p of facingOut ? tri : [tri[0]!, tri[2]!, tri[1]!]) put(p, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  // which way round the section runs depends on the curve; make every face look away from the bar's own middle
  return outward(g, rings);
}

function outward(g: THREE.BufferGeometry, rings: THREE.Vector3[][]): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal') as THREE.BufferAttribute;
  const mid = rings[0]!.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / 8);
  const a = new THREE.Vector3().fromBufferAttribute(p, 0), b = new THREE.Vector3().fromBufferAttribute(p, 1), c = new THREE.Vector3().fromBufferAttribute(p, 2);
  const geometric = b.clone().sub(a).cross(c.clone().sub(a));
  const away = a.clone().sub(mid);
  const flipWinding = geometric.dot(away) < 0, flipNormal = new THREE.Vector3().fromBufferAttribute(n, 0).dot(away) < 0;
  const body = (rings.length - 1) * 48;
  for (let i = 0; i < body; i++) if (flipNormal) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  if (flipWinding) {
    for (let i = 0; i < body; i += 3) {
      for (const at of [p, n]) {
        const x = at.getX(i + 1), y = at.getY(i + 1), z = at.getZ(i + 1);
        at.setXYZ(i + 1, at.getX(i + 2), at.getY(i + 2), at.getZ(i + 2));
        at.setXYZ(i + 2, x, y, z);
      }
    }
  }
  return g;
}

/** A curved slab. `at` gives its upper face for u (left to right) and v (near to far), both 0..1. */
export function sheet(at: (u: number, v: number) => V3, nu: number, nv: number, thickness: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  const point = (u: number, v: number) => new THREE.Vector3(...at(u, v));
  const normal = (u: number, v: number) => {
    const e = 1e-3;
    const du = point(Math.min(1, u + e), v).sub(point(Math.max(0, u - e), v)), dv = point(u, Math.min(1, v + e)).sub(point(u, Math.max(0, v - e)));
    return du.cross(dv).normalize();
  };
  const top: THREE.Vector3[][] = [], n: THREE.Vector3[][] = [];
  for (let j = 0; j <= nv; j++) {
    top.push(Array.from({ length: nu + 1 }, (_, i) => point(i / nu, j / nv)));
    n.push(Array.from({ length: nu + 1 }, (_, i) => normal(i / nu, j / nv)));
  }
  const under = (j: number, i: number) => top[j]![i]!.clone().addScaledVector(n[j]![i]!, -thickness);
  const quad = (p: THREE.Vector3[], q: THREE.Vector3[]) => { for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...p[k]!.toArray()); nor.push(...q[k]!.toArray()); } };
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      quad([top[j]![i]!, top[j]![i + 1]!, top[j + 1]![i + 1]!, top[j + 1]![i]!], [n[j]![i]!, n[j]![i + 1]!, n[j + 1]![i + 1]!, n[j + 1]![i]!]);
      const down = [[j, i], [j + 1, i], [j + 1, i + 1], [j, i + 1]] as const;
      quad(down.map(([a, b]) => under(a, b)), down.map(([a, b]) => n[a]![b]!.clone().negate()));
    }
  }
  const rim = (a: [number, number], b: [number, number]) => {
    const p = [under(...a), under(...b), top[b[0]]![b[1]]!, top[a[0]]![a[1]]!];
    const out = p[1]!.clone().sub(p[0]!).cross(p[3]!.clone().sub(p[0]!)).normalize();
    quad(p, [out, out, out, out]);
  };
  for (let i = 0; i < nu; i++) { rim([0, i], [0, i + 1]); rim([nv, i + 1], [nv, i]); }
  for (let j = 0; j < nv; j++) { rim([j + 1, 0], [j, 0]); rim([j, nu], [j + 1, nu]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** A round hose or bar along a curve. */
export function tube(points: V3[], radius: number, steps = 20, sides = 8): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  return new THREE.TubeGeometry(curve, steps, radius, sides).toNonIndexed();
}

/** A flat plate in the xy plane, front face at z = 0, with optional holes cut through it. */
export function plate(outline: [number, number][], thickness: number, { bevel = 0.004, holes = [] as [number, number][][], round = 0 } = {}): THREE.BufferGeometry {
  const shape = path(new THREE.Shape(), outline, round) as THREE.Shape;
  for (const h of holes) shape.holes.push(path(new THREE.Path(), h, round));
  const depth = Math.max(1e-3, thickness - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -depth - bevel);
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

function path(shape: THREE.Path, pts: [number, number][], round: number): THREE.Path {
  if (!round) { shape.setFromPoints(pts.map(([x, y]) => new THREE.Vector2(x, y))); shape.closePath(); return shape; }
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i]!, a = pts[(i + n - 1) % n]!, b = pts[(i + 1) % n]!;
    const toward = (q: [number, number]) => {
      const l = Math.hypot(q[0] - x, q[1] - y), k = Math.min(round, l / 2) / l;
      return [x + (q[0] - x) * k, y + (q[1] - y) * k] as const;
    };
    const p0 = toward(a), p1 = toward(b);
    if (i === 0) shape.moveTo(p0[0], p0[1]); else shape.lineTo(p0[0], p0[1]);
    shape.quadraticCurveTo(x, y, p1[0], p1[1]);
  }
  shape.closePath();
  return shape;
}

export const rectangle = (w: number, h: number, x = 0, y = 0): [number, number][] => [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];
/** A rectangle with its corners cut at 45°. */
export const octagon = (w: number, h: number, c: number): [number, number][] => [
  [-w / 2 + c, -h / 2], [w / 2 - c, -h / 2], [w / 2, -h / 2 + c], [w / 2, h / 2 - c], [w / 2 - c, h / 2], [-w / 2 + c, h / 2], [-w / 2, h / 2 - c], [-w / 2, -h / 2 + c],
];
