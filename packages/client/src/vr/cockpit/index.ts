import * as THREE from 'three';
import type { ClassId } from '@orange/shared';
import { accentColor } from '../../ships/materials';
import type { Glyphs } from '../glyphs';
import { Ink } from '../ink';
import type { Lamps } from '../lamps';
import { Charm } from './charm';
import { dart } from './dart';
import { mule } from './mule';
import { brute } from './brute';
import { scythe } from './scythe';
import { stickParts, throttleParts, type Layout } from './furniture';
import { Kit, tint, type Work } from './kit';
import { cockpitMaterial, type CockpitUniforms } from './material';

const DESIGNS: Record<ClassId, (kit: Kit) => Layout> = { dart, mule, scythe, brute };
const RAD = Math.PI / 180;

/** One ship's cockpit, ready to hang on the rig: the built-in parts, the moving controls and the printed labels. */
export class Cockpit {
  readonly group = new THREE.Group();
  readonly uniforms: CockpitUniforms;
  readonly triangles: number;
  private labels: Ink;
  private material: ReturnType<typeof cockpitMaterial>;
  private lean = new THREE.Vector4();
  private body: THREE.Mesh;
  private stick: THREE.Mesh;
  private throttle: THREE.Mesh;
  private charm: Charm;
  private accent = -1;

  /** Everything about a cockpit that takes time, in slices. */
  static *build(classId: ClassId, glyphs: Glyphs, lamps: Lamps): Work<Cockpit> {
    const kit = new Kit(), layout = DESIGNS[classId](kit), { trade } = layout;
    yield;
    const body = yield* kit.build({ lights: layout.lights, fixed: true });
    const stick = yield* stickParts(trade).build(), throttle = yield* throttleParts(trade).build();
    return new Cockpit(layout, [body, stick, throttle, yield* Charm.build()], glyphs, lamps);
  }

  private constructor(readonly layout: Layout, geometry: [body: THREE.BufferGeometry, stick: THREE.BufferGeometry, throttle: THREE.BufferGeometry, charm: THREE.BufferGeometry], glyphs: Glyphs, lamps: Lamps) {
    this.material = cockpitMaterial(lamps);
    this.uniforms = this.material.userData.uniforms;
    const [body, stick, throttle, charm] = geometry;
    this.body = new THREE.Mesh(body, this.material);
    this.stick = new THREE.Mesh(stick, this.material);
    this.throttle = new THREE.Mesh(throttle, this.material);
    this.charm = new Charm(charm, this.material, layout.charm);
    this.group.add(this.body, this.charm.mesh);
    for (const [mesh, at] of [[this.stick, layout.stick], [this.throttle, layout.throttle]] as const) {
      const mounted = new THREE.Group();
      mounted.applyMatrix4(at);
      mounted.add(mesh);
      this.group.add(mounted);
    }
    this.triangles = geometry.reduce((n, g) => n + g.index!.count / 3, 0);
    // drawn before the world, which it hides a good half of
    this.group.traverse((o) => { o.frustumCulled = false; o.renderOrder = -10; });

    // the printing never changes, so it is drawn once
    const chars = layout.labels.reduce((n, l) => n + l.text.length, 0);
    this.labels = new Ink(glyphs, Math.max(1, chars), { name: 'labels' });
    this.labels.begin();
    for (const l of layout.labels) this.labels.plane(l.frame).text(l.text, 0, 0, l.size, l.color ?? 0xfff3dc, { align: l.align ?? 'center', alpha: l.dim ? 0.45 : 0.75 });
    this.labels.end();
    this.labels.mesh.renderOrder = 20;
    this.group.add(this.labels.mesh);
  }

  /** The pilot's own color on the parts that carry it. */
  paint(accent: number): void {
    if (this.accent === accent) return;
    this.accent = accent;
    for (const m of [this.body, this.stick, this.throttle]) tint(m.geometry, accentColor(accent));
  }

  /** The controls follow the pilot's thumbs, -1..1 each. */
  handle(dt: number, roll: number, pitch: number, thrust: number, slide: number): void {
    const k = 1 - Math.exp(-dt * 18);
    const { lean } = this;
    lean.x += (roll - lean.x) * k; lean.y += (pitch - lean.y) * k; lean.z += (thrust - lean.z) * k; lean.w += (slide - lean.w) * k;
    this.stick.rotation.set(-lean.y * 14 * RAD, 0, -lean.x * 14 * RAD);
    this.throttle.rotation.set(-lean.z * 26 * RAD, 0, -lean.w * 7 * RAD);
  }

  /** Loose things follow the ship as well as they can. `seat` is this cockpit's place in the world. */
  swing(dt: number, seat: THREE.Object3D): void { this.charm.update(dt, seat); }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose(); });
    this.material.dispose();
    this.labels.dispose();
  }
}
