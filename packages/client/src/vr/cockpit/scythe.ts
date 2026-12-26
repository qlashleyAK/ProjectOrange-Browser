import { chamferBox, coneNegZ, cylZ, extrudeOutline, roundedBox, sphere, torusZ } from '../../ships/builders';
import { hollow } from '../hull';
import { buttons, dialMount, facing, knob, light, MACHINE, mount, on, pose, radarMount, screen, seat, throttleBed, toggles, wall, type Layout, type Trade } from './furniture';
import { plate, polar, rail, rectangle, sheet, tube, type Kit, type V3 } from './kit';

const t: Trade = {
  ...MACHINE, frame: { color: 0x43366b, gloss: 0.76 }, panel: { color: 0x211a38, gloss: 0.58 }, dark: { color: 0x0d0a16, gloss: 0.44 },
  metal: { color: 0x9a8fc0, gloss: 0.85 }, trim: { color: 0xc4b6d6, gloss: 0.6 },
};
const [red, violet] = t.lamps as [Trade['frame'], Trade['frame']];

/** Thick at the root, nothing at the tip. */
const claw = (w: number, tip = 0.004) => (k: number) => tip + (w - tip) * Math.pow(1 - k, 0.62);
/** Thin at both ends. */
const blade = (w: number, tip = 0.006) => (k: number) => tip + (w - tip) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + k * 0.88)), 0.8);

/** An assassin: you sit in its ribcage and look out between its jaws. */
export function scythe(kit: Kit): Layout {
  // the jaws: from behind the seat, round the pilot, to a point far out in front
  const jaw: V3[] = [[0.34, -0.14, 0.66], [0.49, -0.18, 0.36], [0.54, -0.2, 0], [0.51, -0.215, -0.34], [0.41, -0.262, -0.8], [0.21, -0.33, -1.36], [0.012, -0.378, -1.86]];
  kit.pair(rail(jaw, blade(0.1, 0.01), 0.05, { steps: 46 }), t.frame);
  kit.pair(rail(jaw.map(([x, y, z]) => [x * 0.94, y + 0.022, z * 0.99] as V3), blade(0.032, 0.004), 0.026, { steps: 46 }), t.dark);
  // the nerve along their inner edge
  kit.pair(rail(jaw.slice(1).map(([x, y, z]) => [x * 0.905, y - 0.004, z * 0.985] as V3), 0.005, 0.005, { steps: 44 }), { ...red, glow: 1.5 });
  // teeth where the jaws close
  for (let i = 0; i < 5; i++) {
    const k = i / 4, at: V3 = [0.3 - 0.2 * k, -0.292 - 0.052 * k, -1.08 - 0.5 * k];
    kit.pair(coneNegZ(0.012, 0.06 - 0.02 * k, 6), t.trim, mount(facing(at, [at[0] - 1, at[1] + 0.5, at[2] - 0.7]), [0, 0, 0.02], [180, 0, 0]));
  }
  // what is between them
  kit.add(extrudeOutline([[-0.4, -0.82], [0.4, -0.82], [0.2, -1.36], [0.02, -1.84], [-0.02, -1.84], [-0.2, -1.36]], 0.02, 0.004, 'xz'), t.dark, [0, -0.402, 0]);
  for (let i = 0; i < 6; i++) kit.add(chamferBox(0.34 - i * 0.052, 0.02, 0.06, 0.008), t.panel, [0, -0.386 - i * 0.001, -0.98 - i * 0.135], [9, 0, 0]);
  kit.add(chamferBox(0.006, 0.006, 0.78, 0.002), { ...red, glow: 0.9 }, [0, -0.373, -1.3]);

  // two horns that cross overhead
  const horn = (s: number, back: number): V3[] => ([[51, -14, 0.8], [50, 0, 0.88], [45, 14, 0.9], [34, 27.5, 0.86], [18, 37.5, 0.76], [0, 45.5, 0.66], [-17, 53, 0.6]] as const).map(([az, el, d]) => polar(az * s, el, d + back));
  for (const [s, back] of [[1, 0], [-1, 0.035]] as const) {
    kit.add(rail(horn(s, back), claw(0.07), claw(0.042), { steps: 40 }), t.frame);
    kit.add(rail(horn(s, back - 0.018).slice(0, 5), claw(0.018, 0.002), 0.012, { steps: 28 }), t.accent);
  }
  // the ribs, clear of the pilot's shoulders and open at the top
  for (const [i, z] of [-0.1, 0.13, 0.36].entries()) {
    const rib: V3[] = [[0.535, -0.2, z], [0.62, -0.03, z - 0.02], [0.6, 0.17, z - 0.06], [0.46, 0.36, z - 0.14], [0.23, 0.47, z - 0.25]];
    kit.pair(rail(rib, claw(0.075), claw(0.05), { steps: 24, toward: [0, 0.05, z - 0.05] }), t.frame);
    kit.pair(rail(rib.slice(2), (k) => 0.026 * (1 - k) + 0.003, (k) => 0.02 * (1 - k) + 0.036 * (1 - k) + 0.004, { steps: 14, toward: [0, 0.05, z - 0.05] }), t.trim);
    kit.pair(sphere(0.012, 12, 8), i % 2 ? violet : red, [0.522, -0.158, z - 0.004]);
    if (i < 2) for (const k of [0, 1]) kit.pair(tube([[0.54, -0.17 + k * 0.05, z + 0.03], [0.585, -0.08 + k * 0.04, z + 0.12], [0.605, 0.03 + k * 0.05, z + 0.2]], 0.006 - k * 0.002, 12, 6), t.pad);
  }
  // the spine they never reach
  const spine: V3[] = [[0, -0.02, 0.68], [0, 0.24, 0.62], [0, 0.44, 0.44], [0, 0.53, 0.2], [0, 0.55, -0.04]];
  kit.add(tube(spine, 0.018, 24, 8), t.pad);
  for (let i = 0; i < 9; i++) {
    const k = i / 8, a = -8 + k * 100, r = 0.62, at: V3 = [0, -0.02 + Math.sin((a * Math.PI) / 180) * r * 0.95, 0.03 + Math.cos((a * Math.PI) / 180) * r];
    const seg = facing(at, [0, 0.02, 0.05]);
    kit.add(chamferBox(0.1 - k * 0.05, 0.062 - k * 0.02, 0.05 - k * 0.02, 0.014), t.frame, seg);
    kit.add(chamferBox(0.03 - k * 0.014, 0.02, 0.01, 0.003), i % 3 === 1 ? violet : t.dark, mount(seg, [0, 0, 0.026 - k * 0.011]));
    kit.pair(coneNegZ(0.011 - k * 0.004, 0.09 - k * 0.035, 6), t.trim, mount(seg, [0.06 - k * 0.026, 0, 0.012], [-24, -112, 0]));
  }

  // a hood like a pair of wing cases, lowest in the middle where you look
  const height = (x: number, z: number) => -0.288 + 0.42 * x * x + 0.05 * Math.abs(x) - 0.12 * Math.max(0, -0.6 - z) ** 2 + 0.016 * Math.max(0, 1 - Math.abs(x) / 0.06);
  const shell = (s: number) => (u: number, v: number): V3 => {
    const k = s > 0 ? u : 1 - u, x = s * k * 0.43 * (1 - 0.36 * v * v), z = -0.612 + 0.21 * k * k - (0.44 - 0.12 * k) * v;
    return [x, height(x, z), z];
  };
  for (const s of [1, -1]) {
    kit.add(sheet(shell(s), 14, 9, 0.02), t.panel);
    const edge = Array.from({ length: 11 }, (_, i): V3 => { const p = shell(s)(s > 0 ? i / 10 : 1 - i / 10, 0); return [p[0], p[1] - 0.006, p[2] + 0.006]; });
    kit.add(rail(edge, claw(0.034, 0.012), 0.022, { steps: 26 }), t.frame);
    // ridges raked back over each case
    for (const k of [0.36, 0.62, 0.86]) kit.add(rail(Array.from({ length: 6 }, (_, i): V3 => { const u = s > 0 ? k - i * 0.03 : 1 - k + i * 0.03, p = shell(s)(u, 0.08 + i * 0.16); return [p[0], p[1] + 0.004, p[2]]; }), claw(0.014, 0.003), 0.012, { steps: 12 }), t.frame);
  }
  const lampFrame = facing([0, -0.306, -0.592]);
  kit.add(plate([[-0.115, 0.011], [0.115, 0.011], [0.095, -0.011], [-0.095, -0.011]], 0.012, { bevel: 0.002 }), t.dark, lampFrame);

  // displays spread like wings
  const shields = screen(kit, t, facing([0, -0.392, -0.562]), 0.17, 0.125, { keys: 5 });
  const guns = screen(kit, t, facing([-0.222, -0.362, -0.502], [0, 0, 0], -9), 0.155, 0.112, { keys: 4 });
  const missiles = screen(kit, t, facing([0.222, -0.362, -0.502], [0, 0, 0], 9), 0.155, 0.112, { keys: 4 });
  kit.pair(rail([[0.112, -0.3, -0.61], [0.12, -0.38, -0.55], [0.1, -0.47, -0.5], [0.06, -0.53, -0.44]], blade(0.036), 0.03, { steps: 16 }), t.frame);
  kit.pair(rail([[0.35, -0.24, -0.44], [0.35, -0.34, -0.42], [0.31, -0.43, -0.4], [0.24, -0.49, -0.4]], blade(0.05), 0.03, { steps: 16 }), t.frame);
  kit.add(chamferBox(0.86, 0.66, 0.03, 0.01), t.dark, [0, -0.7, -0.645]);
  kit.add(chamferBox(0.8, 0.2, 0.03, 0.01), t.dark, [0, -0.37, -0.65], [-30, 0, 0]);
  kit.pair(plate(rectangle(0.3, 0.9), 0.02), t.dark, wall([0.38, -0.67], [0.58, -0.45], -0.66));
  // small fry on a fin at either side
  for (const s of [-1, 1]) {
    const fin = facing([s * 0.385, -0.33, -0.37], [0, 0, 0], s * 14);
    kit.add(plate([[-0.045, 0.075], [0.03, 0.09], [0.05, 0.02], [0.012, -0.095], [-0.03, -0.08]].map(([x, y]) => [x! * s, y!] as [number, number]), 0.02), t.panel, fin);
    buttons(kit, t, mount(fin, [-0.004 * s, 0.04, 0.001]), 2, 3, 0.022, (i) => [0, 1, -1, 3, 0, -1][s > 0 ? i : 5 - i]!);
    knob(kit, t, mount(fin, [0, -0.038, 0]), 0.012);
  }

  const dial = dialMount(kit, t, facing([-0.19, -0.193, -0.64], [0, 0.05, 0]), 0.043, [-0.19, height(0.19, -0.68), -0.69]);
  const radar = radarMount(kit, t, pose([0, height(0, -0.69) + 0.03, -0.69], [-62, 0, 0]), 0.058);
  const clockFrame = facing([0.19, -0.2, -0.64], [0, 0.05, 0]);
  const clock = screen(kit, t, clockFrame, 0.104, 0.05, { thick: 0.02 });
  kit.add(tube([on(clockFrame, 0, -0.02, -0.02), on(clockFrame, 0, -0.04, -0.03), [0.19, height(0.19, -0.68) - 0.01, -0.69]], 0.01, 8, 8), t.dark);

  // the breastbone, with the light showing through
  for (let i = 0; i < 6; i++) {
    const k = i / 5, seg = pose([0, -0.492 - k * 0.115, -0.53 + k * 0.29], [-62, 0, 0]);
    kit.add(plate([[-0.088 + k * 0.022, 0.022], [0.088 - k * 0.022, 0.022], [0.072 - k * 0.022, -0.022], [0, -0.032], [-0.072 + k * 0.022, -0.022]], 0.04, { bevel: 0.006 }), t.frame, seg);
    if (i < 5) kit.add(chamferBox(0.1 - k * 0.03, 0.006, 0.02, 0.002), { ...red, glow: 1.1 }, mount(seg, [0, -0.038, -0.012]));
  }
  kit.add(extrudeOutline([[-0.62, -0.5], [-0.5, -0.525], [-0.2, -0.645], [-0.16, -0.68], [-0.16, -1.05], [-0.62, -1.05]], 0.13, 0.008, 'zy'), t.dark);

  // flanks: one surface from the knee up to the jaw
  for (const s of [-1, 1]) {
    kit.add(sheet((u, v) => {
      const k = s > 0 ? u : 1 - u, z = 0.72 - v * 1.28;
      return [s * (0.262 + 0.262 * k), -0.478 + 0.235 * Math.max(0, (k - 0.5) / 0.5) ** 1.7 + 0.02 * Math.max(0, 0.12 - k) / 0.12 * -1, z];
    }, 10, 12, 0.02), t.panel);
    kit.add(sheet((u, v) => {
      const k = s > 0 ? v : 1 - v;
      return [s * (0.262 + 0.07 * Math.sin(k * 2.2)), -0.482 - 0.6 * k, 0.72 - u * 1.28];
    }, 10, 8, 0.02), t.dark);
    // gills
    for (let i = 0; i < 4; i++) kit.add(rail([[s * 0.505, -0.27, -0.05 + i * 0.075], [s * 0.482, -0.33, -0.02 + i * 0.075], [s * 0.44, -0.4, 0.03 + i * 0.075]], blade(0.022), 0.014, { steps: 10 }), i === 1 ? t.accent : t.frame);
  }
  kit.pair(roundedBox(0.045, 0.03, 0.5, 0.012), t.pad, [0.277, -0.474, -0.02]);
  const bed = pose([-0.345, -0.47, -0.24], [-90, 0, 0]);
  throttleBed(kit, t, bed);
  buttons(kit, t, pose([-0.35, -0.474, -0.03], [-90, 0, 0]), 4, 3, 0.026, (i) => (i % 5 === 0 ? 1 : i % 4 === 2 ? 0 : -1));
  buttons(kit, t, pose([0.35, -0.474, -0.3], [-90, 0, 0]), 4, 4, 0.026, (i) => (i % 7 === 3 ? 3 : i % 5 === 1 ? 0 : -1));
  toggles(kit, t, pose([0.35, -0.472, -0.17], [-90, 0, 0]), 4, 0.026, 0b0101);
  knob(kit, t, pose([0.325, -0.474, -0.09], [-90, 0, 0]), 0.014);
  knob(kit, t, pose([0.378, -0.474, -0.09], [-90, 0, 0]), 0.014);
  kit.add(chamferBox(0.86, 0.02, 1.3, 0.005), t.dark, [0, -1.06, 0]);

  // behind you: more bone, and something that watches
  kit.add(plate([[-0.42, -0.8], [0.42, -0.8], [0.56, -0.3], [0.54, 0.08], [0.36, 0.3], [0, 0.4], [-0.36, 0.3], [-0.54, 0.08], [-0.56, -0.3]], 0.03, { bevel: 0.006, round: 0.05 }), t.dark, [0, -0.28, 0.7], [0, 180, 0]);
  for (const r of [0.2, 0.32, 0.44]) kit.pair(rail(Array.from({ length: 7 }, (_, i): V3 => { const a = (0.12 + i * 0.2) * 1.2; return [Math.sin(a) * r * 1.15, -0.3 + Math.cos(a) * r * 1.35, 0.665]; }), blade(0.036), 0.03, { steps: 18 }), t.frame);
  for (const s of [-1, 1]) {
    kit.add(torusZ(0.035, 0.008, 22), t.metal, [s * 0.4, -0.02, 0.66], [0, 180, 0]);
    kit.add(sphere(0.026, 16, 10), s > 0 ? red : violet, [s * 0.4, -0.02, 0.672]);
  }
  seat(kit, t, { wide: 0.23 });
  kit.pair(rail([[0.14, -0.2, 0.27], [0.2, -0.02, 0.24], [0.17, 0.1, 0.2], [0.1, 0.16, 0.15]], claw(0.05), 0.024, { steps: 16, toward: [0, -0.05, 0] }), t.frame);
  kit.pair(cylZ(0.02, 0.06, 6), t.metal, [0.33, -0.32, 0.64]);

  return {
    trade: t, guns, shields, missiles, dial, radar, clock,
    lamps: { frame: mount(lampFrame, [0, 0, 0.0008]), w: 0.17, h: 0.014 },
    stick: pose([0, -0.63, -0.245], [-10, 0, 0]), throttle: pose([-0.345, -0.478, -0.24]),
    charm: polar(33, 27, 0.82),
    // everything of the head ahead of the bulkhead, so that the wings show either side of it
    hollow: [hollow([[1.5, -2.5], [1.5, 0.62]], -1.6, 1.6)],
    labels: [
      { text: 'NO PULP', frame: mount(bed, [0, 0.108, 0.002]), size: 0.008 },
      { text: 'CUT', frame: mount(facing([0.385, -0.33, -0.37], [0, 0, 0], 14), [0.002, -0.063, 0.001]), size: 0.006 },
      { text: 'PEEL', frame: mount(facing([-0.385, -0.33, -0.37], [0, 0, 0], -14), [-0.002, -0.063, 0.001]), size: 0.006 },
    ],
    lights: [light(shields, 0.16, 'panel'), light(guns, 0.12, 'panel'), light(missiles, 0.12, 'panel'), light(radar, 0.07, 'panel'), light(dial, 0.13, 'dial')],
  };
}
