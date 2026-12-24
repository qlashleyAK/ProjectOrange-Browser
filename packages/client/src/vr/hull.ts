import * as THREE from 'three';
import { CLASSES, type ClassId } from '@orange/shared';
import { buildShip, type ShipModel } from '../ships/models';

/** Part of the ship that the cockpit stands in for, in cockpit space (meters from the pilot's eye). */
export type Hollow = readonly THREE.Plane[];

/**
 * An upright prism: `half` is its right-hand edge from the nose aft as [x, z], mirrored to the left. It has to be
 * convex, which the plan of a cockpit is.
 */
export function hollow(half: readonly (readonly [number, number])[], bottom: number, top: number): Hollow {
  const planes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -top), new THREE.Plane(new THREE.Vector3(0, -1, 0), bottom)];
  const last = half[half.length - 1]!;
  planes.push(new THREE.Plane(new THREE.Vector3(0, 0, 1), -last[1]));
  if (half[0]![0] > 0.01) planes.push(new THREE.Plane(new THREE.Vector3(0, 0, -1), half[0]![1]));
  for (let i = 0; i + 1 < half.length; i++) {
    const [ax, az] = half[i]!, [bx, bz] = half[i + 1]!;
    // outward is to the right of the way aft
    const n = new THREE.Vector3(bz - az, 0, ax - bx).normalize();
    for (const s of [1, -1]) {
      const m = new THREE.Vector3(n.x * s, 0, n.z);
      planes.push(new THREE.Plane(m, -m.dot(new THREE.Vector3(ax * s, 0, az))));
    }
  }
  return planes;
}

/**
 * The pilot's own ship, as seen over the edge of the canopy: the same model everyone else sees, with the part the
 * cockpit replaces cut away. It hangs on the rig, so it is always exactly where the ship is.
 */
export class Hull {
  readonly group = new THREE.Group();
  readonly model: ShipModel;

  constructor(classId: ClassId, accent: number, cuts: Hollow[]) {
    const { x, y, z } = CLASSES[classId].cockpit;
    this.model = buildShip(classId, accent);
    const { group, mats, eye } = this.model, here = cuts.map((cut) => cut.map((p) => p.clone().translate(new THREE.Vector3(x, y, z))));
    for (const m of this.model.meshes) {
      // the glass is what the pilot is looking out through
      if (m.material === mats.canopy) m.visible = false;
      else for (const cut of here) { const whole = m.geometry; m.geometry = carve(whole, cut); whole.dispose(); }
      m.frustumCulled = false;
    }
    if (eye) eye.visible = false;
    group.position.set(-x, -y, -z);
    this.group.add(group);
  }

  update(time: number): void { this.model.animate(time); }
  dispose(): void { this.model.dispose(); this.group.removeFromParent(); }
}

/** Cut a convex hollow out of a triangle mesh, splitting the triangles that cross its walls. */
export function carve(geometry: THREE.BufferGeometry, cut: Hollow): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const names = Object.keys(g.attributes), sizes = names.map((n) => g.getAttribute(n).itemSize), stride = sizes.reduce((a, b) => a + b, 0);
  const at = names.indexOf('position'), offset = sizes.slice(0, at).reduce((a, b) => a + b, 0);
  const result: number[] = [];
  type Corner = number[];
  const v = new THREE.Vector3();
  const height = (c: Corner, plane: THREE.Plane) => plane.distanceToPoint(v.set(c[offset]!, c[offset + 1]!, c[offset + 2]!));
  const emit = (poly: Corner[]) => { for (let i = 1; i + 1 < poly.length; i++) result.push(...poly[0]!, ...poly[i]!, ...poly[i + 1]!); };
  const count = g.getAttribute('position').count;
  for (let i = 0; i < count; i += 3) {
    let inside: Corner[] = [0, 1, 2].map((k) => names.flatMap((n, j) => Array.from({ length: sizes[j]! }, (_, c) => g.getAttribute(n).getComponent(i + k, c))));
    const kept: Corner[][] = [];
    for (const plane of cut) {
      // walk round the polygon, sending each side of the plane to its own pile
      const over: Corner[] = [], under: Corner[] = [];
      for (let k = 0; k < inside.length; k++) {
        const a = inside[k]!, b = inside[(k + 1) % inside.length]!, ha = height(a, plane), hb = height(b, plane);
        (ha > 0 ? over : under).push(a);
        if (ha > 0 !== hb > 0) { const t = ha / (ha - hb), mid = a.map((n, c) => n + (b[c]! - n) * t); over.push(mid); under.push(mid); }
      }
      if (over.length > 2) kept.push(over);
      inside = under;
      if (inside.length < 3) break;
    }
    // nothing of it was in the hollow: keep the triangle it was, not the splinters
    if (inside.length < 3) { if (kept.length > 1 || kept[0]?.length !== 3) emitWhole(i); else emit(kept[0]!); } else kept.forEach(emit);
  }
  function emitWhole(i: number): void {
    for (let k = 0; k < 3; k++) names.forEach((n, j) => { for (let c = 0; c < sizes[j]!; c++) result.push(g.getAttribute(n).getComponent(i + k, c)); });
  }
  const cutGeometry = new THREE.BufferGeometry(), total = result.length / stride;
  let o = 0;
  names.forEach((n, j) => {
    const size = sizes[j]!, a = new Float32Array(total * size);
    for (let i = 0; i < total; i++) for (let c = 0; c < size; c++) a[i * size + c] = result[i * stride + o + c]!;
    cutGeometry.setAttribute(n, new THREE.BufferAttribute(a, size));
    o += size;
  });
  return cutGeometry;
}
