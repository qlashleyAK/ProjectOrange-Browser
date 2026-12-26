import { box, chamferBox, cylZ, extrudeOutline, grille, hemisphere, lathe, roundedBox, sphere, torusZ } from '../../ships/builders';
import { hollow } from '../hull';
import { bolts, buttons, dialMount, facing, FLEET, knob, light, mount, on, pose, radarMount, screen, seat, throttleBed, toggles, wall, type Layout, type Trade } from './furniture';
import { octagon, plate, rail, rectangle, tube, type Kit, type V3 } from './kit';

const t: Trade = {
  ...FLEET, frame: { color: 0x66705f, gloss: 0.36 }, panel: { color: 0x2b332d, gloss: 0.3 }, dark: { color: 0x141a17, gloss: 0.26 }, trim: { color: 0xe6dcc3, gloss: 0.4 },
};

/** A hauler: a wide cab with flat glass all round, breakers overhead and a crate of fruit on the floor. */
export function mule(kit: Kit): Layout {
  // the glasshouse: windscreen post, door post, aft post, at the sill and at the roof
  const sill: V3[] = [[0.79, -0.29, -1.03], [0.95, -0.27, -0.5], [0.95, -0.27, 0.26], [0.95, -0.27, 0.6]];
  const roof: V3[] = [[0.64, 0.5, -0.5], [0.86, 0.5, -0.3], [0.86, 0.5, 0.26], [0.86, 0.5, 0.6]];
  for (const [i, w] of [0.066, 0.05, 0.1].entries()) {
    kit.pair(rail([sill[i]!, roof[i]!], w, 0.055, { straight: true }), t.frame);
    kit.pair(rail([sill[i]!, roof[i]!].map(([x, y, z]) => [x * 0.97, y, z * 0.97] as V3), w * 0.5, 0.02, { straight: true }), t.pad);
  }
  kit.pair(rail(sill, 0.07, 0.05, { straight: true }), t.frame);
  kit.pair(rail(sill.slice(1).map(([x, y, z]) => [x - 0.035, y + 0.012, z] as V3), 0.05, 0.03, { straight: true }), t.pad);
  kit.pair(rail(roof, 0.07, 0.06, { straight: true }), t.frame);
  kit.add(rail([[-0.65, 0.5, -0.5], [0.65, 0.5, -0.5]], 0.075, 0.06, { straight: true }), t.frame);

  // a roof with a pane either side of the spine, so there is an up to look at
  const ceiling = pose([0, 0.5, 0], [90, 0, 0]);
  const pane = (s: number): [number, number][] => [[0.29 * s, -0.4], [0.6 * s, -0.4], [0.78 * s, -0.25], [0.78 * s, 0.16], [0.29 * s, 0.16]];
  kit.add(plate([[-0.64, -0.5], [0.64, -0.5], [0.88, -0.3], [0.88, 0.62], [-0.88, 0.62], [-0.88, -0.3]], 0.05, { holes: [pane(1), pane(-1)], round: 0.02 }), t.panel, ceiling);
  bolts(kit, t.metal, ceiling, [0.29, 0.44, 0.6, 0.78].flatMap((x) => [[x, 0.205], [-x, 0.205]] as [number, number][]), 0.007);
  kit.pair(chamferBox(0.5, 0.03, 0.05, 0.01), t.frame, [0.55, 0.49, 0.36]);
  // grab handles over the doors
  kit.pair(tube([[0.82, 0.47, -0.2], [0.79, 0.41, -0.17], [0.79, 0.41, 0.03], [0.82, 0.47, 0.06]], 0.011, 16, 8), t.trim);

  // the breaker panel
  kit.add(extrudeOutline([[-0.475, 0.51], [-0.465, 0.378], [-0.43, 0.365], [-0.05, 0.455], [-0.03, 0.51]], 0.5, 0.012, 'zy'), t.panel);
  const over = mount(pose([0, 0.41, -0.24], [76.7, 0, 0]), [0, 0, 0.012]);
  kit.add(plate(octagon(0.455, 0.345, 0.03), 0.008), t.dark, mount(over, [0, 0, 0.007]));
  const face = mount(over, [0, 0, 0.007]);
  for (let i = 0; i < 12; i++) {
    const at: V3 = [(i % 6 - 2.5) * 0.034 - 0.095, 0.128 - Math.floor(i / 6) * 0.036, 0.004];
    kit.add(cylZ(0.0085, 0.008, 10), t.panel, mount(face, at));
    kit.add(cylZ(0.0055, i === 4 ? 0.022 : 0.012, 8), i === 4 ? t.accent : t.trim, mount(face, [at[0], at[1], 0.012]));
  }
  toggles(kit, t, mount(face, [0.128, 0.11, 0.003]), 5, 0.028, 0b10110);
  buttons(kit, t, mount(face, [-0.095, 0.028, 0.002]), 6, 2, 0.034, (i) => [0, 1, -1, 1, 0, -1, -1, 2, 1, -1, 3, 1][i]!);
  toggles(kit, t, mount(face, [0.128, 0.03, 0.003]), 5, 0.028, 0b01101);
  for (const [i, x] of [-0.16, -0.095, -0.03].entries()) knob(kit, t, mount(face, [x, -0.075, 0]), i === 1 ? 0.018 : 0.014);
  // an air vent either side of the big red cover
  kit.add(plate(rectangle(0.13, 0.075), 0.012, { round: 0.01 }), t.frame, mount(face, [0.128, -0.075, 0.01]));
  kit.add(grille(0.11, 0.055, 5, 0.012, 24), t.dark, mount(face, [0.128, -0.075, 0.013]));

  // the dome lamp in its front edge
  const dome = mount(over, [0, -0.2, -0.004], [-14, 0, 0]);
  kit.add(chamferBox(0.2, 0.022, 0.014, 0.005), t.trim, dome);
  kit.add(chamferBox(0.17, 0.012, 0.006, 0.002), { color: 0xfff3dc, gloss: 0.3, glow: 0.8 }, mount(dome, [0, 0, 0.006]));

  // the dash: a shelf you could put your feet on
  kit.add(extrudeOutline([[-0.79, -1.05], [0.79, -1.05], [0.94, -0.52], [0.94, -0.36], [0.62, -0.475], [0.51, -0.6], [-0.51, -0.6], [-0.62, -0.475], [-0.94, -0.36], [-0.94, -0.52]], 0.04, 0.006, 'xz'), t.dark, [0, -0.302, 0]);
  const lip: V3[] = [[-0.94, -0.3, -0.355], [-0.62, -0.3, -0.468], [-0.51, -0.3, -0.592], [0.51, -0.3, -0.592], [0.62, -0.3, -0.468], [0.94, -0.3, -0.355]];
  kit.add(rail(lip, 0.052, 0.04, { straight: true, chamfer: 0.34 }), t.pad);
  const lampFrame = facing([0, -0.3, -0.568]);
  kit.add(chamferBox(0.21, 0.02, 0.01, 0.004), t.dark, lampFrame);

  // one flat panel, everything square on it
  const board = facing([0, -0.405, -0.6]);
  kit.add(plate(rectangle(1.03, 0.2), 0.03, { bevel: 0.006 }), t.panel, board);
  const shields = screen(kit, t, mount(board, [0, 0.004, 0.016]), 0.17, 0.125, { keys: 5, thick: 0.02 });
  const guns = screen(kit, t, mount(board, [-0.207, 0.004, 0.016]), 0.155, 0.112, { keys: 4, thick: 0.02 });
  const missiles = screen(kit, t, mount(board, [0.207, 0.004, 0.016]), 0.155, 0.112, { keys: 4, thick: 0.02 });
  bolts(kit, t.metal, board, [-0.495, -0.32, 0.32, 0.495].flatMap((x) => [[x, 0.085], [x, -0.085]] as [number, number][]), 0.006);
  // rows of rockers, big enough for gloves
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const at = mount(board, [s * (0.353 + (i % 3) * 0.053), 0.035 - Math.floor(i / 3) * 0.075, 0.002]);
    kit.add(chamferBox(0.042, 0.06, 0.008, 0.003), t.dark, at);
    kit.add(chamferBox(0.03, 0.044, 0.014, 0.004), (i * 5 + s) % 4 === 0 ? t.trim : t.pad, mount(at, [0, 0, 0.007], [i * 7 % 3 ? 9 : -9, 0, 0]));
    if (i * 7 % 3) kit.add(box(0.014, 0.004, 0.002), t.lamps[(i + (s > 0 ? 1 : 0)) % 4]!, mount(at, [0, 0.013, 0.0155], [9, 0, 0]));
  }
  kit.add(chamferBox(1.1, 0.78, 0.03, 0.01), t.dark, [0, -0.71, -0.66]);
  kit.pair(plate(rectangle(0.3, 0.78), 0.02), t.dark, wall([0.5, -0.65], [0.75, -0.49], -0.71));
  kit.pair(plate(rectangle(0.26, 0.78), 0.02), t.dark, wall([0.73, -0.49], [0.97, -0.4], -0.71));
  // corner boxes that turn the dash round to the doors
  for (const s of [-1, 1]) {
    const corner = facing([s * 0.63, -0.395, -0.46]);
    kit.add(plate(octagon(0.24, 0.19, 0.022), 0.05, { bevel: 0.006 }), t.panel, corner);
    kit.add(torusZ(0.052, 0.006, 24), t.metal, mount(corner, [-0.045 * s, 0.012, 0.003]));
    kit.add(cylZ(0.05, 0.004, 24), t.dark, mount(corner, [-0.045 * s, 0.012, 0.002]));
    kit.add(grille(0.076, 0.076, 6, 0.008, 20), t.pad, mount(corner, [-0.045 * s, 0.012, 0.005]));
    for (const y of [0.045, -0.02]) knob(kit, t, mount(corner, [0.06 * s, y, 0]), 0.014);
  }

  // on the shelf: the orange, the radar, the clock
  const dial = dialMount(kit, t, facing([-0.235, -0.205, -0.7], [0, 0.05, 0]), 0.043, [-0.235, -0.29, -0.74]);
  kit.add(lathe([[0, 0.05], [0.008, 0.05], [0.016, 0.034], [0.018, 0.001]], 20), t.dark, pose([-0.235, -0.284, -0.74], [-90, 0, 0]));
  const radar = radarMount(kit, t, pose([0, -0.243, -0.72], [-62, 0, 0]), 0.058);
  kit.add(chamferBox(0.09, 0.05, 0.07, 0.012), t.dark, [0, -0.268, -0.74]);
  const clockFrame = facing([0.235, -0.215, -0.7], [0, 0.05, 0]);
  const clock = screen(kit, t, clockFrame, 0.104, 0.05, { thick: 0.045 });
  kit.add(chamferBox(0.09, 0.05, 0.06, 0.01), t.dark, [0.235, -0.268, -0.735]);
  // a fan on a bracket, for the long hauls
  const fan = facing([0.665, -0.175, -0.8], [0.1, 0, 0]);
  for (const [r, z] of [[0.062, 0.012], [0.062, -0.022], [0.04, 0.02], [0.018, 0.024]] as const) kit.add(torusZ(r, 0.0018, 26), t.metal, mount(fan, [0, 0, z]));
  for (let i = 0; i < 8; i++) kit.add(box(0.0022, 0.05, 0.0022), t.metal, mount(mount(fan, [0, 0, 0.0165], [0, 0, i * 45]), [0, 0.0395, 0], [-13, 0, 0]));
  for (let i = 0; i < 4; i++) kit.add(plate([[-0.008, 0.008], [0.01, 0.01], [0.022, 0.05], [-0.014, 0.054]], 0.002, { bevel: 0, round: 0.004 }), t.trim, mount(mount(fan, [0, 0, 0], [0, 0, i * 90 + 20]), [0, 0, 0], [0, 26, 0]));
  kit.add(cylZ(0.016, 0.04, 14), t.dark, mount(fan, [0, 0, -0.016]));
  kit.add(tube([on(fan, 0, 0, -0.04), on(fan, 0, -0.05, -0.045), [0.68, -0.285, -0.83]], 0.007, 10, 8), t.metal);

  // the nose, seen over the shelf, with its lamps and its mascot
  kit.add(extrudeOutline([[-0.8, -1.02], [0.8, -1.02], [0.7, -1.5], [-0.7, -1.5]], 0.03, 0.008, 'xz'), t.frame, [0, -0.33, 0]);
  kit.add(chamferBox(0.3, 0.03, 0.46, 0.01), t.frame, [0, -0.316, -1.26]);
  kit.pair(chamferBox(0.05, 0.02, 0.44, 0.006), t.accent, [0.32, -0.314, -1.26]);
  kit.pair(tube([[0.68, -0.32, -1.44], [0.69, -0.2, -1.45], [0.69, -0.13, -1.45]], 0.004, 6, 6), t.metal);
  kit.pair(sphere(0.011, 10, 8), t.lamps[0]!, [0.69, -0.123, -1.45]);
  slice(kit, pose([0, -0.3, -1.46]));

  // between the knees: the hump over the running gear, and the stick
  kit.add(extrudeOutline([[-0.66, -0.52], [-0.5, -0.535], [-0.3, -0.61], [-0.14, -0.625], [-0.1, -0.66], [-0.1, -1.08], [-0.66, -1.08]], 0.26, 0.014, 'zy'), t.panel);
  const slope = pose([0, -0.5725, -0.4], [-69.4, 0, 0]);
  kit.add(plate(octagon(0.22, 0.17, 0.014), 0.006, { bevel: 0.002 }), t.dark, mount(slope, [0, 0, 0.0165]));
  const deck = mount(slope, [0, 0, 0.017]);
  buttons(kit, t, mount(deck, [-0.066, 0.02, 0]), 3, 3, 0.026, (i) => [1, 0, -1, 2, -1, 1, 0, 3, -1][i]!);
  // a selector in its gate
  kit.add(plate(octagon(0.085, 0.12, 0.012), 0.004, { bevel: 0.001 }), t.panel, mount(deck, [0.055, 0.004, 0.004]));
  for (const x of [-0.022, 0, 0.022]) kit.add(box(0.006, 0.09, 0.002), t.pad, mount(deck, [0.055 + x, 0.004, 0.0045]));
  kit.add(box(0.05, 0.006, 0.002), t.pad, mount(deck, [0.055, 0.004, 0.0045]));
  kit.add(cylZ(0.0045, 0.06, 8), t.metal, mount(deck, [0.077, 0.03, 0.03], [-12, 6, 0]));
  kit.add(sphere(0.014, 14, 10), t.accent, mount(deck, [0.081, 0.037, 0.062]));

  // consoles at either hand
  kit.pair(extrudeOutline([[-0.47, -0.464], [-0.36, -0.476], [0.24, -0.476], [0.24, -1.08], [-0.47, -1.08]], 0.19, 0.014, 'zy'), t.panel, [0.365, 0, 0]);
  kit.pair(roundedBox(0.05, 0.035, 0.44, 0.012), t.pad, [0.285, -0.468, 0]);
  const bed = pose([-0.345, -0.46, -0.24], [-90, 0, 0]);
  throttleBed(kit, t, bed);
  // a second pair of levers that somebody has taped over
  for (const [i, x] of [-0.425, -0.408].entries()) {
    kit.add(chamferBox(0.008, 0.1, 0.018, 0.003), t.metal, [x, -0.42, -0.22 + i * 0.02], [i ? 18 : -14, 0, 0]);
    kit.add(sphere(0.012, 12, 8), i ? t.accent : t.trim, on(pose([x, -0.42, -0.22 + i * 0.02], [i ? 18 : -14, 0, 0]), 0, 0.055));
  }
  buttons(kit, t, pose([-0.38, -0.459, -0.02], [-90, 0, 0]), 4, 3, 0.03, (i) => (i % 5 === 0 ? 1 : i % 4 === 2 ? 0 : -1));
  // cup holder, juice, straw
  const cup = pose([0.405, -0.459, -0.33], [-90, 0, 0]);
  kit.add(lathe([[0, 0.05], [0.012, 0.05], [0.014, 0.044], [0.004, 0.042], [0.003, 0.001]], 24), t.dark, cup);
  juice(kit, [0.405, -0.455, -0.33]);
  buttons(kit, t, pose([0.34, -0.459, -0.2], [-90, 0, 0]), 2, 4, 0.03, (i) => [0, -1, 1, 3, -1, 0, 2, -1][i]!);
  toggles(kit, t, pose([0.405, -0.458, -0.18], [-90, 0, 0]), 3, 0.024, 0b011);
  knob(kit, t, pose([0.345, -0.46, -0.06], [-90, 0, 0]), 0.018);
  knob(kit, t, pose([0.4, -0.46, -0.06], [-90, 0, 0]), 0.018);

  // doors: card, armrest, window winder, map pocket with the charts rolled up in it
  for (const s of [-1, 1]) {
    const door = s > 0 ? wall([0.945, -0.52], [0.945, 0.62], -0.68) : wall([-0.945, 0.62], [-0.945, -0.52], -0.68), u = (z: number) => s * (z - 0.05);
    kit.add(plate(rectangle(1.2, 0.84), 0.03), t.dark, door);
    kit.add(plate(rectangle(0.72, 0.62, u(-0.1), 0.06), 0.02, { bevel: 0.006, round: 0.06 }), t.panel, mount(door, [0, 0, 0.018]));
    kit.add(roundedBox(0.44, 0.05, 0.09, 0.02), t.pad, mount(door, [u(-0.06), 0.17, 0.055]));
    kit.add(tube([on(door, u(-0.34), 0.1, 0.02), on(door, u(-0.34), 0.13, 0.06), on(door, u(-0.34), 0.3, 0.06), on(door, u(-0.34), 0.33, 0.02)], 0.01, 14, 8), t.trim);
    const winder = mount(door, [u(-0.2), 0.02, 0.02]);
    kit.add(lathe([[0, 0.03], [0.012, 0.028], [0.016, 0.014], [0.018, 0.001]], 18), t.metal, winder);
    kit.add(chamferBox(0.016, 0.085, 0.008, 0.003), t.metal, mount(mount(winder, [0, 0, 0.02], [0, 0, 35 * s]), [0, 0.036, 0]));
    kit.add(cylZ(0.011, 0.032, 12), t.trim, mount(mount(winder, [0, 0, 0.038], [0, 0, 35 * s]), [0, 0.07, 0]));
    kit.add(chamferBox(0.42, 0.13, 0.08, 0.01), t.panel, mount(door, [u(0.02), -0.15, 0.055]));
    for (const [i, x] of [-0.13, -0.085, 0.09].entries()) kit.add(cylZ(0.012 + i * 0.003, 0.3, 12), t.trim, mount(door, [u(0.02) + x, -0.07 - i * 0.02, 0.058], [90, i * 6 - 5, 0]));
    bolts(kit, t.metal, mount(door, [0, 0, 0]), [-0.55, -0.2, 0.2, 0.55].map((x) => [x, 0.395] as const), 0.007);
  }
  // what lies about on the floor
  kit.add(chamferBox(1.92, 0.02, 1.72, 0.005), t.dark, [0, -1.09, -0.24]);
  for (let i = 0; i < 9; i++) kit.pair(box(0.36, 0.008, 0.012), t.panel, [0.7, -1.077, -0.52 + i * 0.12]);
  crate(kit, pose([0.71, -1.08, -0.3], [0, -9, 0]), true);
  crate(kit, pose([-0.72, -1.08, -0.34], [0, 6, 0]), false);
  kit.add(tube(Array.from({ length: 34 }, (_, i): V3 => [-0.72 + Math.cos(i * 0.62) * (0.1 + i * 0.0006), -0.815 + i * 0.0032, -0.34 + Math.sin(i * 0.62) * (0.1 + i * 0.0006)]), 0.0085, 110, 6), t.pad);

  // the back wall: a locker, an extinguisher, the way through to the freight
  const back = pose([0, -0.29, 0.62], [0, 180, 0]);
  kit.add(plate(rectangle(1.9, 1.6), 0.03), t.dark, back);
  kit.pair(plate(rectangle(0.42, 0.6, -0.68, 0.36), 0.03, { bevel: 0.008, round: 0.03 }), t.panel, mount(back, [0, 0, 0.03]));
  kit.pair(grille(0.26, 0.1, 5, 0.016, 28), t.dark, mount(back, [-0.68, 0.5, 0.034]));
  kit.pair(tube([on(back, -0.52, 0.3, 0.03), on(back, -0.52, 0.32, 0.06), on(back, -0.52, 0.42, 0.06), on(back, -0.52, 0.44, 0.03)], 0.007, 12, 7), t.metal);
  const bottle: V3 = [0.4, -0.3, 0.53];
  kit.add(lathe([[-0.17, 0.02], [-0.165, 0.05], [0.13, 0.05], [0.16, 0.032], [0.175, 0.016], [0.2, 0.016], [0.202, 0.001]], 20), t.accent, pose(bottle, [-90, 0, 0]));
  kit.add(chamferBox(0.06, 0.012, 0.03, 0.004), t.dark, [bottle[0], bottle[1] + 0.21, bottle[2] - 0.01]);
  for (const y of [-0.08, 0.06]) kit.add(torusZ(0.052, 0.005, 20), t.metal, pose([bottle[0], bottle[1] + y, bottle[2]], [90, 0, 0]));
  seat(kit, t, { wide: 0.26 });
  kit.pair(tube([[0.2, -0.95, 0.3], [0.2, -0.4, 0.36], [0.2, 0.05, 0.36], [0.17, 0.11, 0.36], [0, 0.13, 0.36]], 0.013, 26, 8), t.metal);

  const clip = facing([-0.85, -0.385, -0.16]);
  kit.add(plate(rectangle(0.15, 0.205), 0.005, { bevel: 0.0015, round: 0.008 }), t.panel, clip);
  kit.add(plate(rectangle(0.132, 0.17), 0.002, { bevel: 0 }), { color: 0xe9e0c8, gloss: 0.12 }, mount(clip, [0, -0.008, 0.002], [0, 0, -1.2]));
  kit.add(chamferBox(0.05, 0.016, 0.01, 0.003), t.metal, mount(clip, [0, 0.09, 0.005]));
  const paper = mount(clip, [0, -0.008, 0.0025], [0, 0, -1.2]);
  const line = (text: string, y: number, size = 0.0085, x = -0.055) => ({ text, frame: mount(paper, [x, y, 0]), size, color: 0x2a2f2b, align: 'left' as const });

  return {
    trade: t, guns, shields, missiles, dial, radar, clock,
    lamps: { frame: mount(lampFrame, [0, 0, 0.0055]), w: 0.19, h: 0.014 },
    stick: pose([0, -0.612, -0.245], [-10, 0, 0]), throttle: pose([-0.345, -0.468, -0.24]),
    charm: [0.4, 0.41, -0.52],
    // everything above the sill for the view to the sides, and the cab itself below it
    hollow: [hollow([[1.75, -2.1], [1.75, 1.1]], -0.33, 1.1), hollow([[0.8, -1.52], [0.99, -0.5], [0.99, 0.64]], -1.12, -0.28)],
    labels: [
      { text: 'SQUEEZE', frame: mount(over, [-0.095, 0.155, 0.0085]), size: 0.0085 },
      { text: 'ZEST', frame: mount(over, [0.128, 0.139, 0.0085]), size: 0.0075 },
      { text: 'PULP', frame: mount(over, [0.128, 0.056, 0.0085]), size: 0.0075 },
      ...(['DEMIST', 'CABIN', 'LAMPS'] as const).map((text, i) => ({ text, frame: mount(over, [-0.16 + i * 0.065, -0.046, 0.0085]), size: 0.0065, dim: true })),
      { text: 'BLOW', frame: mount(over, [0.128, -0.03, 0.0085]), size: 0.0065, dim: true },
      { text: 'THRUST', frame: mount(bed, [0, 0.108, 0.002]), size: 0.008 },
      { text: 'NO STEP', frame: pose([0.32, -0.303, -1.26], [-90, 0, 0]), size: 0.022, color: 0x101010 },
      line('FREIGHT', 0.058, 0.013), line('Navel        40', 0.034), line('Blood        12', 0.018), line('Yuzu          6', 0.002), line('Mystery     1', -0.014), line('Keep upright', -0.045, 0.0075),
    ],
    lights: [light(shields, 0.16, 'panel'), light(guns, 0.12, 'panel'), light(missiles, 0.12, 'panel'), light(radar, 0.07, 'panel'), light({ frame: dome }, 0.4, 'panel'), light(dial, 0.13, 'dial')],
  };
}

/** Half an orange slice, standing on its rind. */
function slice(kit: Kit, frame: ReturnType<typeof pose>): void {
  const arc = (r: number, from: number, to: number, n: number): [number, number][] => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((to - from) * i) / n; return [Math.cos(a) * r, Math.sin(a) * r]; });
  kit.add(chamferBox(0.016, 0.02, 0.05, 0.004), t.metal, frame);
  const up = mount(frame, [0, 0.052, 0]);
  kit.add(plate(arc(0.046, Math.PI, Math.PI * 2, 14), 0.008, { bevel: 0.002 }), t.metal, mount(up, [0, 0, 0.004]));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI + (i + 0.5) * (Math.PI / 4), w = Math.PI / 8 - 0.07;
    kit.add(plate([[Math.cos(a) * 0.008, Math.sin(a) * 0.008], ...arc(0.038, a - w, a + w, 4)], 0.012, { bevel: 0.0015 }), t.trim, mount(up, [0, 0, 0.006]));
  }
}

function juice(kit: Kit, [x, y, z]: V3): void {
  const carton = pose([x, y + 0.056, z], [0, 24, 0]);
  kit.add(chamferBox(0.056, 0.105, 0.056, 0.002), { color: 0xe9e0c8, gloss: 0.3 }, carton);
  kit.add(chamferBox(0.0572, 0.03, 0.0572, 0.002), { color: 0x4c8a3c, gloss: 0.3 }, mount(carton, [0, -0.024, 0]));
  kit.add(cylZ(0.015, 0.0012, 18), { color: 0xff8a1f, gloss: 0.3 }, mount(carton, [0, 0.018, 0.0285]));
  kit.add(tube([on(carton, 0.012, 0.05, 0.01), on(carton, 0.013, 0.085, 0.012), on(carton, 0.02, 0.098, 0.022)], 0.0026, 8, 7), t.trim);
}

/** A slatted fruit box; what everybody is flying around for, if it is full. */
function crate(kit: Kit, frame: ReturnType<typeof pose>, full: boolean): void {
  const wood = { color: 0xb3a07e, gloss: 0.12 }, w = 0.3, d = 0.38;
  for (const y of [0.035, 0.105, 0.175]) {
    for (const s of [-1, 1]) {
      kit.add(box(w, 0.052, 0.012), wood, mount(frame, [0, y, (s * d) / 2]));
      kit.add(box(0.012, 0.052, d), wood, mount(frame, [(s * w) / 2, y, 0]));
    }
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.add(box(0.026, 0.205, 0.026), wood, mount(frame, [x * (w / 2 - 0.018), 0.102, z * (d / 2 - 0.018)]));
  kit.add(box(w - 0.02, 0.012, d - 0.02), wood, mount(frame, [0, 0.012, 0]));
  if (!full) return;
  const fruit = { color: 0xf87c12, gloss: 0.42 }, leaf = { color: 0x4c8a3c, gloss: 0.35 };
  for (let i = 0; i < 12; i++) {
    const r = 0.044 + ((i * 7) % 5) * 0.0015, at: V3 = [((i % 3) - 1) * 0.089 + ((i * 5) % 3) * 0.004, 0.14 + ((i * 11) % 4) * 0.008, (Math.floor(i / 3) - 1.5) * 0.088];
    kit.add(sphere(r, 13, 8), fruit, mount(frame, at));
    kit.add(hemisphere(0.005, false, 5, 2), leaf, mount(frame, [at[0] + 0.004, at[1] + r - 0.002, at[2] - 0.003]));
    if (i % 4 === 1) kit.add(plate([[0, 0], [0.018, 0.009], [0.04, 0.002], [0.02, -0.008]], 0.0015, { bevel: 0, round: 0.008 }), leaf, mount(frame, [at[0], at[1] + r + 0.004, at[2]], [-62, i * 40, 12]));
  }
}
