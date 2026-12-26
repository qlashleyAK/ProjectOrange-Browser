/** From everything on to everything given up, in the order a pilot would miss it least. */
const STEPS = [
  { foveation: 0.5, scale: 1 }, { foveation: 1, scale: 1 }, { foveation: 1, scale: 0.9 }, { foveation: 1, scale: 0.8 }, { foveation: 1, scale: 0.7 },
] as const;
/** Seconds over which late frames are averaged, and the share of that time that has to be late before something goes. */
const MEMORY = 0.8, TOO_LATE = 0.3;
/** Seconds without trouble before trying the next step up, at first and at most. */
const PATIENCE = 10, MOST_PATIENCE = 160;
/** A step up that fails within this many seconds was a mistake. */
const REGRET = 6;

/**
 * Keeps the headset on time. A late frame drags the whole world with the pilot's head, which is far worse than a softer
 * picture, so when frames start to miss it first lets the edges of the view blur, then renders fewer pixels. It
 * goes down within a second and comes back up slowly, and more slowly each time that turns out to be too much.
 */
export class Pace {
  private at = 1;
  private late = 0;
  private calm = 0;
  private patience = PATIENCE;
  private sinceRaise = Infinity;

  /** how hard to blur the edges, and what fraction of full resolution to draw at, 0..1 each */
  get now(): { foveation: number; scale: number } { return STEPS[this.at]!; }

  /** One frame took `dt` seconds on a display that wants one every `interval`. Returns true when `now` changed. */
  frame(dt: number, interval: number): boolean {
    // loading a map or taking the headset off is not something fewer pixels would fix
    if (dt >= 0.1 || dt <= 0) return false;
    const late = dt > interval * 1.5;
    this.late += ((late ? 1 : 0) - this.late) * (1 - Math.exp(-dt / MEMORY));
    this.calm = late ? Math.max(0, this.calm - 2) : this.calm + dt;
    this.sinceRaise += dt;
    if (this.late > TOO_LATE && this.at < STEPS.length - 1) {
      if (this.sinceRaise < REGRET) this.patience = Math.min(MOST_PATIENCE, this.patience * 2);
      return this.go(1);
    }
    if (this.calm > this.patience && this.at > 0) {
      this.sinceRaise = 0;
      return this.go(-1);
    }
    return false;
  }

  private go(by: number): true {
    this.at += by;
    this.late = this.calm = 0;
    return true;
  }
}
