import * as THREE from 'three';
import type { Hand } from './controls';
import type { Ink, Paint } from './ink';

/** Boards are laid out in millimeters. */
const MM = 0.001;

/** One controller's laser, in cockpit space, with `click` true on the frame its trigger goes down. */
export interface Pointer { hand: Hand; origin: THREE.Vector3; dir: THREE.Vector3; click: boolean }

/** Thumbstick navigation for this frame: a step in one direction, or a press of the focused button. */
export interface Nudge { x: number; y: number; press: boolean; hand: Hand }

export interface Theme {
  /** ink on the board, its quieter form, and what a focused control turns into */
  text: Paint; dim: Paint; rest: Paint; restAlpha: number; hot: Paint; hotText: Paint; primary: Paint; primaryText: Paint;
}
/** Ink on peel, as on the page's menu. */
export const PEEL_THEME: Theme = { text: '#1e0b02', dim: '#3d1703', rest: '#1e0b02', restAlpha: 0.1, hot: '#1e0b02', hotText: '#fff3dc', primary: '#fff3dc', primaryText: '#1e0b02' };
/** Pith on the dark. */
export const NIGHT_THEME: Theme = { text: '#fff3dc', dim: '#c3b8a6', rest: '#fff3dc', restAlpha: 0.12, hot: '#fff3dc', hotText: '#1e0b02', primary: '#ff9a2e', primaryText: '#1e0b02' };

export interface ButtonStyle {
  /** a second, smaller line under the label */
  sub?: string;
  /** letter size of the label */
  size?: number;
  primary?: boolean;
  /** the chosen one of a set */
  on?: boolean;
  align?: 'left' | 'center';
  /** tells controls with the same label apart */
  id?: string;
  off?: boolean;
  /** no box until it is pointed at */
  bare?: boolean;
}

interface Spot { id: string; at: THREE.Vector3; board: number }
interface Hit { x: number; y: number; t: number; click: boolean; hand: Hand }

const plane = new THREE.Plane(), v = new THREE.Vector3(), n = new THREE.Vector3(), inverse = new THREE.Matrix4();

/**
 * Buttons and sliders painted on boards floating around the pilot. Immediate mode: a screen is a function that calls
 * `button()` for each thing it offers, every frame, and gets `true` back when that one is chosen. Either laser can
 * point, and a thumbstick with the lower face button works without pointing at all.
 */
export class Ui {
  theme: Theme = NIGHT_THEME;
  /** where each laser met a board this frame, for drawing it; `null` while it points at nothing */
  readonly hits: Partial<Record<Hand, { at: THREE.Vector3; hot: boolean }>> = {};
  /** called when the highlighted control changes, and when one is chosen */
  onFocus: (hand: Hand | null) => void = () => {};
  onChoose: (hand: Hand) => void = () => {};

  private frame = new THREE.Matrix4();
  private board = -1;
  private pointers: Pointer[] = [];
  private here: Hit[] = [];
  private spots: Spot[] = [];
  private last: Spot[] = [];
  /** what the thumbstick has walked to; empty while the lasers are in charge, which is from when one comes to a control */
  private focus = '';
  /** what the lower face button chose this frame */
  private pressed = '';
  /** what each laser is on, in this frame and the one before */
  private under: Partial<Record<Hand, string>> = {};
  private wasUnder: Partial<Record<Hand, string>> = {};
  private nudge: Nudge | null = null;
  private lasers = new Map<Hand, number>();
  /** a slider being dragged */
  private grabbed: { id: string; hand: Hand } | null = null;

  constructor(private ink: Ink) {}

  /** `held`: which triggers are down right now (for dragging). */
  begin(pointers: Pointer[], nudge: Nudge | null, held: Partial<Record<Hand, boolean>>): void {
    this.pointers = pointers;
    this.last = this.spots;
    this.spots = [];
    this.board = -1;
    this.nudge = nudge;
    this.wasUnder = this.under;
    this.under = {};
    this.pressed = nudge?.press ? this.current(nudge.hand) : '';
    this.lasers.clear();
    delete this.hits.left; delete this.hits.right;
    if (this.grabbed && !held[this.grabbed.hand]) this.grabbed = null;
    if (nudge && (nudge.x || nudge.y)) this.step(nudge);
  }

  /** Work on this board from here on. Lasers inside `w` x `h` millimeters around its middle stop at it. */
  on(frame: THREE.Matrix4, w: number, h: number): Ink {
    this.frame.copy(frame);
    this.board++;
    this.here = [];
    n.setFromMatrixColumn(frame, 2);
    plane.setFromNormalAndCoplanarPoint(n, v.setFromMatrixPosition(frame));
    inverse.copy(frame).invert();
    for (const p of this.pointers) {
      const facing = plane.normal.dot(p.dir);
      if (facing > -1e-3) continue;
      const t = -plane.distanceToPoint(p.origin) / facing;
      if (t <= 0 || t > (this.lasers.get(p.hand) ?? 6)) continue;
      const at = v.copy(p.origin).addScaledVector(p.dir, t).clone(), l = at.clone().applyMatrix4(inverse);
      const x = l.x / MM, y = l.y / MM;
      if (Math.abs(x) > w / 2 || Math.abs(y) > h / 2) continue;
      this.lasers.set(p.hand, t);
      this.hits[p.hand] = { at, hot: false };
      this.here.push({ x, y, t, click: p.click, hand: p.hand });
    }
    return this.ink.plane(frame, MM);
  }

  /** Where a control is in the cockpit, by its label or id, or the start of one. */
  find(label: string): THREE.Vector3 | null {
    const want = label.toLowerCase(), ids = this.spots.map((s) => s.id.toLowerCase()), i = ids.indexOf(want);
    return this.spots[i < 0 ? ids.findIndex((id) => id.startsWith(want)) : i]?.at ?? null;
  }

  /** What a button on this hand means: where the stick is, or else where this hand points, or else the other. */
  private current(hand: Hand): string { return this.focus || this.wasUnder[hand] || this.wasUnder[hand === 'left' ? 'right' : 'left'] || ''; }

  /** Move the highlight to the nearest control in the direction the stick was pushed. */
  private step({ x, y, hand }: Nudge): void {
    const now = this.current(hand), from = this.last.find((s) => s.id === now);
    if (!from) { this.focus = this.last[0]?.id ?? ''; this.onFocus(hand); return; }
    let best: Spot | null = null, score = Infinity;
    for (const s of this.last) {
      if (s === from) continue;
      const dx = s.at.x - from.at.x, dy = s.at.y - from.at.y;
      const along = dx * x + dy * y, off = Math.abs(dx * y) + Math.abs(dy * x);
      // not something far off to the side that happens to be a little higher
      if (along < 0.012 || off > along * 3) continue;
      const cost = along + off * 2.2;
      if (cost < score) { score = cost; best = s; }
    }
    if (best) { this.focus = best.id; this.onFocus(hand); }
  }

  /** Track a control's rectangle. `over` while it is highlighted, `click` on the frame it is chosen, `at` where a laser meets it. */
  private spot(id: string, x: number, y: number, w: number, h: number): { over: boolean; click: Hand | null; at: Hit | null } {
    this.spots.push({ id, board: this.board, at: new THREE.Vector3(x * MM, y * MM, 0).applyMatrix4(this.frame) });
    let at: Hit | null = null, click: Hand | null = null;
    for (const p of this.here) {
      if (Math.abs(p.x - x) > w / 2 || Math.abs(p.y - y) > h / 2) continue;
      // a laser that is dragging something passes over the rest
      if (this.grabbed?.hand === p.hand && this.grabbed.id !== id) continue;
      this.hits[p.hand]!.hot = true;
      this.under[p.hand] = id;
      if (this.wasUnder[p.hand] !== id) { this.focus = ''; this.onFocus(p.hand); }
      if (p.click) click = p.hand;
      if (p.click || !at) at = p;
    }
    if (this.pressed === id) click = this.nudge!.hand;
    return { over: this.focus ? this.focus === id : this.under.left === id || this.under.right === id, click, at };
  }

  /** The box is `w` x `h` around (x, y). */
  button(label: string, x: number, y: number, w: number, h: number, style: ButtonStyle = {}): boolean {
    const { ink, theme: t } = this;
    const { sub = '', primary = false, on = false, align = 'center', id = label, off = false, bare = false } = style;
    const size = style.size ?? h * (sub ? 0.36 : 0.44);
    const s = off ? { over: false, click: null } : this.spot(id, x, y, w, h);
    const lit = primary || on;
    const fill = s.over ? (lit ? t.primary : t.hot) : lit ? t.primary : t.rest;
    const text = s.over ? (lit ? t.primaryText : t.hotText) : lit ? t.primaryText : t.text;
    if (!bare || s.over || lit) ink.box(x, y, w, h, fill, { radius: h * 0.22, alpha: s.over || lit ? 1 : t.restAlpha });
    // a highlighted button that is already lit gets a ring, so the pointer never disappears into it
    if (s.over && lit) ink.box(x, y, w + 9, h + 9, t.text, { radius: h * 0.22 + 4, stroke: 3.4 });
    const alpha = off ? 0.4 : 1;
    const tx = align === 'left' ? x - w / 2 + h * 0.3 : x, max = w - h * (align === 'left' ? 0.55 : 0.3);
    ink.text(label, tx, y + (sub ? h * 0.06 : -size * 0.34), size, text, { align, max, alpha });
    if (sub) ink.text(sub, tx, y - h * 0.27, size * 0.62, s.over && !lit ? t.hotText : lit ? t.primaryText : t.dim, { align, max, alpha: alpha * 0.86 });
    if (s.click) this.onChoose(s.click);
    return !!s.click;
  }

  /** A row of alternatives; returns the one just picked. */
  choice<T extends string>(options: readonly (readonly [T, string])[], value: T, x: number, y: number, w: number, h: number, { gap = 8, columns = options.length, size = h * 0.42, id = '' } = {}): T | null {
    let picked: T | null = null;
    const cell = (w - gap * (columns - 1)) / columns;
    options.forEach(([key, label], i) => {
      const cx = x - w / 2 + cell / 2 + (i % columns) * (cell + gap), cy = y - Math.floor(i / columns) * (h + gap);
      if (this.button(label, cx, cy, cell, h, { on: key === value, size, id: `${id}${key}` }) && key !== value) picked = key;
    });
    return picked;
  }

  /** Drag along the bar, or tap the stick's button to step it. Returns the new value while it is changing. */
  slider(id: string, value: number, min: number, max: number, x: number, y: number, w: number, h: number): number | null {
    const { ink, theme: t } = this;
    const s = this.spot(id, x, y, w + h, h);
    const k = (value - min) / (max - min);
    ink.box(x, y, w, h * 0.22, t.rest, { radius: h, alpha: Math.max(0.22, t.restAlpha) });
    ink.box(x - w / 2 + (w * k) / 2, y, Math.max(h * 0.22, w * k), h * 0.22, t.primary, { radius: h });
    ink.disc(x - w / 2 + w * k, y, h * (s.over ? 0.34 : 0.27), t.primary);
    if (s.over) ink.arc(x - w / 2 + w * k, y, h * 0.42, 3, t.text);
    if (s.at?.click) { this.grabbed = { id, hand: s.at.hand }; this.onChoose(s.at.hand); }
    if (this.grabbed?.id === id) {
      const p = this.here.find((q) => q.hand === this.grabbed!.hand);
      if (p) return min + (max - min) * Math.min(1, Math.max(0, (p.x - x + w / 2) / w));
    }
    if (s.click && !s.at?.click) { const next = value + (max - min) / 8; return next > max + 1e-6 ? min : Math.min(max, next); }
    return null;
  }
}
