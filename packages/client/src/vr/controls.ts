import { InputFlag } from '@orange/shared';
import type { HeadsetInput } from '../input/input';
import { settings } from '../settings';

/** Where the xr-standard mapping puts things on a Touch controller. */
const TRIGGER = 0, SQUEEZE = 1, STICK = 3, LOWER = 4, UPPER = 5;
const STICK_X = 2, STICK_Y = 3;

export type Hand = 'left' | 'right';

export interface HandState {
  /** false while the controller is asleep, out of batteries, or swapped for a bare hand */
  connected: boolean;
  x: number; y: number;
  trigger: number;
  squeeze: number;
  /** thumbstick click, lower face button (X / A), upper face button (Y / B) */
  click: boolean; lower: boolean; upper: boolean;
  /** the same buttons, true only on the frame they went down */
  pressed: { trigger: boolean; squeeze: boolean; click: boolean; lower: boolean; upper: boolean };
  source: XRInputSource | null;
}

const blank = (): HandState => ({
  connected: false, x: 0, y: 0, trigger: 0, squeeze: 0, click: false, lower: false, upper: false,
  pressed: { trigger: false, squeeze: false, click: false, lower: false, upper: false }, source: null,
});

/** How far a trigger or grip has to travel to count, and how far back to let go. */
const ON = 0.45, OFF = 0.3;
const MENU_HOLD_S = 0.45;

/**
 * Touch controllers as a flight stick and throttle: the left hand moves the ship, the right hand turns it and
 * shoots. `flight()` is polled by the input manager once per simulation tick; `update()` runs once per frame.
 */
export class TouchPads implements HeadsetInput {
  readonly left = blank();
  readonly right = blank();
  /**
   * How far the ship is rolled away from the pilot's view of it, radians (mode.ts leaves the barrel roll of a dodge
   * out). The sticks keep meaning what they look like they mean.
   */
  spin = 0;
  /** both sticks held in: the pilot wants the menu */
  menu = false;
  /** how long neither controller has been in the pilot's hands (bare hands, or both asleep), s */
  away = 0;
  private held = { fire: false, lock: false, up: false, down: false };
  /** still down from before `release()`: these have to come up once before they count again */
  private stale = { fire: false, lock: false, up: false, down: false };
  private boost = false;
  private latched = 0;
  private menuT = 0;

  /** Hand that steers and fires. */
  get stickHand(): Hand { return settings.vrLeftHanded ? 'left' : 'right'; }
  get throttleHand(): Hand { return settings.vrLeftHanded ? 'right' : 'left'; }

  update(dt: number, sources: Iterable<XRInputSource>, live: boolean): void {
    const found: Partial<Record<Hand, XRInputSource>> = {};
    if (live) {
      for (const s of sources) {
        // a bare hand reports a gamepad too, with a pinch for a trigger and nothing else; you can't fly with that
        if (s.gamepad && !s.hand && s.handedness !== 'none' && s.gamepad.buttons.length > LOWER && s.gamepad.axes.length > STICK_Y) found[s.handedness] = s;
      }
    }
    this.read(this.left, found.left);
    this.read(this.right, found.right);
    this.away = !live || this.left.connected || this.right.connected ? 0 : this.away + dt;

    const throttle = this[this.throttleHand], stick = this[this.stickHand];
    const { held: h, stale } = this;
    for (const [key, value] of [['fire', stick.trigger], ['lock', throttle.trigger], ['up', stick.squeeze], ['down', throttle.squeeze]] as const) {
      const down = held(value, h[key] || stale[key]);
      stale[key] &&= down;
      h[key] = down && !stale[key];
    }

    // holding both sticks in opens the menu; a tap on either still does its own job when it comes back up
    const both = this.left.click && this.right.click;
    this.menuT = both ? this.menuT + dt : 0;
    this.menu = this.menuT >= MENU_HOLD_S && this.menuT - dt < MENU_HOLD_S;
    if (both) this.boost = false;

    // a click to boost, not a hold: nobody can steer a thumbstick they are also squashing
    else if (throttle.pressed.click) this.boost = !this.boost;
    if (Math.hypot(throttle.x, throttle.y) < 0.2) this.boost = false;

    if (stick.pressed.lower) this.latched |= dodgeToward(throttle.x, throttle.y);
    if (stick.pressed.upper) this.latched |= InputFlag.Ability;
    if (stick.pressed.click && !both) this.latched |= InputFlag.Repel;
  }

  private read(h: HandState, s: XRInputSource | undefined): void {
    const pad = s?.gamepad;
    h.source = s ?? null;
    h.connected = !!pad;
    const b = (i: number) => pad?.buttons[i];
    h.x = pad?.axes[STICK_X] ?? 0;
    h.y = pad?.axes[STICK_Y] ?? 0;
    h.trigger = b(TRIGGER)?.value ?? 0;
    h.squeeze = b(SQUEEZE)?.value ?? 0;
    const edge = (key: 'click' | 'lower' | 'upper', i: number) => {
      const now = !!b(i)?.pressed;
      h.pressed[key] = now && !h[key];
      h[key] = now;
    };
    edge('click', STICK); edge('lower', LOWER); edge('upper', UPPER);
    const wasTrigger = this.down.get(h)?.trigger ?? false, wasSqueeze = this.down.get(h)?.squeeze ?? false;
    const trigger = held(h.trigger, wasTrigger), squeeze = held(h.squeeze, wasSqueeze);
    h.pressed.trigger = trigger && !wasTrigger;
    h.pressed.squeeze = squeeze && !wasSqueeze;
    this.down.set(h, { trigger, squeeze });
  }
  private down = new Map<HandState, { trigger: boolean; squeeze: boolean }>();

  flight() {
    const throttle = this[this.throttleHand], stick = this[this.stickHand];
    const { up, down } = this.held;
    const co = Math.cos(this.spin), si = Math.sin(this.spin);
    const slide = throttle.x, climb = up === down ? 0 : up ? 1 : -1, yaw = stick.x, pitch = -stick.y;
    let flags = this.latched;
    this.latched = 0;
    if (this.held.fire) flags |= InputFlag.Primary;
    if (this.held.lock) flags |= InputFlag.Secondary;
    if (this.boost) flags |= InputFlag.Boost;
    // squeezing both grips is up and down at once: stop
    if (up && down) flags |= InputFlag.Brake;
    return {
      right: slide * co + climb * si, fwd: -throttle.y, up: climb * co - slide * si,
      yaw: yaw * co + pitch * si, pitch: pitch * co - yaw * si,
      roll: (throttle.upper ? 1 : 0) - (throttle.lower ? 1 : 0),
      turn: settings.vrTurnSpeed, flags,
    };
  }

  /** Drop everything that is held or waiting (the controllers went away, or a menu is using them). */
  release(): void {
    const throttle = this[this.throttleHand], stick = this[this.stickHand];
    this.stale = { fire: stick.trigger > OFF, lock: throttle.trigger > OFF, up: stick.squeeze > OFF, down: throttle.squeeze > OFF };
    this.held = { fire: false, lock: false, up: false, down: false };
    this.boost = false;
    this.latched = 0;
  }

  get boosting(): boolean { return this.boost; }

  /** A tap on one hand, if its controller can. */
  pulse(hand: Hand | 'both', strength: number, ms: number): void {
    if (!settings.vrHaptics) return;
    const amount = Math.min(1, strength);
    for (const h of hand === 'both' ? [this.left, this.right] : [this[hand]]) {
      const actuator = (h.source?.gamepad as unknown as { hapticActuators?: { pulse?: (v: number, ms: number) => Promise<unknown> }[] } | undefined)?.hapticActuators?.[0];
      void actuator?.pulse?.(amount, ms)?.catch(() => { /* this pad can't */ });
    }
  }
}

function held(value: number, was: boolean): boolean { return value > (was ? OFF : ON); }

/** A dodge goes the way the ship is being pushed, and straight up from rest, the same as on a gamepad. */
export function dodgeToward(x: number, y: number): number {
  if (Math.abs(x) >= 0.3 && Math.abs(x) >= Math.abs(y)) return x < 0 ? InputFlag.DodgeL : InputFlag.DodgeR;
  return y >= 0.3 ? InputFlag.DodgeD : InputFlag.DodgeU;
}
