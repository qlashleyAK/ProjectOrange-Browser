import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CLASS_LIST, CLASSES, type ClassId } from '@orange/shared';
import { Cockpit } from '../src/vr/cockpit';
import { advance, Kit, type Finish } from '../src/vr/cockpit/kit';
import { Glyphs } from '../src/vr/glyphs';
import { carve, hollow, Hull } from '../src/vr/hull';
import { Lamps } from '../src/vr/lamps';
import { Eye, stubCanvas } from './vr';

const RAD = Math.PI / 180;

describe('cockpits', () => {
  const built = new Map<ClassId, Cockpit>();
  const body = (id: ClassId) => (built.get(id)!.group.children[0] as THREE.Mesh).geometry;
  beforeAll(() => {
    stubCanvas();
    const glyphs = new Glyphs(), lamps = new Lamps();
    for (const { id } of CLASS_LIST) built.set(id, advance(Cockpit.build(id, glyphs, lamps))!);
  });
  afterAll(() => { for (const c of built.values()) c.dispose(); vi.unstubAllGlobals(); });

  for (const { id } of CLASS_LIST) {
    it(`the ${id}'s is one sound mesh a headset can draw`, () => {
      const c = built.get(id)!, g = body(id), p = g.getAttribute('position');
      expect(c.triangles).toBeLessThan(50_000);
      expect(p.array.every(Number.isFinite)).toBe(true);
      expect(g.index!.array.every((i) => i < p.count)).toBe(true);
      let calls = 0;
      c.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) calls++; });
      // the cockpit, the stick, the throttle, the lucky orange and the printing
      expect(calls).toBe(5);
    });

    it(`the ${id}'s has a floor, walls and a back, and a clear window`, () => {
      const eye = new Eye(body(id)), holes: string[] = [], inTheWay: string[] = [];
      // off the middle, where a look could run exactly along the seam between two mirrored halves
      for (let pitch = -31; pitch >= -80; pitch -= 7) for (let yaw = -179; yaw < 180; yaw += pitch < -55 ? 12 : 6) if (eye.look(yaw, pitch) === Infinity) holes.push(`${yaw},${pitch}`);
      for (let pitch = -10; pitch <= 16; pitch += 2) for (let yaw = -30; yaw <= 30; yaw += 4) if (eye.look(yaw, pitch) < 3) inTheWay.push(`${yaw},${pitch}`);
      expect(holes).toEqual([]);
      expect(inTheWay).toEqual([]);
    });

    it(`the ${id}'s instruments face the pilot, in reach and in view`, () => {
      const { layout } = built.get(id)!, at = new THREE.Vector3(), front = new THREE.Vector3();
      for (const name of ['guns', 'shields', 'missiles', 'clock', 'lamps', 'dial', 'radar'] as const) {
        const { frame } = layout[name];
        at.setFromMatrixPosition(frame); front.setFromMatrixColumn(frame, 2);
        const far = at.length();
        expect(far, name).toBeGreaterThan(0.35); expect(far, name).toBeLessThan(1.3);
        // the radar lies on its back
        expect(front.dot(at) / -far, name).toBeGreaterThan(name === 'radar' ? 0.35 : 0.8);
        expect(Math.asin(at.y / far) / RAD, name).toBeGreaterThan(-52);
      }
    });
  }

  it('wear the color of their pilot, and only where it belongs', () => {
    const c = built.get('dart')!, paint = body('dart').getAttribute('aPaint'), tinted = new Set(body('dart').userData.tinted as number[]);
    c.paint(0);
    const before = paint.array.slice();
    c.paint(4);
    let moved = 0, strayed = 0;
    for (let i = 0; i < paint.count; i++) if ([0, 1, 2].some((k) => paint.array[i * 4 + k] !== before[i * 4 + k])) { if (tinted.has(i)) moved++; else strayed++; }
    expect(tinted.size).toBeGreaterThan(0);
    expect([moved, strayed]).toEqual([tinted.size, 0]);
  });

  it('have sticks that follow the thumbs and come back', () => {
    const c = built.get('mule')!, stick = c.group.children.map((o) => o.children[0]).filter(Boolean)[0]!;
    for (let i = 0; i < 60; i++) c.handle(1 / 72, 1, -1, 0, 0);
    // leaning right and toward the pilot
    const top = new THREE.Vector3(0, 1, 0).applyEuler(stick.rotation);
    expect(top.x).toBeGreaterThan(0.2); expect(top.z).toBeGreaterThan(0.2);
    for (let i = 0; i < 120; i++) c.handle(1 / 72, 0, 0, 0, 0);
    expect(stick.rotation.x).toBeCloseTo(0); expect(stick.rotation.z).toBeCloseTo(0);
  });
});

describe('building parts', () => {
  const finish: Finish = { color: 0x808080, gloss: 0.5 };
  const corners = (g: THREE.BufferGeometry, i: number) => { const p = g.getAttribute('position'); return `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`; };

  it('cuts big faces finer where the light changes, without opening cracks', () => {
    const slab = () => new THREE.BoxGeometry(1, 0.1, 0.8);
    // a post on the slab, and a lamp over one end: the light is anything but even
    const kit = new Kit().add(slab(), finish).add(new THREE.BoxGeometry(0.1, 0.4, 0.1), finish, [0.2, 0.26, 0.1]);
    const g = advance(kit.build({ lights: [{ at: [-0.4, 0.3, 0.2], toward: [0, -1, 0], reach: 0.3, channel: 'panel' }] }))!;
    const index = g.index!.array, sides = new Map<string, number>();
    expect(index.length / 3).toBeGreaterThan(100);
    for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = corners(g, index[i + k]!), b = corners(g, index[i + (k + 1) % 3]!);
      sides.set(`${a}|${b}`, (sides.get(`${a}|${b}`) ?? 0) + 1);
    }
    // every side of every triangle has exactly one neighbor running the other way
    const loose = [...sides].filter(([side, n]) => { const [a, b] = side.split('|'); return n !== 1 || sides.get(`${b}|${a}`) !== 1; });
    expect(loose).toEqual([]);
  });

  it('darkens the corner where two parts meet', () => {
    const g = advance(new Kit().add(new THREE.BoxGeometry(1, 0.1, 1), finish).add(new THREE.BoxGeometry(0.2, 0.6, 1), finish, [0.4, 0.35, 0]).build())!;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), paint = g.getAttribute('aPaint');
    const openness = (from: number, to: number) => {
      let most = 0;
      for (let i = 0; i < p.count; i++) if (n.getY(i) > 0.9 && Math.abs(p.getY(i) - 0.05) < 1e-3 && p.getX(i) > from && p.getX(i) < to) most = Math.max(most, paint.getW(i));
      return most;
    };
    expect(openness(-0.4, 0)).toBeGreaterThan(0.95);
    expect(openness(0.2, 0.29)).toBeGreaterThan(0.1);
    expect(openness(0.2, 0.29)).toBeLessThan(0.85);
  });

  it('leaves out what no pilot could see, but not its shadow', () => {
    const wall = () => new THREE.BoxGeometry(1, 1, 0.1);
    const all = advance(new Kit().add(wall(), finish, [0, 0, -1]).build())!, fixed = advance(new Kit().add(wall(), finish, [0, 0, -1]).build({ fixed: true }))!;
    expect(fixed.index!.count).toBeLessThan(all.index!.count);
    expect(new Eye(fixed).look(10, 10)).toBeCloseTo(new Eye(all).look(10, 10));
  });

  it('can stop for breath at any point and come out the same', () => {
    const kit = () => new Kit().add(new THREE.TorusGeometry(0.3, 0.05, 12, 24), finish).add(new THREE.BoxGeometry(0.4, 0.4, 0.4), finish);
    const whole = advance(kit().build())!, work = kit().build();
    let part: THREE.BufferGeometry | null = null, goes = 0;
    while (!part) { part = advance(work, 0); goes++; }
    expect(goes).toBeGreaterThan(3);
    expect(part.getAttribute('position').array).toEqual(whole.getAttribute('position').array);
    expect(part.index!.array).toEqual(whole.index!.array);
  });
});

describe('the hull past the canopy', () => {
  const area = (g: THREE.BufferGeometry) => {
    const p = g.getAttribute('position'), t = new THREE.Triangle();
    let sum = 0;
    for (let i = 0; i < p.count; i += 3) sum += t.setFromAttributeAndIndices(p, i, i + 1, i + 2).getArea();
    return sum;
  };

  it('has a cockpit-shaped hole and is otherwise whole', () => {
    // a hole one meter square, right through a box two meters wide
    const cut = hollow([[0.5, -0.5], [0.5, 0.5]], -5, 5), box = new THREE.BoxGeometry(2, 2, 2, 3, 3, 3), open = carve(box, cut);
    expect(area(open)).toBeCloseTo(area(box.toNonIndexed()) - 2, 5);
    const p = open.getAttribute('position'), middle = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      middle.set(0, 0, 0);
      for (let k = 0; k < 3; k++) middle.addScaledVector(v.fromBufferAttribute(p, i + k), 1 / 3);
      expect(cut.every((plane) => plane.distanceToPoint(middle) < -1e-6)).toBe(false);
    }
    expect(open.getAttribute('normal').count).toBe(p.count);
    // nothing is chopped up that the hole doesn't touch
    const elsewhere = carve(box, hollow([[0.5, 20], [0.5, 21]], -5, 5));
    expect(elsewhere.getAttribute('position').array).toEqual(box.toNonIndexed().getAttribute('position').array);
  });

  for (const { id } of CLASS_LIST) it(`leaves the ${id}'s pilot room to sit`, () => {
    stubCanvas();
    const layout = advance(Cockpit.build(id, new Glyphs(), new Lamps()))!.layout, hull = new Hull(id, 0, layout.hollow), { cockpit } = CLASSES[id];
    hull.group.updateMatrixWorld(true);
    const seen = hull.model.meshes.filter((m) => m.visible);
    expect(seen.length).toBeGreaterThan(0);
    for (const m of seen) {
      const p = m.geometry.getAttribute('position'), v = new THREE.Vector3();
      expect(p.count).toBeGreaterThan(0);
      for (let i = 0; i < p.count; i++) expect(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).length()).toBeGreaterThan(0.3);
    }
    // the hull's own nose, not the cockpit's idea of where it is
    expect(hull.model.group.position.toArray()).toEqual([-cockpit.x, -cockpit.y, -cockpit.z]);
    hull.dispose();
    vi.unstubAllGlobals();
  });
});
