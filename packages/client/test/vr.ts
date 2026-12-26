import type * as THREE from 'three';
import { vi } from 'vitest';

/** Enough of a page's canvas to make letters from: each is the same small block. */
export function stubCanvas(): void {
  const block = (w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 8; x++) data[(y * w + x) * 4 + 3] = 255;
    return { data };
  };
  const context = {
    clearRect() {}, fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: (c: string) => ({ width: 26, actualBoundingBoxLeft: 0, actualBoundingBoxRight: c === ' ' ? 0 : 22, actualBoundingBoxAscent: c === ' ' ? 0 : 34, actualBoundingBoxDescent: 0 }),
    getImageData: (_x: number, _y: number, w: number, h: number) => block(w, h),
  };
  vi.stubGlobal('document', { createElement: () => { const canvas = { width: 0, height: 0, getContext: () => ({ ...context, canvas }) }; return canvas; } });
}

const RAD = Math.PI / 180;

/** A mesh to look at from the pilot's seat: how far away the first thing is, `yaw` degrees to the left and `pitch` up. */
export class Eye {
  private p: ArrayLike<number>;
  constructor(g: THREE.BufferGeometry) { this.p = (g.index ? g.toNonIndexed() : g).getAttribute('position').array; }

  look(yaw: number, pitch: number): number {
    const { p } = this, dx = -Math.sin(yaw * RAD) * Math.cos(pitch * RAD), dy = Math.sin(pitch * RAD), dz = -Math.cos(yaw * RAD) * Math.cos(pitch * RAD);
    let nearest = Infinity;
    // Möller and Trumbore's, front faces only
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i]!, ay = p[i + 1]!, az = p[i + 2]!, ux = p[i + 3]! - ax, uy = p[i + 4]! - ay, uz = p[i + 5]! - az, vx = p[i + 6]! - ax, vy = p[i + 7]! - ay, vz = p[i + 8]! - az;
      const qx = dy * vz - dz * vy, qy = dz * vx - dx * vz, qz = dx * vy - dy * vx, det = ux * qx + uy * qy + uz * qz;
      if (det < 1e-12) continue;
      const u = -(ax * qx + ay * qy + az * qz) / det;
      if (u < 0 || u > 1) continue;
      const rx = az * uy - ay * uz, ry = ax * uz - az * ux, rz = ay * ux - ax * uy, v = (dx * rx + dy * ry + dz * rz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (vx * rx + vy * ry + vz * rz) / det;
      if (t > 0.02 && t < nearest) nearest = t;
    }
    return nearest;
  }
}
