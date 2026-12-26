import * as THREE from 'three';
import { box, chamferBox, cylZ, hemisphere, lathe, roundedBox, torusZ } from '../../ships/builders';
import type { Hollow } from '../hull';
import { facing, frontOf, Kit, mount, octagon, on, plate, pose, rail, rectangle, sheet, tube, warp, type Finish, type FixedLight, type V3 } from './kit';

/** A flat place to draw on: x right, y up, z toward the pilot, origin in the middle. Sizes in meters. */
export interface Display { frame: THREE.Matrix4; w: number; h: number }
export interface Round { frame: THREE.Matrix4; r: number }

/** Every cockpit carries the same instruments, in its own places. */
export interface Layout {
  trade: Trade;
  /** guns, shields, missiles: the three displays under the hood, as in any good mine-crawler */
  guns: Display; shields: Display; missiles: Display;
  /** the cut orange: power, under a glass dome */
  dial: Round;
  /** contacts around the ship, standing up off a disc */
  radar: Round;
  clock: Display;
  /** warning lamps along the edge of the hood */
  lamps: Display;
  /** where the stick and the throttle pivot */
  stick: THREE.Matrix4; throttle: THREE.Matrix4;
  /** small printed labels: text, place, letter height */
  labels: { text: string; frame: THREE.Matrix4; size: number; dim?: boolean; color?: number; align?: 'left' }[];
  /** where the lucky orange hangs from */
  charm: V3;
  lights: FixedLight[];
  /** the parts of the ship this cockpit stands in for; the rest of the hull shows past its edges */
  hollow: Hollow[];
}

/** One side's way of building things. */
export interface Trade {
  frame: Finish; panel: Finish; dark: Finish; pad: Finish; metal: Finish; trim: Finish; screen: Finish;
  /** picked out in the pilot's color */
  accent: Finish;
  /** small lamps, in the order they are used */
  lamps: Finish[];
  /** corners cut (machine) or rounded (fleet) */
  cut: boolean;
}

export const FLEET: Trade = {
  frame: { color: 0x59626b, gloss: 0.42 }, panel: { color: 0x232d38, gloss: 0.34 }, dark: { color: 0x11171d, gloss: 0.28 },
  pad: { color: 0x15181c, gloss: 0.12 }, metal: { color: 0x9aa4ad, gloss: 0.8 }, trim: { color: 0xd9d3c3, gloss: 0.38 },
  screen: { color: 0x04070a, gloss: 0.14 }, accent: { color: 0xffffff, gloss: 0.4, tint: true },
  lamps: [{ color: 0x5affdc, gloss: 0.4, glow: 1.5 }, { color: 0xfff3dc, gloss: 0.4, glow: 1.2 }, { color: 0x33a6ff, gloss: 0.4, glow: 1.8 }, { color: 0x8cd966, gloss: 0.4, glow: 1.4 }],
  cut: false,
};
export const MACHINE: Trade = {
  frame: { color: 0x3b4d66, gloss: 0.66 }, panel: { color: 0x221f36, gloss: 0.5 }, dark: { color: 0x0e0d18, gloss: 0.42 },
  pad: { color: 0x121019, gloss: 0.2 }, metal: { color: 0x7f93ab, gloss: 0.85 }, trim: { color: 0x57406e, gloss: 0.6 },
  screen: { color: 0x0a0408, gloss: 0.14 }, accent: { color: 0xffffff, gloss: 0.6, tint: true },
  lamps: [{ color: 0xff1f45, gloss: 0.4, glow: 2.2 }, { color: 0xb43dff, gloss: 0.4, glow: 2 }, { color: 0xff1f45, gloss: 0.4, glow: 1.2 }, { color: 0x7a5cff, gloss: 0.4, glow: 1.6 }],
  cut: true,
};

export function light(d: { frame: THREE.Matrix4 }, reach: number, channel: FixedLight['channel']): FixedLight {
  return { at: on(d.frame, 0, 0, 0.004), toward: frontOf(d.frame), reach, channel };
}

/** A display in its housing: a deep rim around glass set a little way in, screws in the corners, keys under it. */
export function screen(kit: Kit, t: Trade, frame: THREE.Matrix4, w: number, h: number, { keys = 0, thick = 0.05 } = {}): Display {
  const rim = 0.014, W = w + rim * 2, H = h + rim * 2;
  const outer = t.cut ? octagon(W, H, 0.022) : rectangle(W, H), inner = t.cut ? octagon(w, h, 0.016) : rectangle(w, h);
  kit.add(plate(outer, 0.016, { bevel: 0.004, holes: [inner], round: t.cut ? 0 : 0.012 }), t.dark, mount(frame, [0, 0, 0.008]));
  kit.add(plate(outer, thick, { bevel: 0.004, round: t.cut ? 0 : 0.012 }), t.panel, mount(frame, [0, 0, -0.006]));
  kit.add(plate(rectangle(w + 0.004, h + 0.004), 0.002, { bevel: 0 }), t.screen, mount(frame, [0, 0, -0.003]));
  for (const x of [-1, 1]) for (const y of [-1, 1]) kit.add(cylZ(0.0032, 0.003, 8), t.metal, mount(frame, [x * (W / 2 - 0.0075), y * (H / 2 - 0.0075), 0.0085]));
  for (let i = 0; i < keys; i++) {
    const x = (i - (keys - 1) / 2) * (w / keys);
    kit.add(chamferBox((w / keys) * 0.62, 0.0095, 0.008, 0.002), t.dark, mount(frame, [x, -H / 2 - 0.011, 0.004]));
    kit.add(box((w / keys) * 0.3, 0.002, 0.002), t.lamps[i % 2 ? 1 : 0]!, mount(frame, [x, -H / 2 - 0.011, 0.0085]));
  }
  return { frame, w, h };
}

/** The power gauge's mount: a turned ring on a short neck. The fruit and its glass dome are drawn by dial.ts. */
export function dialMount(kit: Kit, t: Trade, frame: THREE.Matrix4, r: number, base: V3): Round {
  kit.add(lathe([[-0.03, r * 0.62], [-0.02, r * 1.02], [-0.004, r * 1.17], [0.006, r * 1.17], [0.0095, r * 1.09], [0.006, r * 1.02], [-0.004, r * 1.0], [-0.0045, 0.001]], 40), t.metal, frame);
  kit.add(lathe([[-0.034, r * 0.3], [-0.031, r * 0.7], [-0.02, r * 0.98]], 28), t.dark, frame);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    kit.add(cylZ(0.0028, 0.003, 8), t.dark, mount(frame, [Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12, 0.0075]));
  }
  kit.add(tube([on(frame, 0, -r * 0.3, -0.026), on(frame, 0, -r * 0.7, -0.04), base], 0.013, 10, 10), t.dark);
  return { frame, r };
}

export function radarMount(kit: Kit, t: Trade, frame: THREE.Matrix4, r: number): Round {
  kit.add(lathe([[-0.03, r * 0.5], [-0.022, r * 0.95], [-0.008, r * 1.13], [0.002, r * 1.13], [0.004, r * 1.07], [0.0, r * 1.03], [-0.003, r * 1.0], [-0.0035, 0.001]], 40), t.dark, frame);
  kit.add(torusZ(r * 1.06, 0.0016, 40), t.lamps[0]!, mount(frame, [0, 0, 0.0035]));
  return { frame, r };
}

/** Rows of push buttons, some lit. */
export function buttons(kit: Kit, t: Trade, frame: THREE.Matrix4, cols: number, rows: number, pitch: number, lit: (i: number) => number): void {
  for (let i = 0; i < cols * rows; i++) {
    const x = ((i % cols) - (cols - 1) / 2) * pitch, y = (Math.floor(i / cols) - (rows - 1) / 2) * pitch;
    const l = lit(i);
    kit.add(chamferBox(pitch * 0.72, pitch * 0.72, 0.01, 0.0025), l < 0 ? t.dark : t.panel, mount(frame, [x, y, 0.002]));
    if (l >= 0) kit.add(box(pitch * 0.36, pitch * 0.12, 0.002), t.lamps[l % t.lamps.length]!, mount(frame, [x, y, 0.0072]));
  }
}

export function toggles(kit: Kit, t: Trade, frame: THREE.Matrix4, n: number, pitch: number, up = 0b0110): void {
  kit.add(chamferBox(n * pitch + 0.012, 0.034, 0.006, 0.002), t.dark, frame);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * pitch, tilt = up & (1 << i) ? -24 : 24;
    kit.add(cylZ(0.0062, 0.005, 10), t.metal, mount(frame, [x, 0, 0.004]));
    const lever = cylZ(0.002, 0.018, 8, 0.0032); lever.translate(0, 0, 0.009);
    kit.add(lever, t.trim, mount(frame, [x, 0, 0.005], [tilt, 0, 0]));
  }
}

export function knob(kit: Kit, t: Trade, frame: THREE.Matrix4, r: number): void {
  kit.add(lathe([[0, r * 1.25], [0.003, r * 1.25], [0.0035, r], [0.013, r * 0.88], [0.0145, r * 0.76], [0.0145, 0.001]], 18), t.dark, frame);
  kit.add(box(0.0016, r * 0.8, 0.002), t.trim, mount(frame, [0, r * 0.42, 0.0147]));
}

/** The visor over the instruments: padded, bowed toward the pilot, falling away at the sides. Returns its height. */
export function hood(kit: Kit, finish: Finish, { half = 0.4, lip = -0.6, back = -0.98, y = -0.268, droop = 0.55, sweep = 0.14, taper = 0.2 } = {}): (x: number, z: number) => number {
  const height = (x: number, z: number) => y - droop * x * x - 0.1 * Math.max(0, lip - z) ** 2;
  const at = (u: number, v: number): V3 => {
    const s = u * 2 - 1, x = s * half * (1 - taper * v * v), z = lip + sweep * s * s + (back - lip + (0.22 - sweep) * s * s) * v;
    return [x, height(x, z), z];
  };
  kit.add(sheet(at, 26, 9, 0.022), finish);
  // the rolled edge you see most
  kit.add(tube(Array.from({ length: 15 }, (_, i) => { const p = at(i / 14, 0); return [p[0], p[1] - 0.0105, p[2] + 0.002] as V3; }), 0.0145, 40, 10), finish);
  return height;
}

/** The seat behind you: wings, a headrest, and the bulkhead it is bolted to. */
export function seat(kit: Kit, t: Trade, { wide = 0.24, z = 0.2 } = {}): void {
  kit.add(roundedBox(wide * 2, 0.62, 0.09, 0.035), t.pad, [0, -0.52, z + 0.05], [-8, 0, 0]);
  kit.add(roundedBox(wide * 1.15, 0.17, 0.075, 0.03), t.pad, [0, -0.06, z + 0.09], [-4, 0, 0]);
  kit.add(chamferBox(wide * 0.5, 0.012, 0.004), t.accent, [0, -0.02, z + 0.049], [-4, 0, 0]);
  kit.pair(roundedBox(0.06, 0.5, 0.17, 0.025), t.pad, [wide + 0.01, -0.54, z - 0.02], [-8, 14, 0]);
  kit.add(roundedBox(wide * 2, 0.1, 0.46, 0.04), t.pad, [0, -0.88, z - 0.2], [6, 0, 0]);
}

/** Flight stick, pivoting at its own origin. `trade.trim` picks out the thumb pad. */
export function stickParts(t: Trade): Kit {
  const k = new Kit();
  // boot: stacked rings of rubber
  for (let i = 0; i < 4; i++) k.add(lathe([[0, 0.034 - i * 0.006], [0.005, 0.036 - i * 0.006], [0.011, 0.031 - i * 0.006]], 18), t.pad, pose([0, i * 0.009, 0], [-90, 0, 0]));
  k.add(tube([[0, 0.02, 0], [0, 0.07, 0.004], [0, 0.1, 0]], 0.011, 8, 10), t.metal);
  const grip = lathe([[0, 0.015], [0.01, 0.019], [0.03, 0.0175], [0.055, 0.0205], [0.08, 0.019], [0.1, 0.021], [0.112, 0.024], [0.124, 0.02], [0.13, 0.008], [0.1305, 0.001]], 18);
  k.add(warp(grip, (p) => { p.y *= 1.25; p.y += Math.sin(p.z * 22) * 0.004; }), t.pad, pose([0, 0.085, 0], [-78, 0, 0]));
  k.add(lathe([[0, 0.0205], [0.006, 0.0215], [0.012, 0.0205]], 18), t.accent, pose([0, 0.098, -0.002], [-78, 0, 0]));
  k.add(chamferBox(0.03, 0.036, 0.012, 0.004), t.dark, [0, 0.204, 0.028], [-18, 0, 0]);
  k.add(cylZ(0.006, 0.006, 12), t.lamps[0]!, [-0.007, 0.212, 0.034], [-18, 0, 0]);
  k.add(cylZ(0.0045, 0.006, 12), t.trim, [0.008, 0.209, 0.034], [-18, 0, 0]);
  k.add(hemisphere(0.0055, false, 12, 5), t.metal, [0.007, 0.197, 0.029], [72, 0, 0]);
  k.add(rail([[0, 0.175, -0.022], [0, 0.16, -0.036], [0, 0.142, -0.03]], 0.009, 0.006, { toward: [0, 0.16, 0], steps: 8 }), t.metal);
  return k;
}

export function throttleParts(t: Trade): Kit {
  const k = new Kit();
  k.add(chamferBox(0.014, 0.13, 0.026, 0.004), t.metal, [0, 0.065, 0]);
  k.add(roundedBox(0.075, 0.034, 0.042, 0.014), t.pad, [0.006, 0.138, 0]);
  k.add(chamferBox(0.004, 0.03, 0.036, 0.001), t.accent, [-0.031, 0.138, 0]);
  k.add(cylZ(0.007, 0.006, 12), t.trim, [0.018, 0.144, 0.021]);
  k.add(chamferBox(0.016, 0.007, 0.005, 0.001), t.lamps[0]!, [-0.004, 0.147, 0.021]);
  return k;
}

/** The slot a throttle runs in, with a scale beside it. */
export function throttleBed(kit: Kit, t: Trade, frame: THREE.Matrix4): void {
  kit.add(chamferBox(0.1, 0.2, 0.012, 0.004), t.panel, mount(frame, [0, 0, 0.002]));
  kit.add(chamferBox(0.022, 0.17, 0.006, 0.002), t.pad, mount(frame, [0, 0, 0.008]));
  for (let i = 0; i < 9; i++) kit.add(box(i % 4 ? 0.007 : 0.013, 0.0016, 0.0016), t.trim, mount(frame, [0.028, (i - 4) * 0.018, 0.0085]));
}

/** Bolt heads standing on a placed plate. */
export function bolts(kit: Kit, finish: Finish, frame: THREE.Matrix4, at: readonly (readonly [number, number])[], r = 0.008): void {
  for (const [x, y] of at) kit.add(cylZ(r, r * 0.8, 6, r * 0.82), finish, mount(frame, [x, y, r * 0.4], [0, 0, (x * 977 + y * 613) % 60]));
}

/** A round bar from one point to another. */
export function strut(kit: Kit, finish: Finish, a: V3, b: V3, r: number, sides = 14): void {
  const mid = a.map((n, i) => (n + b[i]!) / 2) as V3;
  kit.add(cylZ(r, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), sides), finish, facing(mid, b));
}

/** Where to stand a wall between two points of the plan, [x, z], so that a plate on it has its front to the inside; `a` is on the pilot's left. */
export function wall(a: readonly [number, number], b: readonly [number, number], y = 0): THREE.Matrix4 {
  return pose([(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2], [0, (Math.atan2(a[1] - b[1], b[0] - a[0]) * 180) / Math.PI, 0]);
}

export { facing, mount, on, pose };
