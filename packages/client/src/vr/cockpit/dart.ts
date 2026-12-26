import { chamferBox, extrudeOutline, torusZ } from '../../ships/builders';
import { buttons, dialMount, facing, FLEET as t, hood, knob, light, mount, on, pose, radarMount, screen, seat, throttleBed, toggles, type Layout } from './furniture';
import { hollow } from '../hull';
import { octagon, plate, rail, tube, type Kit } from './kit';

/** An interceptor: a narrow tub under a bubble, two thin hoops and nothing else between you and the fight. */
export function dart(kit: Kit): Layout {
  const top = hood(kit, t.pad, { half: 0.39, lip: -0.585, back: -0.98, y: -0.262, droop: 0.5 });

  // three displays, each square on to the pilot's eye
  const shields = screen(kit, t, facing([0, -0.378, -0.565]), 0.17, 0.125, { keys: 5 });
  const guns = screen(kit, t, facing([-0.218, -0.374, -0.497]), 0.155, 0.112, { keys: 4 });
  const missiles = screen(kit, t, facing([0.218, -0.374, -0.497]), 0.155, 0.112, { keys: 4 });
  // the panel they are set in, and the dark behind it
  kit.add(chamferBox(0.8, 0.2, 0.03, 0.01), t.dark, [0, -0.375, -0.635], [-34, 0, 0]);
  kit.add(chamferBox(0.88, 0.72, 0.03, 0.01), t.dark, [0, -0.72, -0.63]);
  kit.pair(chamferBox(0.26, 0.02, 0.42, 0.006), t.dark, [0.33, -0.325, -0.84]);
  kit.pair(plate([[0, 0.07], [0.03, 0.08], [0.036, -0.075], [0.004, -0.085]], 0.02), t.panel, mount(facing([0.103, -0.376, -0.545]), [-0.014, 0, 0.002]));
  kit.pair(plate(octagon(0.09, 0.15, 0.02), 0.03), t.panel, facing([0.352, -0.36, -0.42]));
  toggles(kit, t, mount(facing([0.352, -0.36, -0.42]), [0, 0.035, 0.002]), 3, 0.02, 0b101);
  toggles(kit, t, mount(facing([-0.352, -0.36, -0.42]), [0, 0.035, 0.002]), 3, 0.02, 0b010);
  buttons(kit, t, mount(facing([0.352, -0.36, -0.42]), [0, -0.022, 0.001]), 3, 2, 0.022, (i) => [0, -1, 1, 3, 0, -1][i]!);
  buttons(kit, t, mount(facing([-0.352, -0.36, -0.42]), [0, -0.022, 0.001]), 3, 2, 0.022, (i) => [-1, 2, 0, 1, -1, 3][i]!);

  // on the hood: the orange, the radar, the clock
  const dial = dialMount(kit, t, facing([-0.172, -0.212, -0.635], [0, 0.05, 0]), 0.043, [-0.172, top(0.17, -0.67), -0.68]);
  const radar = radarMount(kit, t, pose([0, top(0, -0.69) + 0.028, -0.69], [-62, 0, 0]), 0.058);
  const clockFrame = facing([0.172, -0.222, -0.635], [0, 0.05, 0]);
  const clock = screen(kit, t, clockFrame, 0.104, 0.05, { thick: 0.02 });
  kit.add(tube([on(clockFrame, 0, -0.02, -0.02), on(clockFrame, 0, -0.04, -0.03), [0.172, top(0.17, -0.67), -0.68]], 0.01, 8, 8), t.dark);
  // a lamp strip let into the edge of the hood
  const lampFrame = facing([0, -0.283, -0.588]);
  kit.add(chamferBox(0.2, 0.017, 0.008, 0.003), t.dark, lampFrame);

  // the pedestal between the knees, carrying the stick
  kit.add(extrudeOutline([[-0.6, -0.455], [-0.52, -0.468], [-0.27, -0.6], [-0.2, -0.62], [-0.17, -0.66], [-0.17, -1.05], [-0.6, -1.05]], 0.17, 0.008, 'zy'), t.dark);
  const slope = pose([0, -0.531, -0.4], [-62.2, 0, 0]);
  buttons(kit, t, mount(slope, [-0.046, 0.03, 0.001]), 2, 3, 0.024, (i) => [0, 1, -1, 2, 3, -1][i]!);
  knob(kit, t, mount(slope, [0.03, 0.04, 0]), 0.011);
  knob(kit, t, mount(slope, [0.058, 0.04, 0]), 0.011);
  toggles(kit, t, mount(slope, [0.044, 0.002, 0.002]), 3, 0.021, 0b011);

  // side consoles and the tub around them
  kit.pair(extrudeOutline([[-0.5, -0.45], [-0.36, -0.462], [0.24, -0.462], [0.24, -1.05], [-0.5, -1.05]], 0.15, 0.01, 'zy'), t.panel, [0.352, 0, 0]);
  kit.pair(extrudeOutline([[-0.74, -0.27], [-0.4, -0.215], [0.1, -0.2], [0.49, -0.17], [0.49, -1.1], [-0.74, -1.1]], 0.02, 0.004, 'zy'), t.dark, [0.436, 0, 0]);
  kit.add(chamferBox(0.86, 0.02, 1.4, 0.005), t.dark, [0, -1.06, -0.2]);
  kit.pair(chamferBox(0.03, 0.03, 0.62, 0.008), t.pad, [0.29, -0.468, -0.12]);
  const bed = pose([-0.345, -0.46, -0.24], [-90, 0, 0]);
  throttleBed(kit, t, bed);
  buttons(kit, t, pose([-0.352, -0.46, -0.04], [-90, 0, 0]), 4, 3, 0.026, (i) => (i % 5 === 0 ? 1 : i % 4 === 2 ? 0 : -1));
  buttons(kit, t, pose([0.352, -0.46, -0.3], [-90, 0, 0]), 4, 4, 0.026, (i) => (i % 7 === 3 ? 3 : i % 5 === 1 ? 0 : -1));
  knob(kit, t, pose([0.325, -0.46, -0.17], [-90, 0, 0]), 0.014);
  knob(kit, t, pose([0.378, -0.46, -0.17], [-90, 0, 0]), 0.014);
  toggles(kit, t, pose([0.352, -0.458, -0.09], [-90, 0, 0]), 5, 0.024, 0b01101);
  // hoses run aft along the wall
  kit.pair(tube([[0.42, -0.4, -0.5], [0.415, -0.38, -0.3], [0.42, -0.41, 0], [0.4, -0.36, 0.35]], 0.009, 24, 7), t.pad);
  kit.pair(tube([[0.422, -0.365, -0.5], [0.42, -0.35, -0.2], [0.42, -0.37, 0.1], [0.4, -0.32, 0.38]], 0.005, 24, 6), t.trim);

  // the canopy: sills, a bow well clear of the gunsight, a hoop behind the head
  const sill: [number, number, number][] = [[0, -0.292, -1.42], [0.17, -0.285, -1.24], [0.31, -0.262, -0.95], [0.4, -0.225, -0.62], [0.432, -0.196, -0.25], [0.43, -0.18, 0.12], [0.37, -0.15, 0.44]];
  kit.pair(rail(sill, 0.05, 0.03, { steps: 40 }), t.frame);
  kit.pair(rail(sill.map(([x, y, z]) => [x * 0.955, y + 0.012, z] as [number, number, number]), 0.012, 0.018, { steps: 40 }), t.pad);
  const hoop = (z: number, lean: number, w: number) => {
    const half: [number, number, number][] = [[0.428, -0.2, z], [0.418, 0.02, z - lean * 0.45], [0.33, 0.19, z - lean * 0.8], [0.17, 0.282, z - lean], [0, 0.306, z - lean * 1.05]];
    kit.pair(rail(half, w, 0.034, { steps: 22 }), t.frame);
    kit.pair(rail(half.map(([x, y, k]) => [x * 0.965, y * 0.965 - 0.001, k] as [number, number, number]), w * 0.45, 0.012, { steps: 22 }), t.pad);
  };
  hoop(-0.38, 0.17, 0.034);
  hoop(0.2, -0.02, 0.05);
  // the bow's latches and grab handles
  kit.pair(chamferBox(0.03, 0.05, 0.03, 0.006), t.metal, facing([0.412, -0.13, -0.41]));
  kit.pair(tube([[0.392, -0.06, -0.42], [0.352, -0.03, -0.42], [0.345, 0.05, -0.45], [0.376, 0.085, -0.47]], 0.008, 16, 8), t.trim);
  // the nose deck you look out over
  kit.add(extrudeOutline([{ spline: [[-0.38, -0.74], [-0.3, -0.95], [-0.16, -1.24], [0, -1.4], [0.16, -1.24], [0.3, -0.95], [0.38, -0.74]] }, { line: [[0.38, -0.74], [-0.38, -0.74]] }], 0.02, 0.004, 'xz'), t.dark, [0, -0.33, 0]);

  // aft bulkhead
  kit.add(plate([[-0.45, -0.75], [0.45, -0.75], [0.45, 0.1], [0.3, 0.22], [0.12, 0.29], [-0.12, 0.29], [-0.3, 0.22], [-0.45, 0.1]], 0.03, { bevel: 0.006 }), t.panel, [0, -0.3, 0.47], [0, 180, 0]);
  seat(kit, t);
  kit.pair(torusZ(0.05, 0.008, 20), t.metal, [0.29, -0.16, 0.45]);

  return {
    trade: t, guns, shields, missiles, dial, radar, clock,
    lamps: { frame: mount(lampFrame, [0, 0, 0.0045]), w: 0.19, h: 0.014 },
    stick: pose([0, -0.612, -0.245], [-10, 0, 0]), throttle: pose([-0.345, -0.468, -0.24]),
    charm: [0.29, 0.21, -0.525],
    // out to the sill, the tub below it, and the sill and hoops of the canopy that other pilots see
    hollow: [hollow(sill.map(([x, , z]) => [x * 0.98, z]), -1.05, 0.6), hollow([[0.45, -0.8], [0.45, 0.52]], -1.1, -0.23), hollow([[0.6, -1.9], [0.6, 1.6]], -0.215, 0.8)],
    labels: [
      { text: 'PULP', frame: mount(facing([0.352, -0.36, -0.42]), [0, 0.057, 0.001]), size: 0.0062 },
      { text: 'ZEST', frame: mount(facing([-0.352, -0.36, -0.42]), [0, 0.057, 0.001]), size: 0.0062 },
      { text: 'PIPS', frame: mount(slope, [-0.046, 0.071, 0.001]), size: 0.006 },
      { text: 'SWEET', frame: mount(slope, [0.03, 0.061, 0.001]), size: 0.0045, dim: true },
      { text: 'SOUR', frame: mount(slope, [0.058, 0.061, 0.001]), size: 0.0045, dim: true },
      { text: 'THRUST', frame: mount(bed, [0, 0.108, 0.002]), size: 0.008 },
    ],
    lights: [light(shields, 0.16, 'panel'), light(guns, 0.12, 'panel'), light(missiles, 0.12, 'panel'), light(radar, 0.07, 'panel'), light(dial, 0.13, 'dial')],
  };
}
