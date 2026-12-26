import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputFlag } from '@orange/shared';
import { InputManager } from '../src/input/input';
import { resetSettings, settings } from '../src/settings';
import { TouchPads, type Hand } from '../src/vr/controls';
import { Pace } from '../src/vr/pace';
import { Seat } from '../src/vr/seat';

beforeEach(() => { resetSettings(); });
afterEach(() => { vi.unstubAllGlobals(); resetSettings(); });

interface Touch { x: number; y: number; trigger: number; squeeze: number; click: boolean; lower: boolean; upper: boolean }

/** A Touch Plus controller as the Quest browser reports it, thumbstick y down. */
function controller(handedness: Hand, t: Partial<Touch> = {}, more: object = {}): XRInputSource {
  const button = (value: number | boolean | undefined) => ({ value: Number(value ?? 0), pressed: Number(value ?? 0) > 0.05, touched: false });
  const buttons = [button(t.trigger), button(t.squeeze), button(0), button(t.click), button(t.lower), button(t.upper), button(0)];
  return { handedness, gamepad: { axes: [0, 0, t.x ?? 0, t.y ?? 0], buttons }, ...more } as unknown as XRInputSource;
}

/** Holds both controllers and moves time along. */
class Pilot {
  pads = new TouchPads();
  left: Partial<Touch> = {};
  right: Partial<Touch> = {};
  frame(dt = 1 / 72): this { this.pads.update(dt, [controller('left', this.left), controller('right', this.right)], true); return this; }
  hold(left: Partial<Touch>, right: Partial<Touch> = {}): this { this.left = left; this.right = right; return this.frame(); }
}

describe('Touch controllers', () => {
  it('move the ship with the left hand and turn it with the right', () => {
    const p = new Pilot();
    p.hold({ x: 0.5, y: -1 }, { x: -1, y: -0.5 });
    expect(p.pads.flight()).toMatchObject({ right: 0.5, fwd: 1, up: 0, yaw: -1, pitch: 0.5, roll: 0, flags: 0 });
    p.hold({ upper: true }, { squeeze: 1 });
    expect(p.pads.flight()).toMatchObject({ up: 1, roll: 1 });
    p.hold({ lower: true, squeeze: 1 });
    expect(p.pads.flight()).toMatchObject({ up: -1, roll: -1, flags: 0 });
    // both grips at once: neither up nor down, but stop
    p.hold({ squeeze: 1 }, { squeeze: 1 });
    expect(p.pads.flight()).toMatchObject({ up: 0, flags: InputFlag.Brake });
    p.hold({ trigger: 1 }, { trigger: 1 });
    expect(p.pads.flight().flags).toBe(InputFlag.Primary | InputFlag.Secondary);
  });

  it('trade places for left-handed pilots', () => {
    settings.vrLeftHanded = true;
    const p = new Pilot().hold({ x: 1, trigger: 1 }, { y: -1 });
    expect(p.pads.flight()).toMatchObject({ yaw: 1, fwd: 1, right: 0, flags: InputFlag.Primary });
  });

  it('boost on a click, until the stick is let go', () => {
    const p = new Pilot().hold({ y: -1 });
    p.hold({ y: -1, click: true }).hold({ y: -1 }).frame();
    expect(p.pads.flight().flags).toBe(InputFlag.Boost);
    p.hold({ y: -0.6, x: 0.4 });
    expect(p.pads.flight().flags).toBe(InputFlag.Boost);
    p.hold({}).hold({ y: -1 });
    expect(p.pads.flight().flags).toBe(0);
  });

  it('keep a tap until the simulation asks, and hand it over once', () => {
    const p = new Pilot().hold({ x: -0.8 }, { lower: true, upper: true });
    p.hold({}).frame();
    expect(p.pads.flight().flags).toBe(InputFlag.DodgeL | InputFlag.Ability);
    expect(p.pads.flight().flags).toBe(0);
    p.hold({}, { click: true }).hold({});
    expect(p.pads.flight().flags).toBe(InputFlag.Repel);
    // from rest a dodge goes up, as on a gamepad
    p.hold({}, { lower: true }).hold({});
    expect(p.pads.flight().flags).toBe(InputFlag.DodgeU);
  });

  it('open the menu once when both sticks are held in, and nothing else', () => {
    const p = new Pilot();
    p.hold({ y: -1, click: true }, { click: true });
    let opened = 0;
    for (let i = 0; i < 90; i++) { p.frame(); if (p.pads.menu) opened++; }
    expect(opened).toBe(1);
    expect(p.pads.flight().flags & (InputFlag.Boost | InputFlag.Repel)).toBe(0);
  });

  it('must let go of what worked a menu before it does anything to the ship', () => {
    const p = new Pilot().hold({ squeeze: 1 }, { trigger: 1 });
    p.pads.release();
    for (let i = 0; i < 5; i++) p.frame();
    expect(p.pads.flight()).toMatchObject({ up: 0, flags: 0 });
    p.hold({}).hold({}, { trigger: 1 });
    expect(p.pads.flight().flags).toBe(InputFlag.Primary);
  });

  it('push the ship the way the pilot sees it, however far a dodge has rolled it', () => {
    const p = new Pilot().hold({ x: 0.6, y: -0.2 }, { x: 0.7, y: -0.3, squeeze: 1 });
    const level = p.pads.flight();
    const view = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, -0.3));
    for (const spin of [0.4, 1.9, Math.PI, -2.4]) {
      p.pads.spin = spin;
      const f = p.pads.flight();
      // the ship is the pilot's view, rolled on by `spin` (mode.ts takes it out again)
      const ship = view.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin));
      const push = new THREE.Vector3(f.right, f.up, -f.fwd).applyQuaternion(ship), meant = new THREE.Vector3(level.right, level.up, -level.fwd).applyQuaternion(view);
      expect(push.distanceTo(meant)).toBeLessThan(1e-6);
      // pitch turns about the ship's right, yaw to the right about its down
      const turn = new THREE.Vector3(f.pitch, -f.yaw, 0).applyQuaternion(ship), wanted = new THREE.Vector3(level.pitch, -level.yaw, 0).applyQuaternion(view);
      expect(turn.distanceTo(wanted)).toBeLessThan(1e-6);
    }
  });

  it('notice when nobody is holding them', () => {
    const pads = new TouchPads();
    pads.update(0.5, [controller('left', { y: -1 }), controller('right', { trigger: 1 })], true);
    expect(pads.away).toBe(0);
    // a bare hand reports a gamepad too, with a pinch for a trigger
    const hands = [controller('left', { trigger: 1 }, { hand: {} }), controller('right', { trigger: 1 }, { hand: {} })];
    pads.update(0.5, hands, true); pads.update(0.5, hands, true);
    expect(pads.away).toBe(1);
    expect(pads.right.connected).toBe(false);
    expect(pads.flight().flags).toBe(0);
    // with the headset's own menu up, controllers are not reported at all: that is not the pilot putting them down
    pads.update(0.5, [], false);
    expect(pads.away).toBe(0);
  });

  it('rumble only if the pilot wants it', () => {
    const pulse = vi.fn(() => Promise.resolve(true)), pads = new TouchPads();
    const source = controller('right');
    Object.assign(source.gamepad!, { hapticActuators: [{ pulse }] });
    pads.update(0.01, [source], true);
    pads.pulse('both', 4, 30);
    expect(pulse.mock.calls).toEqual([[1, 30]]);
    settings.vrHaptics = false;
    pads.pulse('right', 1, 30);
    expect(pulse).toHaveBeenCalledTimes(1);
  });

  it('end up in the same command as every other device', () => {
    const listen = { addEventListener() {} };
    vi.stubGlobal('window', listen);
    vi.stubGlobal('document', listen);
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    const input = new InputManager(listen as unknown as HTMLElement), p = new Pilot().hold({ y: -1, x: 0.05 }, { x: 1, y: -1, trigger: 1 });
    input.headset = p.pads;
    input.enabled = true;
    settings.vrTurnSpeed = 0.5;
    input.beginFrame(1);
    const cmd = input.sample(7);
    expect(cmd).toMatchObject({ tick: 7, tUp: 0, rRoll: 0, flags: InputFlag.Primary | InputFlag.AssistOn });
    expect(cmd.tFwd).toBeCloseTo(1); expect(Math.abs(cmd.tRight)).toBeLessThan(0.06);
    expect(cmd.rYaw).toBeCloseTo(0.5 * Math.SQRT1_2); expect(cmd.rPitch).toBeCloseTo(0.5 * Math.SQRT1_2);
    settings.invertPitch = true;
    expect(input.sample(8).rPitch).toBeCloseTo(-0.5 * Math.SQRT1_2);
    // the page has the ship back once the headset is off
    input.headset = null;
    expect(input.sample(9)).toMatchObject({ tFwd: 0, rYaw: 0, flags: InputFlag.AssistOn });
  });
});

describe('the seat', () => {
  const IPD = 0.063;
  /** three's side of it: a head somewhere in the room, and the two eyes three works out from it. */
  function headset() {
    const head = new THREE.Object3D(), eyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()], space = new EventTarget();
    let tracked = true;
    const xr = {
      getReferenceSpace: () => space,
      getFrame: () => ({ getViewerPose: () => (tracked ? { transform: { position: head.position, orientation: head.quaternion } } : null) }),
      getCamera: () => ({ cameras: eyes }),
      updateCamera: (camera: THREE.Camera) => {
        eyes.forEach((e, i) => e.matrix.compose(new THREE.Vector3(i ? IPD / 2 : -IPD / 2, 0, 0).applyQuaternion(head.quaternion).add(head.position), head.quaternion, new THREE.Vector3(1, 1, 1)));
        // where three really puts it: a little behind the eyes
        camera.position.set(0, 0, 0.03).applyQuaternion(head.quaternion).add(head.position);
        camera.quaternion.copy(head.quaternion);
        camera.updateMatrixWorld(true);
      },
    } as unknown as THREE.WebXRManager;
    return { xr, head, space, track: (on: boolean) => { tracked = on; } };
  }
  const forward = (seat: Seat) => new THREE.Vector3(0, 0, -1).applyQuaternion(seat.camera.getWorldQuaternion(new THREE.Quaternion())).applyQuaternion(seat.rig.quaternion.clone().invert());

  it('puts the eyes of whoever sits down at the eye point, facing the nose', () => {
    const { xr, head } = headset(), seat = new Seat();
    head.position.set(0.7, -0.35, 1.2);
    // looking behind them and down at the floor with a tilted head
    head.quaternion.setFromEuler(new THREE.Euler(-0.5, 2.6, 0.25, 'YXZ'));
    seat.place(new THREE.Vector3(40, -6, 12), new THREE.Quaternion().setFromEuler(new THREE.Euler(1, 2, 3)));
    seat.attach(xr);
    seat.track(xr);
    expect(seat.head(new THREE.Vector3()).length()).toBeLessThan(1e-6);
    const f = forward(seat);
    expect(f.x).toBeCloseTo(0);
    // only the heading is taken: they are still looking down, and the cockpit is still level
    expect(f.y).toBeCloseTo(-Math.sin(0.5));
    expect(seat.room.quaternion.x).toBeCloseTo(0); expect(seat.room.quaternion.z).toBeCloseTo(0);
  });

  it('never turns with the head', () => {
    const { xr, head } = headset(), seat = new Seat(), at = new THREE.Vector3(5, 5, 5), way = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.4, 0.6));
    seat.place(at, way); seat.attach(xr); seat.track(xr);
    head.quaternion.setFromEuler(new THREE.Euler(0.3, -1.2, 0, 'YXZ'));
    head.position.set(0.1, 0.05, -0.2);
    seat.track(xr);
    expect(seat.rig.position.equals(at) && seat.rig.quaternion.equals(way)).toBe(true);
    expect(seat.head(new THREE.Vector3()).toArray().map((n) => +n.toFixed(4))).toEqual([0.1, 0.05, -0.2]);
    expect(forward(seat).x).toBeGreaterThan(0.8);
  });

  it('waits for tracking, and moves back under the head when the headset is recentered', () => {
    const { xr, head, space, track } = headset(), seat = new Seat();
    track(false);
    seat.attach(xr); seat.track(xr);
    head.position.set(0, 0.4, 0); track(true);
    seat.track(xr);
    expect(seat.head(new THREE.Vector3()).length()).toBeLessThan(1e-6);
    head.position.set(0.5, 0, 0.5); head.quaternion.setFromEuler(new THREE.Euler(0, 1, 0));
    seat.track(xr);
    expect(seat.head(new THREE.Vector3()).length()).toBeGreaterThan(0.5);
    space.dispatchEvent(new Event('reset'));
    seat.track(xr);
    expect(seat.head(new THREE.Vector3()).length()).toBeLessThan(1e-6);
    // and stops listening once the headset is off
    seat.detach();
    head.position.set(1, 1, 1);
    space.dispatchEvent(new Event('reset'));
    seat.track(xr);
    expect(seat.head(new THREE.Vector3()).length()).toBeGreaterThan(1);
  });
});

describe('keeping the headset on time', () => {
  const HZ = 1 / 72;
  /** Fly for so many seconds on a chip that is late whenever it has to draw more than `can` of the pixels. */
  function fly(pace: Pace, seconds: number, can: number) {
    const changes: { at: number; scale: number; foveation: number }[] = [];
    let late = 0, frames = 0;
    for (let t = 0; t < seconds;) {
      const slow = pace.now.scale > can, dt = slow ? HZ * 2 : HZ;
      t += dt; frames++; if (slow) late++;
      if (pace.frame(dt, HZ)) changes.push({ at: t, ...pace.now });
    }
    return { changes, late: late / frames };
  }

  it('gives up pixels within a second of falling behind, and only as many as it has to', () => {
    const pace = new Pace(), { changes } = fly(pace, 5, 0.85);
    expect(changes[0]!.at).toBeLessThan(1);
    expect(pace.now.scale).toBe(0.8);
  });

  it('leaves the picture alone for the odd late frame', () => {
    const pace = new Pace(), before = pace.now;
    for (let i = 0; i < 2000; i++) expect(pace.frame(i % 9 ? HZ : HZ * 2, HZ)).toBe(false);
    expect(pace.now).toBe(before);
  });

  it('takes the full picture back when there is room for it', () => {
    const pace = new Pace();
    fly(pace, 5, 0.75);
    expect(pace.now.scale).toBe(0.7);
    fly(pace, 60, 1);
    expect(pace.now).toEqual({ foveation: 0.5, scale: 1 });
  });

  it('stops trying a step that keeps failing', () => {
    const pace = new Pace(), { changes, late } = fly(pace, 600, 0.95);
    expect(changes.length).toBeLessThan(16);
    expect(late).toBeLessThan(0.02);
  });

  it('does not take a map loading, or the headset lying on a table, for a slow chip', () => {
    const pace = new Pace(), before = pace.now;
    for (let i = 0; i < 50; i++) { pace.frame(0.1, HZ); pace.frame(0, HZ); }
    expect(pace.now).toBe(before);
  });
});
