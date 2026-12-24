import * as THREE from 'three';
import { chamferBox, cylZ, lathe, roundedBox } from '../ships/builders';
import type { Hand, TouchPads } from './controls';
import { FLEET } from './cockpit/furniture';
import { advance, Kit, pose } from './cockpit/kit';
import type { Glyphs } from './glyphs';
import { Ink } from './ink';
import type { Seat } from './seat';
import type { Pointer, Ui } from './ui';

/** Where a label's line starts on the right controller, and which way the label sits; x is mirrored for the left. */
export const PARTS = {
  trigger: { at: [-0.012, -0.018, -0.056], side: -1, y: -0.012 }, squeeze: { at: [-0.014, -0.012, 0.012], side: -1, y: -0.034 },
  stick: { at: [-0.006, 0.03, -0.032], side: -1, y: 0.052 }, upper: { at: [0.018, 0.022, -0.026], side: 1, y: 0.05 }, lower: { at: [0.012, 0.02, -0.012], side: 1, y: 0.026 },
} as const;
export type PartName = keyof typeof PARTS;

/** A Touch controller, plainly: grip, head, stick, two buttons, a trigger. Built for the right hand. */
function controller(): Kit {
  const t = FLEET, k = new Kit(), tilt: [number, number, number] = [18, 0, 0];
  k.add(lathe([[-0.05, 0.012], [-0.044, 0.0165], [-0.01, 0.0175], [0.03, 0.0165], [0.056, 0.0135], [0.062, 0.006], [0.0625, 0.0005]], 18), t.dark, [0, -0.004, 0.012]);
  k.add(roundedBox(0.046, 0.022, 0.056, 0.0095), t.dark, [0.001, 0.008, -0.03], tilt);
  k.add(lathe([[0, 0.0085], [0.004, 0.009], [0.005, 0.0082], [0.0052, 0.0005]], 18), t.pad, pose([-0.007, 0.0245, -0.034], [-72, 0, 0]));
  k.add(cylZ(0.004, 0.006, 10), t.metal, pose([-0.007, 0.021, -0.034], [-72, 0, 0]));
  for (const [x, y, z] of [[0.0145, 0.0195, -0.024], [0.011, 0.0165, -0.0105]] as const) k.add(cylZ(0.0046, 0.004, 14), t.trim, pose([x, y, z], [-72, 0, 0]));
  k.add(chamferBox(0.018, 0.022, 0.014, 0.005), t.pad, [-0.004, -0.011, -0.05], [-24, 0, 0]);
  k.add(chamferBox(0.007, 0.022, 0.03, 0.003), t.pad, [-0.0155, -0.004, 0.01]);
  return k;
}

const m = new THREE.Matrix4(), scale = new THREE.Vector3(), z = new THREE.Vector3(), up = new THREE.Vector3(), mid = new THREE.Vector3(), head = new THREE.Vector3(), q = new THREE.Quaternion();

/** The pilot's real controllers, drawn while a menu is open, each with a laser. */
export class Hands {
  readonly group = new THREE.Group();
  readonly pointers: Pointer[] = [];
  private grips: Record<Hand, THREE.Mesh>;
  private aims: Record<Hand, { origin: THREE.Vector3; dir: THREE.Vector3; up: THREE.Vector3; seen: boolean }>;
  private ink: Ink;

  constructor(glyphs: Glyphs, material: THREE.Material) {
    const right = advance(controller().build())!, left = right.clone();
    // mirror the other hand, turning its triangles back the right way round
    left.scale(-1, 1, 1);
    const corners = left.index!;
    for (let i = 0; i < corners.count; i += 3) { const b = corners.getX(i + 1); corners.setX(i + 1, corners.getX(i + 2)); corners.setX(i + 2, b); }
    const nor = left.getAttribute('normal');
    for (let i = 0; i < nor.count; i++) nor.setX(i, -nor.getX(i));
    this.grips = { left: new THREE.Mesh(left, material), right: new THREE.Mesh(right, material) };
    const aim = () => ({ origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), seen: false });
    this.aims = { left: aim(), right: aim() };
    this.ink = new Ink(glyphs, 420, { name: 'hands' });
    this.ink.mesh.renderOrder = 40;
    for (const g of Object.values(this.grips)) { g.matrixAutoUpdate = false; g.frustumCulled = false; g.visible = false; this.group.add(g); }
    this.group.add(this.ink.mesh);
    this.group.name = 'hands';
  }

  /** Read where the controllers are. `show` puts them and their lasers in front of the pilot. */
  update(xr: THREE.WebXRManager, seat: Seat, pads: TouchPads, show: boolean): void {
    this.pointers.length = 0;
    const frame = xr.getFrame(), space = xr.getReferenceSpace();
    for (const hand of ['left', 'right'] as const) {
      const grip = this.grips[hand], aim = this.aims[hand], { source, connected, pressed } = pads[hand];
      const held = connected && source?.gripSpace && space ? frame?.getPose(source.gripSpace, space) : null;
      const ray = connected && source && space ? frame?.getPose(source.targetRaySpace, space) : null;
      grip.visible = show && !!held;
      if (held) { grip.matrix.fromArray(held.transform.matrix).premultiply(seat.room.matrix); grip.matrixWorldNeedsUpdate = true; }
      aim.seen = !!ray;
      if (!ray) continue;
      m.fromArray(ray.transform.matrix).premultiply(seat.room.matrix).decompose(aim.origin, q, scale);
      aim.dir.set(0, 0, -1).applyQuaternion(q);
      aim.up.set(0, 1, 0).applyQuaternion(q);
      if (show) this.pointers.push({ hand, origin: aim.origin, dir: aim.dir, click: pressed.trigger });
    }
  }

  /** Lasers out to whatever each one hit, and labels on the controls if the screen asks for them. */
  draw(ui: Ui, seat: Seat, labels: ((hand: Hand) => Partial<Record<PartName, string>>) | null): void {
    const { ink } = this;
    seat.head(head);
    ink.begin();
    for (const { hand, origin, dir } of this.pointers) {
      const hit = ui.hits[hand], length = hit ? hit.at.distanceTo(origin) : 0.5;
      // a ribbon that turns its flat side to the eye, bright at the hand
      const ribbon = (from: number, to: number, w0: number, alpha: number) => {
        mid.copy(origin).addScaledVector(dir, (from + to) / 2);
        up.subVectors(head, mid).cross(dir).normalize();
        ink.span(mid, dir, up, 1).box(0, 0, to - from, w0, '#fff3dc', { alpha });
      };
      for (let i = 0; i < 5; i++) ribbon(0.035 + (length - 0.035) * (i / 5), 0.035 + (length - 0.035) * ((i + 1) / 5), 0.0022, hit ? 0.75 - i * 0.09 : 0.6 - i * 0.13);
      if (hit) {
        z.subVectors(head, hit.at).normalize();
        up.set(0, 1, 0).addScaledVector(z, -z.y).normalize();
        ink.span(hit.at, mid.crossVectors(up, z), up, 1).lift(0.004);
        ink.disc(0, 0, hit.hot ? 0.011 : 0.008, '#1e0b02', 0.8);
        ink.disc(0, 0, hit.hot ? 0.0075 : 0.005, '#fff3dc');
      }
    }
    if (labels) {
      for (const hand of ['left', 'right'] as const) {
        const grip = this.grips[hand];
        if (!grip.visible) continue;
        const flip = hand === 'left' ? -1 : 1;
        for (const [name, text] of Object.entries(labels(hand)) as [PartName, string][]) {
          const part = PARTS[name];
          const from = new THREE.Vector3(part.at[0] * flip, part.at[1], part.at[2]).applyMatrix4(grip.matrix);
          // the label hangs beside the controller, upright and facing the eye, whichever way the hand is turned
          z.subVectors(head, from).normalize();
          const side = new THREE.Vector3(0, 1, 0).cross(z).normalize();
          up.crossVectors(z, side);
          const way = part.side * flip;
          const at = from.clone().addScaledVector(side, way * 0.055).addScaledVector(up, part.y);
          ink.halo = 0;
          const w = ink.measure(text, 0.0125) + 0.012;
          ink.span(at, side, up, 1);
          ink.box((way * w) / 2, 0, w, 0.02, '#180e09', { radius: 0.006, alpha: 0.92 });
          ink.text(text, (way * w) / 2, -0.0042, 0.0125, '#fff3dc', { align: 'center' });
          const l = at.clone().sub(from);
          const along = l.length();
          ink.span(from.clone().addScaledVector(l, 0.5), l.normalize(), up.crossVectors(z, l).normalize(), 1).box(0, 0, along, 0.0011, '#fff3dc', { alpha: 0.7 });
        }
      }
    }
    ink.end();
  }
}
