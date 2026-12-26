import * as THREE from 'three';
import { box, chamferBox, cylZ, extrudeOutline, grille, lathe, sphere, torusZ } from '../../ships/builders';
import { hollow } from '../hull';
import { bolts, buttons, dialMount, facing, knob, light, MACHINE, mount, on, pose, radarMount, screen, seat, strut, throttleBed, toggles, wall, type Layout, type Trade } from './furniture';
import { octagon, plate, rectangle, tube, type Kit, type V3 } from './kit';

const t: Trade = {
  ...MACHINE, frame: { color: 0x515967, gloss: 0.5 }, panel: { color: 0x2b2f3a, gloss: 0.42 }, dark: { color: 0x121419, gloss: 0.34 },
  metal: { color: 0xa6aeb8, gloss: 0.82 }, trim: { color: 0x7d3048, gloss: 0.45 },
};
const [red, violet] = t.lamps as [Trade['frame'], Trade['frame']];

/** A gunship: ten centimeters of armor with a slit in it. */
export function brute(kit: Kit): Layout {
  // the front plate. The slit dips either side of the dash, down to where the mandibles are
  const front = pose([0, 0, -0.9]);
  const slit: [number, number][] = [[-0.82, 0.3], [-0.82, -0.27], [-0.72, -0.4], [-0.52, -0.4], [-0.42, -0.28], [0.42, -0.28], [0.52, -0.4], [0.72, -0.4], [0.82, -0.27], [0.82, 0.3], [0.67, 0.45], [-0.67, 0.45]];
  kit.add(plate([[-0.94, -0.55], [0.94, -0.55], [0.94, 0.6], [-0.94, 0.6]], 0.11, { bevel: 0.016, holes: [slit] }), t.frame, front);
  // the lip welded round it
  kit.add(plate(grow(slit, 0.045), 0.03, { bevel: 0.006, holes: [grow(slit, 0.004)] }), t.panel, mount(front, [0, 0, 0.024]));
  bolts(kit, t.metal, front, [[-0.885, -0.2], [-0.885, 0], [-0.885, 0.2], [0.885, -0.2], [0.885, 0], [0.885, 0.2]], 0.014);
  // the brow, and the lamps under it
  kit.add(extrudeOutline([[-0.92, 0.6], [-0.9, 0.502], [-0.79, 0.478], [-0.75, 0.5], [-0.76, 0.6]], 1.62, 0.012, 'zy'), t.panel);
  bolts(kit, t.metal, pose([0, 0.548, -0.742]), Array.from({ length: 9 }, (_, i) => [(i - 4) * 0.18, 0] as const), 0.013);
  for (const x of [-0.45, -0.15, 0.15, 0.45]) kit.add(chamferBox(0.09, 0.008, 0.012, 0.003), { ...red, glow: 1.3 }, [x, 0.468, -0.83], [12, 0, 0]);

  // the sloping plate over it, with three small slits of its own
  const slope = pose([0, 0.655, -0.6], [76.9, 0, 0]);
  const small = (x: number): [number, number][] => octagon(0.38, 0.32, 0.06).map(([a, b]) => [a + x, b] as [number, number]);
  kit.add(plate(rectangle(2.4, 0.66), 0.08, { bevel: 0.012, holes: [-0.52, 0, 0.52].map(small) }), t.frame, slope);
  for (const x of [-0.52, 0, 0.52]) {
    kit.add(plate(grow(small(x), 0.03), 0.02, { bevel: 0.005, holes: [grow(small(x), 0.003)] }), t.panel, mount(slope, [0, 0, 0.016]));
    bolts(kit, t.metal, mount(slope, [x, 0, 0.012]), [[-0.235, -0.13], [-0.235, 0.13]], 0.011);
  }
  bolts(kit, t.metal, mount(slope, [0, 0, 0.012]), [[0.755, -0.13], [0.755, 0.13]], 0.011);

  // side plates: a quarter light forward, a slit abeam
  for (const s of [-1, 1]) {
    const quarter = s > 0 ? wall([0.92, -0.93], [1.12, -0.3]) : wall([-1.12, -0.3], [-0.92, -0.93]);
    const side = s > 0 ? wall([1.12, -0.32], [1.12, 0.66]) : wall([-1.12, 0.66], [-1.12, -0.32]);
    const a = octagon(0.36, 0.32, 0.06).map(([x, y]) => [x + 0.02 * s, y + 0.1] as [number, number]), b = octagon(0.5, 0.28, 0.06).map(([x, y]) => [x - 0.16 * s, y + 0.1] as [number, number]);
    kit.add(plate([[-0.34, -1.12], [0.34, -1.12], [0.34, 0.78], [-0.34, 0.78]], 0.1, { bevel: 0.01, holes: [a] }), t.frame, quarter);
    kit.add(plate(grow(a, 0.036), 0.03, { bevel: 0.006, holes: [grow(a, 0.003)] }), t.panel, mount(quarter, [0, 0, 0.022]));
    kit.add(plate([[-0.5, -1.12], [0.5, -1.12], [0.5, 0.78], [-0.5, 0.78]], 0.1, { bevel: 0.01, holes: [b] }), t.frame, side);
    kit.add(plate(grow(b, 0.036), 0.03, { bevel: 0.006, holes: [grow(b, 0.003)] }), t.panel, mount(side, [0, 0, 0.022]));
    bolts(kit, t.metal, quarter, [[-0.27, -0.14], [0.29, -0.14], [-0.27, 0.36], [0.29, 0.36]], 0.012);
    bolts(kit, t.metal, side, [[-0.44, -0.12], [0.44, -0.12], [-0.44, 0.36], [0.44, 0.36]], 0.012);
    // skirts below, each overlapping the one ahead
    for (const [i, z] of [-0.62, -0.2, 0.22].entries()) kit.add(chamferBox(0.03, 0.42, 0.46, 0.012), i % 2 ? t.panel : t.dark, [s * (1.02 + (i ? 0.05 : -0.04)), -0.42, z], [0, i ? 3 * s : -17 * s, 0]);
    // the ram that holds the brow up
    const foot: V3 = [s * 1.04, -0.24, 0.08], head: V3 = [s * 0.93, 0.5, -0.62], mid: V3 = [s * 0.99, 0.1, -0.24];
    strut(kit, t.panel, foot, mid, 0.036, 16);
    strut(kit, t.metal, mid, head, 0.018, 14);
    kit.add(torusZ(0.034, 0.008, 18), t.metal, facing(mid, head));
    kit.add(sphere(0.045, 14, 9), t.dark, foot);
    kit.add(sphere(0.034, 12, 8), t.dark, head);
    belt(kit, s);
  }

  // the roof, and the turret basket over your head
  kit.add(chamferBox(2.4, 0.06, 1.1, 0.012), t.panel, [0, 0.75, 0.24]);
  const ring = pose([0, 0.71, 0.2], [90, 0, 0]);
  kit.add(cylZ(0.4, 0.02, 36), t.dark, ring);
  kit.add(torusZ(0.41, 0.03, 44), t.metal, mount(ring, [0, 0, 0.012]));
  for (let i = 0; i < 40; i++) kit.add(box(0.026, 0.026, 0.026), t.frame, mount(mount(ring, [0, 0, 0.012], [0, 0, i * 9]), [0.365, 0, 0]));
  for (let i = 0; i < 3; i++) kit.add(chamferBox(0.72, 0.04, 0.03, 0.008), t.panel, mount(ring, [0, 0, 0.016], [0, 0, i * 60 + 12]));
  kit.add(lathe([[0, 0.09], [0.03, 0.085], [0.05, 0.05], [0.055, 0.001]], 20), t.frame, mount(ring, [0, 0, 0.02]));
  kit.add(cylZ(0.022, 0.006, 16), red, mount(ring, [0, 0, 0.076]));

  // the dash: slabs laid one on another
  kit.add(chamferBox(0.8, 0.05, 0.26, 0.012), t.dark, [0, -0.338, -0.8], [3, 0, 0]);
  kit.add(chamferBox(0.86, 0.05, 0.2, 0.014), t.panel, [0, -0.316, -0.68], [4, 0, 0]);
  kit.pair(chamferBox(0.56, 0.05, 0.42, 0.014), t.dark, [0.68, -0.475, -0.72], [0, -8, 0]);
  const lampFrame = facing([0, -0.313, -0.578]);
  kit.add(chamferBox(0.22, 0.02, 0.012, 0.004), t.dark, lampFrame);
  kit.pair(chamferBox(0.13, 0.03, 0.05, 0.01), t.trim, [0.26, -0.302, -0.6], [0, -12, 0]);
  // each display in an armored box of its own, on an arm you could hang from
  const pod = (at: V3, w: number, h: number, keys: number) => {
    const frame = facing(at);
    kit.add(plate(octagon(w + 0.075, h + 0.075, 0.034), 0.09, { bevel: 0.008 }), t.frame, mount(frame, [0, 0, -0.008]));
    bolts(kit, t.metal, mount(frame, [0, 0, -0.008]), [-1, 1].flatMap((x) => [[x * (w / 2 + 0.024), 0.02], [x * (w / 2 + 0.024), -0.02]] as [number, number][]), 0.006);
    return screen(kit, t, frame, w, h, { keys, thick: 0.012 });
  };
  const shields = pod([0, -0.402, -0.566], 0.17, 0.125, 5), guns = pod([-0.256, -0.378, -0.508], 0.155, 0.112, 4), missiles = pod([0.256, -0.378, -0.508], 0.155, 0.112, 4);
  kit.pair(tube([[0.27, -0.42, -0.6], [0.34, -0.47, -0.66], [0.5, -0.5, -0.68]], 0.028, 12, 10), t.metal);
  kit.add(chamferBox(1.1, 0.74, 0.03, 0.01), t.dark, [0, -0.72, -0.68]);
  kit.pair(plate(rectangle(0.5, 0.62), 0.02), t.dark, wall([0.5, -0.66], [0.96, -0.46], -0.8));

  const dial = dialMount(kit, t, facing([-0.215, -0.208, -0.66], [0, 0.05, 0]), 0.043, [-0.215, -0.29, -0.7]);
  for (const a of [-50, 0, 50]) kit.add(tube([0, 0.4, 0.75, 1].map((k): V3 => { const b = ((a + 90) * Math.PI) / 180, r = 0.054 - 0.03 * k * k; return on(dial.frame, Math.cos(b) * r, Math.sin(b) * r, 0.002 + 0.03 * Math.sin(k * 1.9)); }), 0.0028, 8, 6), t.metal);
  const radar = radarMount(kit, t, pose([0, -0.244, -0.7], [-62, 0, 0]), 0.058);
  kit.add(cylZ(0.05, 0.04, 8), t.frame, [0, -0.29, -0.73], [-90, 0, 0]);
  const clock = screen(kit, t, facing([0.215, -0.22, -0.66], [0, 0.05, 0]), 0.104, 0.05, { thick: 0.05 });
  kit.add(chamferBox(0.1, 0.05, 0.05, 0.01), t.frame, [0.215, -0.275, -0.695]);

  // between the knees
  kit.add(extrudeOutline([[-0.66, -0.52], [-0.5, -0.545], [-0.3, -0.62], [-0.14, -0.635], [-0.1, -0.67], [-0.1, -1.08], [-0.66, -1.08]], 0.25, 0.018, 'zy'), t.frame);
  const block = mount(pose([0, -0.5825, -0.4], [-69.4, 0, 0]), [0, 0, 0.018]);
  kit.add(plate(octagon(0.21, 0.17, 0.02), 0.008, { bevel: 0.002 }), t.dark, mount(block, [0, 0, 0.006]));
  bolts(kit, t.metal, mount(block, [0, 0, 0.006]), [[-0.09, 0.07], [0.09, 0.07], [-0.09, -0.07], [0.09, -0.07]], 0.006);
  buttons(kit, t, mount(block, [-0.048, 0.008, 0.007]), 2, 3, 0.032, (i) => [0, 1, -1, 3, 0, -1][i]!);
  toggles(kit, t, mount(block, [0.045, 0.03, 0.009]), 3, 0.026, 0b101);
  knob(kit, t, mount(block, [0.026, -0.03, 0.006]), 0.014);
  knob(kit, t, mount(block, [0.066, -0.03, 0.006]), 0.014);

  // consoles, and levers for people with big hands
  kit.pair(extrudeOutline([[-0.62, -0.54], [-0.46, -0.505], [-0.38, -0.482], [0.24, -0.482], [0.24, -1.08], [-0.62, -1.08]], 0.2, 0.02, 'zy'), t.panel, [0.37, 0, 0]);
  kit.pair(chamferBox(0.06, 0.04, 0.5, 0.012), t.pad, [0.29, -0.464, 0]);
  const bed = pose([-0.345, -0.46, -0.24], [-90, 0, 0]);
  throttleBed(kit, t, bed);
  buttons(kit, t, pose([-0.38, -0.46, -0.02], [-90, 0, 0]), 4, 3, 0.03, (i) => (i % 5 === 0 ? 1 : i % 4 === 2 ? 0 : -1));
  buttons(kit, t, pose([0.36, -0.46, -0.36], [-90, 0, 0]), 4, 3, 0.03, (i) => (i % 7 === 3 ? 3 : i % 5 === 1 ? 0 : -1));
  for (const [i, lean] of [-22, 6, 24].entries()) {
    const slot = pose([0.345 + i * 0.05, -0.46, -0.13], [-90, 0, 0]);
    kit.add(chamferBox(0.036, 0.18, 0.012, 0.004), t.dark, mount(slot, [0, 0, 0.002]));
    const lever = pose([0.345 + i * 0.05, -0.46, -0.13], [lean, 0, 0]);
    kit.add(chamferBox(0.012, 0.14, 0.022, 0.004), t.metal, mount(lever, [0, 0.07, 0]));
    kit.add(chamferBox(0.034, 0.05, 0.04, 0.01), i === 1 ? t.accent : t.trim, mount(lever, [0, 0.15, 0]));
  }
  toggles(kit, t, pose([0.38, -0.458, 0.04], [-90, 0, 0]), 4, 0.03, 0b1001);
  // a valve on the wall, pipes to it
  const valve = facing([0.98, -0.34, -0.3], [0.2, -0.2, -0.2]);
  kit.add(torusZ(0.075, 0.009, 28), t.trim, valve);
  for (const a of [0, 60, 120]) kit.add(chamferBox(0.14, 0.012, 0.008, 0.003), t.trim, mount(valve, [0, 0, -0.002], [0, 0, a]));
  kit.add(cylZ(0.018, 0.09, 12), t.metal, mount(valve, [0, 0, -0.03]));
  for (const [i, y] of [-0.3, -0.36].entries()) kit.pair(tube([[0.96 - i * 0.01, y, 0.6], [1.04, y, 0.2], [1.04, y - 0.02, -0.2], [0.9, y - 0.06, -0.6]], 0.016 - i * 0.005, 26, 9), i ? t.trim : t.pad);

  // floor and the back wall, with the hatch you came in by
  kit.add(chamferBox(2.2, 0.02, 1.7, 0.005), t.dark, [0, -1.1, -0.2]);
  kit.pair(grille(0.5, 1.2, 14, 0.03, 0), t.panel, [0.75, -1.085, -0.2], [-90, 0, 0]);
  const back = pose([0, 0, 0.66], [0, 180, 0]);
  kit.add(plate([[-1.14, -1.12], [1.14, -1.12], [1.14, 0.78], [-1.14, 0.78]], 0.05), t.panel, back);
  const hatch = mount(back, [-0.68, 0.06, 0.01]);
  kit.add(lathe([[0, 0.33], [0.03, 0.32], [0.035, 0.27], [0.015, 0.255], [0.03, 0.2], [0.04, 0.001]], 34), t.frame, hatch);
  for (let i = 0; i < 10; i++) bolts(kit, t.metal, mount(hatch, [Math.cos(i * 0.628) * 0.295, Math.sin(i * 0.628) * 0.295, 0.032]), [[0, 0]], 0.012);
  kit.add(torusZ(0.11, 0.012, 30), t.trim, mount(hatch, [0, 0, 0.085]));
  for (const a of [20, 80, 140]) kit.add(chamferBox(0.21, 0.016, 0.012, 0.004), t.trim, mount(hatch, [0, 0, 0.083], [0, 0, a]));
  kit.add(cylZ(0.024, 0.07, 14), t.metal, mount(hatch, [0, 0, 0.055]));
  // seeds, in boxes
  for (const [i, y] of [-0.92, -0.68].entries()) {
    kit.add(chamferBox(0.4, 0.22, 0.26, 0.014), t.frame, [-0.76 + i * 0.03, y - 0.05, 0.46]);
    kit.add(chamferBox(0.41, 0.03, 0.27, 0.008), t.panel, [-0.76 + i * 0.03, y + 0.05, 0.46]);
    kit.add(chamferBox(0.05, 0.04, 0.02, 0.005), t.metal, [-0.76 + i * 0.03, y + 0.03, 0.325]);
  }
  seat(kit, t, { wide: 0.27 });
  kit.pair(chamferBox(0.045, 0.2, 0.1, 0.014), t.frame, [0.19, -0.05, 0.28], [-6, 0, 0]);
  // the cheeks outside, so the slits abeam look out over something
  kit.pair(chamferBox(0.9, 0.04, 1.5, 0.012), t.frame, [1.62, -0.24, -0.1], [0, 0, -8]);

  return {
    trade: t, guns, shields, missiles, dial, radar, clock,
    lamps: { frame: mount(lampFrame, [0, 0, 0.0065]), w: 0.19, h: 0.014 },
    stick: pose([0, -0.62, -0.245], [-10, 0, 0]), throttle: pose([-0.345, -0.468, -0.24]),
    charm: [0.5, 0.455, -0.69],
    // the shoulders above the cheeks, and the compartment itself; the mandibles stay
    hollow: [hollow([[2.6, -1.3], [2.6, 0.7]], -0.25, 1.6), hollow([[1.2, -1.02], [1.2, 0.7]], -1.13, -0.2)],
    labels: [
      { text: 'THRUST', frame: mount(bed, [0, 0.108, 0.002]), size: 0.008 },
      { text: 'SEEDS  240', frame: pose([-0.76, -0.99, 0.328], [0, 180, 0]), size: 0.036 },
      { text: 'NO PULP', frame: pose([-0.73, -0.75, 0.328], [0, 180, 0]), size: 0.036 },
      { text: 'MIND YOUR HEAD', frame: pose([0, 0.505, -0.742]), size: 0.017, dim: true },
      { text: 'JAWS', frame: mount(block, [-0.048, 0.064, 0.008]), size: 0.007 },
      { text: 'PLATE', frame: mount(block, [0.045, 0.056, 0.008]), size: 0.007 },
    ],
    lights: [light(shields, 0.16, 'panel'), light(guns, 0.12, 'panel'), light(missiles, 0.12, 'panel'), light(radar, 0.07, 'panel'), light({ frame: mount(ring, [0, 0, 0.08]) }, 0.34, 'panel'), light(dial, 0.13, 'dial')],
  };
}

/** The same outline, pushed out by `by`. */
function grow(p: [number, number][], by: number): [number, number][] {
  const n = p.length, area = p.reduce((a, [x, y], i) => a + x * p[(i + 1) % n]![1] - p[(i + 1) % n]![0] * y, 0), s = Math.sign(area);
  return p.map(([x, y], i) => {
    const [ax, ay] = p[(i + n - 1) % n]!, [bx, by_] = p[(i + 1) % n]!;
    const a = Math.hypot(x - ax, y - ay), b = Math.hypot(bx - x, by_ - y);
    const nx = ((y - ay) / a + (by_ - y) / b) * s, ny = (-(x - ax) / a - (bx - x) / b) * s, k = 2 / (nx * nx + ny * ny);
    return [x + nx * k * by, y + ny * k * by];
  });
}

/** Rounds on their way down from the turret to the box beside you. */
function belt(kit: Kit, side: number): void {
  const path = new THREE.CatmullRomCurve3(([[0.42, 0.66, 0.2], [0.66, 0.63, 0.16], [0.86, 0.5, 0.12], [0.95, 0.26, 0.14], [0.98, 0.02, 0.2], [0.98, -0.16, 0.24]] as V3[]).map(([x, y, z]) => new THREE.Vector3(x * side, y, z)));
  const n = 21;
  for (let i = 0; i < n; i++) {
    const p = path.getPointAt(i / (n - 1)), along = path.getTangentAt(i / (n - 1));
    const round = new THREE.Matrix4().makeBasis(along, new THREE.Vector3(0, 0, 1).cross(along).normalize(), new THREE.Vector3(0, 0, 1)).setPosition(p);
    kit.add(lathe([[-0.062, 0.001], [-0.06, 0.015], [0.018, 0.015], [0.03, 0.011]], 9), t.metal, round);
    kit.add(lathe([[0.03, 0.0105], [0.05, 0.008], [0.064, 0.001]], 9), i % 5 === 2 ? red : t.trim, round);
    kit.add(box(0.036, 0.012, 0.03), t.dark, mount(round, [0, 0, -0.016]));
  }
  kit.add(chamferBox(0.18, 0.2, 0.34, 0.016), t.frame, [side * 0.99, -0.24, 0.32]);
  kit.add(chamferBox(0.012, 0.06, 0.1, 0.004), violet, [side * 0.896, -0.24, 0.32]);
}
