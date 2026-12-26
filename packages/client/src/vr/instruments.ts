import * as THREE from 'three';
import { arenaInfo, CLASSES, DODGE_COST, nextTierUnits, POWERUP_DURATION_S, POWERUPS, REPEL_COOLDOWN_S, type ClassId } from '@orange/shared';
import { fmtTime, modeScoreLine, powerupCss, type HudFrame } from '../hud/hud';
import { settings } from '../settings';
import type { LocalState, MissileView } from '../view';
import type { Cockpit } from './cockpit';
import type { Display } from './cockpit/furniture';
import { PowerDial } from './dial';
import { INKS as C, pilotInk, type Feed } from './feed';
import type { Glyphs } from './glyphs';
import { Hologram } from './holo';
import { Ink } from './ink';

/** Screens are drawn in millimeters. */
const MM = 0.001;
const RADAR_RANGE = 600;

interface Style { text: string; dim: string; faint: string; holo: string; cut: boolean }
const FLEET: Style = { text: '#fff3dc', dim: '#8ba3b1', faint: '#22323d', holo: '#7fd4ff', cut: false };
const MACHINE: Style = { text: '#ffdfe6', dim: '#c05a74', faint: '#3d1322', holo: '#ff5a78', cut: true };

/** Alarm blink, or steady when flashing is turned down. */
const blink = (time: number, hz: number) => (settings.reduceFlashing || time * hz * 2 % 2 < 1.2 ? 1 : 0.25);

const v = new THREE.Vector3(), q = new THREE.Quaternion(), right = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3(), at = new THREE.Vector3(), foot = new THREE.Vector3();

/** Everything on the dashboard that lights up. Reads the same data as the page's HUD; draws it onto the cockpit. */
export class Instruments {
  readonly group = new THREE.Group();
  readonly dial = new PowerDial();
  private ink: Ink;
  private ship = new Hologram();
  private target = new Hologram();
  private cockpit: Cockpit | null = null;
  /** seconds since the ship powered up; the screens come on one after another */
  private awake = 0;
  private style = FLEET;
  private time = 0;
  /** how hard the last hit was, fading: shakes the hologram */
  private jolt = 0;
  private lean = { x: 0, y: 0 };

  constructor(glyphs: Glyphs) {
    this.ink = new Ink(glyphs, 1600, { name: 'instruments' });
    this.ink.mesh.renderOrder = 22;
    this.group.add(this.ink.mesh, this.dial.group, this.ship.mesh, this.target.mesh);
  }

  mount(c: Cockpit): void {
    if (this.cockpit === c) return;
    this.cockpit = c;
    this.style = c.layout.trade.cut ? MACHINE : FLEET;
    this.dial.mount(c.layout.dial);
    c.group.add(this.group);
    this.awake = 0;
  }

  /** The ship just came alive (or died): run the displays up from black. */
  boot(): void { this.awake = 0; }
  hurt(amount: number): void { this.jolt = Math.min(1, this.jolt + 0.25 + amount / 60); }

  private wake(delay: number): number {
    const t = this.awake - delay;
    if (t <= 0) return 0;
    // two false starts, then steady
    return t < 0.06 ? 0.5 : t < 0.11 ? 0.06 : t < 0.18 ? 0.8 : t < 0.22 ? 0.3 : 1;
  }

  /** How far along the start-up is, for the cockpit's own lamps. */
  get power(): number { return Math.min(1, this.awake * 1.4); }

  private screen(d: Display, delay: number): Ink {
    const { ink } = this;
    ink.alpha = this.wake(delay);
    return ink.plane(d.frame, MM).lift(1.5);
  }

  /** Flying: the real thing. `twist` is roll and pitch input, for the hologram to lean into. */
  fly(dt: number, f: HudFrame, L: LocalState, feed: Feed, twist: { x: number; y: number }): void {
    this.time += dt; this.awake += dt;
    this.jolt = Math.max(0, this.jolt - dt * 2.5);
    const ease = 1 - Math.exp(-dt * 6);
    this.lean.x += (twist.x - this.lean.x) * ease; this.lean.y += (twist.y - this.lean.y) * ease;
    const { ink, cockpit: c } = this;
    if (!c) return;
    ink.begin();
    this.guns(c.layout.guns, L);
    this.shields(c.layout.shields, L, feed);
    this.missiles(c.layout.missiles, L, f);
    this.clock(c.layout.clock, f);
    this.lamps(c.layout.lamps, f, L);
    this.radar(f, L);
    this.tier(L);
    ink.end();
    this.dial.setTiers(L.def.tiers.map((t) => t.units), L.tier.index);
    this.dial.update(dt, L.power, this.wake(0.15));
  }

  /** Parked in space with the menu open: what this ship is. */
  idle(dt: number, classId: ClassId): void {
    this.time += dt; this.awake += dt;
    this.jolt = 0;
    const { ink, cockpit: c, style: s } = this;
    if (!c) return;
    const def = CLASSES[classId];
    ink.begin();
    this.screen(c.layout.shields, 0.25);
    ink.arc(0, 4, 47, 1, s.faint);
    this.ship.show(classId, v3(c.layout.shields, 0, 4, 9), 0.034, s.holo, ink.alpha, { tilt: -0.35, turn: this.time * 0.5, time: this.time });
    ink.text(def.name, 0, -56, 17, s.text, { align: 'center', face: 'logo' });

    this.screen(c.layout.guns, 0.1);
    const row = (label: string, value: string, y: number) => { ink.text(label, -70, y + 13, 8, s.dim); ink.text(value, -70, y, 13.5, s.text, { max: 140 }); };
    row('Guns', def.primary.name, 23); row('Missiles', def.secondary.name, -12); row('Ability', def.ability.name, -47);

    this.screen(c.layout.missiles, 0.4);
    const bars: [string, number][] = [['Speed', def.stats.speed], ['Agility', def.stats.agility], ['Armor', def.stats.armor], ['Firepower', def.stats.firepower]];
    bars.forEach(([label, value], i) => {
      const y = 32 - i * 23;
      ink.text(label, -70, y, 11.5, s.dim);
      this.segments(-12, y + 3.5, 82, 9, 12, value, s.text);
    });

    this.screen(c.layout.clock, 0.5);
    ink.text(arenaInfo(settings.arena).name, 0, -4, 15, s.text, { align: 'center', max: 96 });
    this.radarDisc(0.55);
    ink.end();
    this.target.hide();
    this.dial.setTiers(def.tiers.map((t) => t.units), -1);
    this.dial.update(dt, 0, this.wake(0.2));
  }

  /** Shot down: dark glass, one red word. */
  dark(dt: number): void {
    this.time += dt;
    this.awake = 0;
    const { ink, cockpit: c } = this;
    this.ship.hide(); this.target.hide();
    if (!c) return;
    ink.begin();
    ink.plane(c.layout.shields.frame, MM).lift(1.5);
    ink.text('NO POWER', 0, -5, 17, C.low, { align: 'center', alpha: 0.35 + 0.4 * blink(this.time, 0.7) });
    ink.end();
    this.dial.update(dt, 0, 0.12);
  }

  // ------------------------------------------------------------------ screens
  private segments(x: number, y: number, w: number, h: number, n: number, value: number, color: string): void {
    const { ink, style: s } = this, step = w / n;
    for (let i = 0; i < n; i++) {
      const fill = Math.max(0, Math.min(1, value * n - i));
      ink.box(x + step * (i + 0.5), y, step - 1.6, h, s.faint, { radius: s.cut ? 0 : 1.2 });
      if (fill > 0.05) ink.box(x + step * i + 0.8 + ((step - 1.6) * fill) / 2, y, (step - 1.6) * fill, h, color, { radius: s.cut ? 0 : 1.2 });
    }
  }

  private guns(d: Display, L: LocalState): void {
    const ink = this.screen(d, 0.12), s = this.style;
    const energy = L.energy / L.def.energyMax, low = energy < 0.2;
    ink.text(L.primary.name, -70, 34, 16, s.text, { max: 140 });
    ink.text('Energy', -70, 17, 9, s.dim);
    ink.text(`${Math.round(energy * 100)}`, 70, 0, 25, low ? C.low : C.energy, { align: 'right' });
    this.segments(-70, 6.5, 100, 13, 10, energy, low ? C.low : C.energy);
    const spent = L.boostLocked, dodge = L.dodgeCooldown <= 0 && L.boostMeter >= DODGE_COST;
    ink.text(spent ? 'Boost recharging' : 'Boost', -70, -20, 9, spent ? C.low : s.dim);
    this.segments(-70, -31.5, 100, 13, 10, L.boostMeter, spent ? C.low : C.teal);
    ink.box(53, -31.5, 34, 13, dodge ? C.teal : s.faint, { radius: s.cut ? 0 : 3, stroke: dodge ? 0 : 1 });
    ink.text('Dodge', 53, -34.8, 10, dodge ? '#04211c' : s.dim, { align: 'center' });
  }

  private shields(d: Display, L: LocalState, feed: Feed): void {
    const ink = this.screen(d, 0.3), s = this.style, { alpha } = ink;
    const shield = L.maxShield > 0 ? L.shield / L.maxShield : 0, hull = L.hull / L.def.hull, low = hull < 0.25;
    const hullColor = low ? C.low : hull < 0.55 ? C.energy : C.hull;
    const cy = 8;
    // shields go down like the rings they are: a gap opens at the back and works round to the nose
    ink.arc(0, cy, 50, 5, s.faint);
    ink.arc(0, cy, 50, 5, C.shield, { from: -shield / 2, sweep: shield, alpha: L.spawnProtected ? 0.55 + 0.45 * Math.sin(this.time * 6) : 1 });
    ink.arc(0, cy, 43.5, 1.6, s.faint);
    ink.arc(0, cy, 43.5, 1.6, hullColor, { from: -hull / 2, sweep: hull });
    for (const h of feed.hurt) {
      if (!h.from) continue;
      // seen from above, nose up
      const turn = Math.atan2(h.from.x, -h.from.z) / (Math.PI * 2);
      ink.arc(0, cy, 50, 9, C.warn, { from: turn - 0.07, sweep: 0.14, alpha: 1 - h.age / h.life });
    }
    this.ship.show(L.def.id, v3(d, 0, cy, 8), 0.031, hullColor, alpha * (low ? blink(this.time, 2) : 1), { hurt: this.jolt, tilt: -0.2 + this.lean.y * 0.35, turn: this.lean.x * 0.5, time: this.time });
    ink.text('Shield', -78, -30, 9, s.dim);
    ink.text(`${Math.ceil(L.shield)}`, -78, -54, 28, C.shield);
    ink.text('Hull', 78, -30, 9, s.dim, { align: 'right' });
    ink.text(`${Math.ceil(L.hull)}`, 78, -54, 28, hullColor, { align: 'right', alpha: low ? blink(this.time, 2) : 1 });
    if (L.powerup) {
      const color = powerupCss(L.powerup), left = Math.max(0, L.powerupLeft);
      ink.text(POWERUPS[L.powerup].short, -78, 47, 12, color);
      ink.text(`${Math.ceil(left)}`, 78, 45, 16, color, { align: 'right', alpha: left < 5 ? blink(this.time, 2) : 1 });
      ink.box(-78 + (156 * left) / POWERUP_DURATION_S / 2, 60, (156 * left) / POWERUP_DURATION_S, 2, color);
    } else if (L.inSafeZone) {
      ink.text('Safe zone', -78, 47, 12, L.safe ? C.teal : C.low);
      ink.text(L.safe ? `${Math.ceil(L.safeCharge)}` : 'Empty', 78, 47, 12, L.safe ? C.teal : C.low, { align: 'right' });
    } else if (L.spawnProtected) ink.text('Protected', -78, 47, 12, C.shield);
  }

  private missiles(d: Display, L: LocalState, f: HudFrame): void {
    const ink = this.screen(d, 0.45), s = this.style, { alpha } = ink;
    const locking = L.lockTarget >= 0 ? f.ships.find((x) => x.id === L.lockTarget && !x.cloaked) : undefined;
    ink.text(L.secondary.name, -70, 34, 16, s.text, { max: 140 });
    if (locking) {
      const color = L.locked ? C.warn : s.text;
      this.target.show(locking.classId, v3(d, -44, 5, 6), 0.019, pilotInk(locking.accent), alpha, { tilt: -0.3, turn: Math.sin(this.time) * 0.5, time: this.time });
      ink.arc(-44, 5, 24, 2.4, s.faint);
      ink.arc(-44, 5, 24, 2.4, color, { sweep: L.locked ? 1 : L.lockProgress });
      ink.text(locking.name, -12, 15, 11, pilotInk(locking.accent), { max: 82 });
      ink.text(L.locked ? 'Locked' : 'Locking', -12, -2, 14, color, { alpha: L.locked ? blink(this.time, 3) : 1 });
      const lv = f.localView;
      if (lv) ink.text(`${Math.round(Math.hypot(locking.pos.x - lv.pos.x, locking.pos.y - lv.pos.y, locking.pos.z - lv.pos.z))} m`, -12, -15, 10, s.dim);
    } else {
      this.target.hide();
      const max = Math.max(L.def.secondary.ammo + (L.tier.bonusAmmo ?? 0), L.ammo), step = Math.min(15, 100 / Math.max(1, max));
      for (let i = 0; i < max; i++) {
        const x = -70 + step * (i + 0.5), ready = i < L.ammo;
        ink.box(x, 1, step * 0.5, 20, ready ? s.text : s.faint, { radius: step * 0.25 });
        if (ready) ink.box(x, -10, step * 0.72, 3.5, C.warn, { radius: 1 });
      }
      ink.text(`${L.ammo}`, 70, -10, 30, L.ammo ? s.text : C.low, { align: 'right' });
    }
    const ab = L.def.ability, wait = ab.cooldown * (L.tier.abilityCooldown ?? 1);
    const ready = L.abilityCooldown <= 0 && L.abilityActive <= 0;
    this.key(-36, ab.name, L.abilityActive > 0 ? L.abilityActive / ab.duration : 1 - Math.min(1, L.abilityCooldown / Math.max(0.01, wait)), ready || L.abilityActive > 0, C.teal);
    const from = L.def.tiers.find((t) => t.repel)?.units;
    this.key(36, L.tier.repel || !from ? 'Repel' : `Repel at ${from}`, L.tier.repel ? 1 - Math.min(1, L.repelCooldown / REPEL_COOLDOWN_S) : 0, !!L.tier.repel && L.repelCooldown <= 0, C.pith);
  }

  /** A labelled key that fills as it recharges and lights when it's ready. */
  private key(x: number, label: string, fill: number, ready: boolean, color: string): void {
    const { ink, style: s } = this, w = 68, h = 17, y = -39;
    ink.box(x, y, w, h, ready ? color : s.faint, { radius: s.cut ? 0 : 3, stroke: ready ? 0 : 1.2 });
    if (!ready && fill > 0) ink.box(x - w / 2 + (w * fill) / 2, y, w * fill, h, color, { radius: s.cut ? 0 : 3, alpha: 0.28 });
    ink.text(label, x, y - 4, 11.5, ready ? '#0d1a16' : s.dim, { align: 'center', max: w - 6 });
  }

  private clock(d: Display, f: HudFrame): void {
    const ink = this.screen(d, 0.55), s = this.style, m = f.match;
    const me = f.roster.find((r) => r.id === f.local?.shipId);
    const leader = f.roster.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0];
    const live = m.phase === 'inProgress';
    const time = live ? (m.mode === 'survival' ? `Wave ${m.wave}` : fmtTime(m.timeLeft)) : m.phase === 'warmup' ? `Warmup ${Math.ceil(m.timeLeft)}` : m.phase === 'waiting' ? 'Waiting' : 'Match over';
    ink.text(time, 0, -1, 21, live && m.timeLeft < 30 && m.mode !== 'survival' ? C.low : s.text, { align: 'center', max: 96 });
    if (!me) return;
    if (m.mode === 'ffa' || m.mode === 'ranked-duel') {
      ink.text(`You ${me.kills}`, -46, -17.5, 10.5, C.orange);
      const top = leader && leader.id !== me.id ? leader : f.roster.filter((r) => r.id !== me.id).sort((a, b) => b.kills - a.kills)[0];
      if (top) ink.text(`${top.name} ${top.kills}`, 46, -17.5, 10.5, pilotInk(top.accent), { align: 'right', max: 58 });
    } else ink.text(modeScoreLine(m, me, f.roster, leader).replace(/\s+·\s+/g, ' · '), 0, -17.5, 9.5, s.dim, { align: 'center', max: 96 });
  }

  private lamps(d: Display, f: HudFrame, L: LocalState): void {
    const ink = this.screen(d, 0), s = this.style;
    const lamps: [string, boolean, string, number][] = [
      ['Missile', L.missileWarn > 0, C.warn, 4], ['Locked on', L.lockWarn > 0 || L.missileWarn > 0, C.energy, 2.5],
      ['Hull', L.hull / L.def.hull < 0.25, C.low, 1.5], ['Signal', !!f.warning || (f.net?.loss ?? 0) > 0.02, C.energy, 1],
    ];
    const w = 45;
    lamps.forEach(([label, on, color, hz], i) => {
      const x = (i - 1.5) * (w + 2), lit = on ? blink(this.time, hz) : 0;
      ink.box(x, 0, w, 11, on ? color : s.faint, { radius: s.cut ? 0 : 2, alpha: on ? 0.25 + 0.75 * lit : 0.7 });
      ink.text(label, x, -3, 8.6, on ? '#1e0b02' : s.dim, { align: 'center', alpha: on ? 1 : 0.6 });
      if (on) ink.glow(x, 0, 34, color, 0.4 * lit);
    });
  }

  /** Under the orange: the tier you have, and what the next one costs. */
  private tier(L: LocalState): void {
    const { ink, cockpit: c, style: s } = this;
    if (!c) return;
    const { frame, r } = c.layout.dial;
    ink.alpha = this.wake(0.15);
    ink.plane(frame, MM).lift(11.5);
    ink.text(`${L.power}`, 0, -r * 1000 * 0.115, r * 1000 * 0.36, L.power ? '#ffb24a' : '#7a4a28', { align: 'center' });
    const next = nextTierUnits(L.def, L.power), y = -r * 1000 * 1.42;
    ink.text(L.tier.index >= 0 ? L.tier.name : 'No power', 0, y, 8.6, L.tier.index >= 0 ? C.orange : s.dim, { align: 'center', max: 88 });
    ink.text(next ? `${L.def.tiers.find((t) => t.units === next)?.name ?? 'Next'} at ${next}` : 'Full', 0, y - 8, 6.6, s.dim, { align: 'center', max: 88 });
  }

  // ------------------------------------------------------------------ radar
  private radarDisc(alpha: number): void {
    const { ink, cockpit: c, style: s } = this;
    if (!c) return;
    const { frame, r } = c.layout.radar;
    ink.alpha = alpha * this.wake(0.35);
    ink.plane(frame, r).lift(0.02);
    ink.disc(0, 0, 0.99, s.cut ? '#2a0712' : '#07262c', 0.75);
    for (const k of [0.41, 0.71, 0.985]) ink.arc(0, 0, k, 0.014, s.holo, { alpha: 0.55 });
    ink.line(0, 0, 0.52, 0.84, 0.01, s.holo, 0.35);
    ink.line(0, 0, -0.52, 0.84, 0.01, s.holo, 0.35);
    // the sweep, a comet's tail of thin wedges
    const spin = (this.time * 0.32) % 1;
    for (let i = 0; i < 6; i++) ink.arc(0, 0, 0.49, 0.97, s.holo, { from: spin - (i + 1) * 0.014, sweep: 0.015, alpha: 0.2 * (1 - i / 6) });
    ink.polygon(0, 0, 0.09, 3, s.text);
  }

  /** Contacts stand above or below the disc on stalks, so height reads at a glance. */
  private radar(f: HudFrame, L: LocalState): void {
    const { cockpit: c, ink } = this, lv = f.localView;
    if (!c || !lv) return;
    this.radarDisc(1);
    const { frame, r } = c.layout.radar;
    q.set(lv.rot.x, lv.rot.y, lv.rot.z, lv.rot.w).invert();
    frame.extractBasis(right, up, out);
    const blip = (p: { x: number; y: number; z: number }, color: string, size: number, shape: 'ship' | 'missile' | 'thing', alpha = 1) => {
      v.set(p.x - lv.pos.x, p.y - lv.pos.y, p.z - lv.pos.z).applyQuaternion(q);
      const d = v.length();
      if (d < 1) return;
      // near things get the room: distance goes in by its square root
      v.multiplyScalar(Math.min(0.97, Math.sqrt(d / RADAR_RANGE)) / d);
      foot.setFromMatrixPosition(frame).addScaledVector(right, v.x * r).addScaledVector(up, -v.z * r).addScaledVector(out, 0.0015);
      const height = v.y * r * 0.8;
      at.copy(foot).addScaledVector(out, height);
      ink.span(foot, right, out, 1);
      if (Math.abs(height) > 0.002) ink.box(0, height / 2, 0.0007, Math.abs(height), color, { alpha: alpha * 0.6 });
      ink.span(foot, right, up, 1).disc(0, 0, 0.0014, color, alpha * 0.55);
      // the blip itself faces the pilot
      out2.copy(at).negate().normalize(); right2.crossVectors(UP, out2).normalize(); up2.crossVectors(out2, right2);
      ink.span(at, right2, up2, 1);
      if (shape === 'ship') { ink.glow(0, 0, size * 3.2, color, 0.5 * alpha); ink.polygon(0, 0, size, 4, color, { alpha }); }
      else if (shape === 'missile') { ink.glow(0, 0, size * 4, color, alpha); ink.polygon(0, 0, size, 3, color, { alpha }); }
      else ink.polygon(0, 0, size, 4, color, { alpha, stroke: size * 0.3 });
    };
    ink.alpha = this.wake(0.35);
    for (const s of f.ships) {
      if (!s.alive || s.isLocal || (s.cloaked && !s.shimmer)) continue;
      const d = Math.hypot(s.pos.x - lv.pos.x, s.pos.y - lv.pos.y, s.pos.z - lv.pos.z);
      // only what the page's HUD would point at: in sight, in range
      if (d < RADAR_RANGE && (f.losTo(s.id) || s.shimmer)) blip(s.pos, pilotInk(s.accent), s.id === L.lockTarget ? 0.0052 : 0.004, 'ship', s.shimmer ? 0.5 : 1);
    }
    const near = L.missileWarn > 0 ? incoming(f.missiles, L.shipId, lv.pos) : null;
    if (near) blip(near.missile.pos, C.warn, 0.0045, 'missile', blink(this.time, 4));
    const spot = f.powerup.live?.pos ?? f.powerup.next?.pos;
    if (spot && f.match.mode !== 'mine-run') blip(spot, f.powerup.live ? powerupCss(f.powerup.live.kind) : C.dim, 0.004, 'thing');
    const me = f.roster.find((x) => x.id === L.shipId), gate = me && f.match.mode === 'mine-run' ? f.match.course[me.checkpoint] : undefined;
    if (gate) blip(gate, C.teal, 0.005, 'thing');
    if (!f.place) return;
    // the room, below the disc, brought toward the eye until it clears the hood
    at.setFromMatrixPosition(frame).addScaledVector(up, -r * 1.55);
    out2.copy(at).negate().normalize(); right2.crossVectors(UP, out2).normalize(); up2.crossVectors(out2, right2);
    ink.span(at.addScaledVector(out2, 0.045), right2, up2, MM);
    const w = ink.text(f.place, f.placeColor ? 4 : 0, -3.2, 8.6, this.style.text, { align: 'center', max: 110 });
    if (f.placeColor) ink.disc(-w / 2 - 3.5, 0, 2.4, f.placeColor);
  }
}
const UP = new THREE.Vector3(0, 1, 0), out2 = new THREE.Vector3(), right2 = new THREE.Vector3(), up2 = new THREE.Vector3();

/** The nearest missile that isn't yours. */
export function incoming(missiles: MissileView[], me: number, from: { x: number; y: number; z: number }): { missile: MissileView; distance: number } | null {
  let best: { missile: MissileView; distance: number } | null = null;
  for (const m of missiles) {
    if (m.ownerId === me) continue;
    const distance = Math.hypot(m.pos.x - from.x, m.pos.y - from.y, m.pos.z - from.z);
    if (!best || distance < best.distance) best = { missile: m, distance };
  }
  return best;
}

/** A frame on a display, in its own millimeters, standing `lift` of them off the glass. */
function v3(d: Display, x: number, y: number, lift: number): THREE.Matrix4 {
  return place.copy(d.frame).multiply(shift.makeTranslation(x * MM, y * MM, lift * MM));
}
const place = new THREE.Matrix4(), shift = new THREE.Matrix4();
