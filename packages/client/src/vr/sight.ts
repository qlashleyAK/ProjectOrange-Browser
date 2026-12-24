import * as THREE from 'three';
import { castStatic, CLASSES, CONVERGE_DISTANCE, POWERUPS, type RAPIER, type V3 } from '@orange/shared';
import { powerupCss, SHAPES, type HudFrame } from '../hud/hud';
import { settings } from '../settings';
import type { LocalState, ShipView } from '../view';
import { fade, INKS as C, pilotInk, type Feed } from './feed';
import type { Glyphs } from './glyphs';
import { Ink } from './ink';
import { incoming } from './instruments';

const RAD = Math.PI / 180, TAU = Math.PI * 2;
/** Everything here is laid out in degrees of view. */
const DEG = Math.tan(RAD);
/** What the depth test takes this for: behind the cockpit, in front of the glass and everything outside it. */
const DEPTH = 1.6;
/** Text and warnings that belong to no place in the world hang this far out: far enough that eyes needn't cross. */
const BOARD = 12;
/** Contacts farther off the nose than this get an arrow around the sight; the pilot can turn their head for the rest. */
const OFF_NOSE = 34, ARROWS = 11.5;

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const p = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3(), fwd = new THREE.Vector3(), lead = new THREE.Vector3(), to = new THREE.Vector3();

/** Degrees from straight ahead, for a point in cockpit space. */
const offNose = (v: THREE.Vector3): number => Math.atan2(Math.hypot(v.x, v.y), -v.z) / RAD;
/** Turns clockwise from the top, as the pilot sees them around the nose. */
const around = (v: THREE.Vector3): number => Math.atan2(v.x, v.y) / TAU;

/**
 * The HUD that hangs in the world. It follows the page's rules for what a pilot may see (hud/hud.ts), but every mark
 * sits at the distance of the thing it marks, so looking at a target and at its bracket is the same look.
 */
export class Sight {
  readonly group = new THREE.Group();
  private ink: Ink;
  /** how far out the reticle sits, easing after whatever is in front of the guns */
  private range = 80;
  private spin = 0;

  constructor(glyphs: Glyphs) {
    this.ink = new Ink(glyphs, 1800, { depth: DEPTH, name: 'sight' });
    this.ink.mesh.renderOrder = 20;
    this.group.add(this.ink.mesh);
    this.group.name = 'sight';
  }

  hide(): void { this.ink.begin(); this.ink.end(); }

  /** `rig` is the cockpit, already placed for this frame. */
  update(f: HudFrame, L: LocalState, feed: Feed, rig: THREE.Object3D, world: RAPIER.World): void {
    const { ink } = this, lv = f.localView;
    ink.begin();
    if (lv) {
      this.spin += f.dt;
      ink.halo = 0.13;
      this.reticle(f, L, feed, rig, world, lv);
      this.contacts(f, L, rig, lv);
      this.places(f, rig, lv);
      for (const x of feed.floaters) {
        p.copy(x.pos).addScaledVector(Y, x.rise * x.age);
        rig.worldToLocal(p);
        if (p.z < 0) this.at(p).text(x.text, 0, 0, x.size * 1.25, x.color, { align: 'center', alpha: 1 - x.age / x.life, face: x.size > 1.2 ? 'logo' : 'ui' });
      }
      this.threats(f, L, feed, rig, lv);
      this.words(feed);
    }
    ink.end();
  }

  /** A surface facing the pilot at this point in cockpit space, measured in degrees. */
  private at(v: THREE.Vector3): Ink {
    const d = v.length();
    out.copy(v).multiplyScalar(-1 / d);
    right.crossVectors(Y, out);
    if (right.lengthSq() < 1e-6) right.copy(X); else right.normalize();
    up.crossVectors(out, right);
    return this.ink.span(v, right, up, d * DEG);
  }
  private nose(): Ink { return this.at(to.set(0, 0, -BOARD)); }

  private reticle(f: HudFrame, L: LocalState, feed: Feed, rig: THREE.Object3D, world: RAPIER.World, lv: ShipView): void {
    const { ink } = this;
    fwd.set(0, 0, -1).applyQuaternion(rig.quaternion);
    const wall = castStatic(world, lv.pos, fwd, CONVERGE_DISTANCE);
    let want = wall < 0 ? CONVERGE_DISTANCE : wall;
    for (const s of f.ships) {
      if (!s.alive || s.isLocal || s.cloaked) continue;
      to.set(s.pos.x - lv.pos.x, s.pos.y - lv.pos.y, s.pos.z - lv.pos.z);
      const along = to.dot(fwd);
      if (along > 0 && along < want && to.addScaledVector(fwd, -along).length() < CLASSES[s.classId].boundingRadius + along * 0.03) want = along;
    }
    this.range *= (Math.min(CONVERGE_DISTANCE, Math.max(14, want)) / this.range) ** (1 - Math.exp(-f.dt * 9));
    // shots leave along the axis of the ship, not of the pilot's eye
    const { x, y, z } = L.def.cockpit;
    this.at(p.set(-x, -y, -z - this.range));
    const heavy = settings.highContrastReticle, w = heavy ? 0.17 : 0.11, c = heavy ? '#ffffff' : C.pith;
    for (const s of [-1, 1]) { ink.box(s * 0.82, 0, 0.72, w, c); ink.box(0, s * 0.82, w, 0.72, c); }
    ink.disc(0, 0, heavy ? 0.13 : 0.1, c);

    // what the dash says, repeated where the eyes already are: faint while there is nothing to say
    const energy = L.energy / L.def.energyMax, shield = L.maxShield > 0 ? L.shield / L.maxShield : 0, hull = L.hull / L.def.hull;
    const gauge = (from: number, dir: 1 | -1, k: number, r: number, color: string, low: boolean) => {
      ink.arc(0, 0, r, 0.17, low ? C.low : color, { from: dir > 0 ? from : from - 0.2 * k, sweep: 0.2 * k, alpha: low ? 1 : k < 0.98 ? 0.85 : 0.26 });
    };
    ink.halo = 0.08;
    gauge(0.65, 1, L.boostMeter, 3.1, C.teal, L.boostLocked || L.boostMeter < 0.2);
    gauge(0.35, -1, energy, 3.1, C.energy, energy < 0.2);
    ink.arc(0, 0, 3.1, 0.2, C.shield, { from: 0.5 - 0.075 * shield, sweep: 0.15 * shield, alpha: shield < 0.98 ? 0.95 : 0.26 });
    ink.arc(0, 0, 3.42, 0.2, hull < 0.25 ? C.low : C.hull, { from: 0.5 - 0.068 * hull, sweep: 0.136 * hull, alpha: hull < 0.98 ? 0.95 : 0.26 });
    ink.halo = 0.13;
    if (L.primary.pattern !== 'single') {
      const wide = Math.max(1.7, L.primary.spreadDeg);
      for (const s of [-1, 1]) { ink.box(s * wide, 0, w, 1.3, c); for (const t of [-1, 1]) ink.box(s * (wide - 0.14), t * 0.65, 0.36, w, c); }
    }
    if (feed.hit > 0) {
      const a = Math.min(1, feed.hit * 8), k = feed.killed ? 1.5 : 1;
      for (let i = 0; i < 4; i++) {
        const turn = (i + 0.5) * (TAU / 4);
        ink.box(Math.cos(turn) * 1.35 * k, Math.sin(turn) * 1.35 * k, 0.9 * k, feed.killed ? 0.26 : 0.16, feed.killed ? C.warn : '#ffffff', { angle: turn, alpha: a });
      }
    }
  }

  private contacts(f: HudFrame, L: LocalState, rig: THREE.Object3D, lv: ShipView): void {
    const { ink } = this;
    let best: { v: ShipView; ang: number } | null = null;
    for (const s of f.ships) {
      if (!s.alive || s.isLocal || s.cloaked) continue;
      const los = f.losTo(s.id);
      if (!los && !s.shimmer) continue;
      const d = Math.hypot(s.pos.x - lv.pos.x, s.pos.y - lv.pos.y, s.pos.z - lv.pos.z);
      rig.worldToLocal(p.set(s.pos.x, s.pos.y, s.pos.z));
      const color = pilotInk(s.accent), off = offNose(p);
      if (off < 78) {
        this.at(p);
        this.tag(s, d, color);
        if (d < 400 && off < 15 && (!best || off < best.ang)) best = { v: s, ang: off };
      }
      if (los && d < 600) this.arrow(p, off, color, 0.62);
    }

    if (best && settings.leadPip) {
      const { pos, vel } = best.v, speed = L.primary.speed;
      const reach = (t: number) => lead.set(pos.x + vel.x * t, pos.y + vel.y * t, pos.z + vel.z * t).distanceTo(to.set(lv.pos.x, lv.pos.y, lv.pos.z)) / speed;
      reach(reach(reach(0)));
      this.at(rig.worldToLocal(lead)).polygon(0, 0, 0.52, 24, settings.highContrastReticle ? '#ffffff' : C.teal, { stroke: 0.13 });
    }

    const t = L.lockTarget >= 0 ? f.ships.find((s) => s.id === L.lockTarget && !s.cloaked) : undefined;
    if (!t) return;
    this.at(rig.worldToLocal(p.set(t.pos.x, t.pos.y, t.pos.z)));
    if (L.locked) { ink.arc(0, 0, 2, 0.26, C.warn); ink.arc(0, 0, 2.4, 0.34, C.warn, { alpha: 0.3 }); }
    else {
      const r = 6 - 3.7 * Math.min(1, L.lockProgress);
      for (let i = 0; i < 8; i++) ink.arc(0, 0, r, 0.17, C.warn, { from: (i / 8 + this.spin * 0.25) % 1, sweep: 0.07 });
    }
  }

  /** Shape, name, power and health over a ship. */
  private tag(s: ShipView, d: number, color: string): void {
    const { ink } = this, near = d < 260, { alpha } = ink;
    ink.alpha = s.shimmer ? 0.5 : 1;
    let y = Math.min(7, Math.atan(CLASSES[s.classId].boundingRadius / Math.max(1, d)) / RAD) + 0.75;
    if (near) {
      const w = 3.1;
      ink.box(0, y, w + 0.12, 0.56, '#0c0501', { radius: 0.1, alpha: 0.7 });
      const bar = (k: number, at: number, c: string) => { if (k > 0) ink.box((-w * (1 - k)) / 2, at, w * k, 0.2, c); };
      ink.halo = 0;
      bar(s.shieldFrac, y + 0.13, C.shield); bar(s.hullFrac, y - 0.13, s.hullFrac < 0.25 ? C.low : C.hull);
      ink.halo = 0.13;
      y += 0.62;
      const power = s.power > 0 ? ` ${s.power}` : '', a = ink.measure(s.name, 1.12), b = power ? 0.75 + ink.measure(power, 1.12) : 0;
      ink.text(s.name, -(a + b) / 2, y, 1.12, color);
      if (power) { ink.disc(-(a + b) / 2 + a + 0.52, y + 0.36, 0.27, C.orange); ink.text(power, -(a + b) / 2 + a + 0.6, y, 1.12, C.orange); }
      y += 1.65;
    } else {
      if (s.power > 0) { ink.disc(-0.42, y + 0.3, 0.25, C.orange); ink.text(`${s.power}`, -0.05, y, 1.05, C.orange); y += 1.55; } else y += 0.5;
    }
    const shape = SHAPES[s.classId];
    if (shape === 'circle') ink.polygon(0, y, 0.5, 24, color, { stroke: 0.17 });
    else if (shape === 'tri') ink.polygon(0, y - 0.08, 0.62, 3, color);
    else ink.polygon(0, y, 0.62, 4, color, { stroke: 0.17, turn: shape === 'square' ? 0.125 : 0 });
    if (s.powerup) ink.text(POWERUPS[s.powerup].short, 0, y + 0.85, 1.05, powerupCss(s.powerup), { align: 'center' });
    ink.alpha = alpha;
  }

  /** Points from the sight toward something the canopy doesn't show, fading in as it slips off to the side. */
  private arrow(v: THREE.Vector3, off: number, color: string, size: number): boolean {
    const alpha = Math.min(1, (off - OFF_NOSE) / 6);
    if (alpha <= 0) return false;
    const turn = around(v), a = turn * TAU;
    this.nose().polygon(Math.sin(a) * ARROWS, Math.cos(a) * ARROWS, size, 3, color, { turn: -turn, alpha });
    return true;
  }

  /** The powerup, and the next checkpoint of a mine run. */
  private places(f: HudFrame, rig: THREE.Object3D, lv: ShipView): void {
    const { live, next } = f.powerup, me = f.roster.find((r) => r.id === f.local?.shipId), run = f.match.mode === 'mine-run';
    const mark = (spot: V3, label: string, color: string, alpha: number, far: boolean) => {
      const d = Math.hypot(spot.x - lv.pos.x, spot.y - lv.pos.y, spot.z - lv.pos.z);
      rig.worldToLocal(p.set(spot.x, spot.y, spot.z));
      const off = offNose(p);
      if (far) this.arrow(p, off, color, 0.75);
      if (off > 78) return;
      const { ink } = this;
      this.at(p).polygon(0, 0, 0.66, 4, color, { stroke: 0.17, alpha });
      ink.text(label, 0, -1.75, 1.1, color, { align: 'center', alpha });
      ink.text(`${Math.round(d)} m`, 0, -2.85, 0.95, color, { align: 'center', alpha: alpha * 0.85 });
    };
    if (run) {
      const gate = me && f.match.phase === 'inProgress' ? f.match.course[me.checkpoint] : undefined;
      if (gate) mark(gate, `Checkpoint ${me!.checkpoint + 1}/${f.match.course.length}`, C.teal, 1, true);
    } else if (live) mark(live.pos, POWERUPS[live.kind].short, powerupCss(live.kind), 1, true);
    else if (next) mark(next.pos, `Powerup in ${Math.ceil(next.in)} s`, C.dim, 0.7, false);
  }

  /** Who is shooting at you, and from where. */
  private threats(f: HudFrame, L: LocalState, feed: Feed, rig: THREE.Object3D, lv: ShipView): void {
    const ink = this.nose();
    for (const h of feed.hurt) {
      if (h.from) ink.arc(0, 0, 5, 0.42, C.warn, { from: around(h.from) - 0.055, sweep: 0.11, alpha: 1 - h.age / h.life });
    }
    const flash = settings.reduceFlashing || (this.spin * 3) % 1 < 0.6 ? 1 : 0.45;
    if (L.missileWarn > 0) {
      const near = incoming(f.missiles, L.shipId, lv.pos), text = near ? `Missile  ${Math.round(near.distance)} m` : 'Missile';
      const w = ink.measure(text, 1.7) + 1.6;
      ink.box(0, -5.4, w, 2.3, C.warn, { radius: 0.5, alpha: flash });
      ink.halo = 0;
      ink.text(text, 0, -5.97, 1.7, '#ffffff', { align: 'center' });
      ink.halo = 0.13;
      if (near) {
        const m = near.missile.pos, turn = around(rig.worldToLocal(p.set(m.x, m.y, m.z)));
        this.nose().polygon(Math.sin(turn * TAU) * 6.6, Math.cos(turn * TAU) * 6.6, 1.05, 3, C.warn, { turn: -turn, alpha: flash });
      }
    } else if (L.lockWarn > 0) {
      const text = 'Being locked', w = ink.measure(text, 1.4) + 1.5;
      ink.box(0, -5.4, w, 2, '#28060a', { radius: 0.45, alpha: 0.82 });
      ink.box(0, -5.4, w, 2, C.warn, { radius: 0.45, stroke: 0.14, alpha: flash });
      ink.halo = 0;
      ink.text(text, 0, -5.87, 1.4, '#ff8593', { align: 'center' });
      ink.halo = 0.13;
    }
  }

  /** Banner over the nose, notices under it, the kill feed up and to the right. */
  private words(feed: Feed): void {
    const ink = this.nose(), { banner } = feed;
    ink.halo = 0.3;
    if (banner) {
      const alpha = fade(banner);
      ink.text(banner.title, 0, 8.6, 3.7, C.pith, { align: 'center', face: 'logo', alpha });
      ink.text(banner.sub, 0, 6.9, 1.35, C.pith, { align: 'center', alpha });
    }
    feed.notices.slice(-3).forEach((n, i) => ink.text(n.text, 0, -8.6 - i * 1.7, 1.5, n.color, { align: 'center', alpha: fade(n) }));
    ink.halo = 0;
    feed.kills.forEach((k, i) => {
      const size = 1.05, gap = 0.42, alpha = fade(k), y = 14 - i * 1.75;
      const w = k.words.reduce((n, x) => n + ink.measure(x.text, size) + gap, -gap);
      this.at(to.set(BOARD * Math.tan(25 * RAD), 0, -BOARD));
      ink.box(-w / 2, y + 0.36, w + 0.9, 1.55, k.mine ? '#5c4632' : '#180e09', { radius: 0.3, alpha: alpha * 0.72 });
      let x = -w;
      for (const word of k.words) x += ink.text(word.text, x, y, size, word.color, { alpha }) + gap;
    });
  }
}
