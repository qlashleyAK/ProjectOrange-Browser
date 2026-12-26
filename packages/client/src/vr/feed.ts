import * as THREE from 'three';
import { KILLS_TO_WIN, POWERUPS, type GameEvent, type GameMode, type RosterEntry } from '@orange/shared';
import { MODE_INFO, powerupCss, WEAPON_NAMES } from '../hud/hud';
import { settings } from '../settings';
import { ACCENT_HUES } from '../ships/materials';
import type { MatchView } from '../view';

export const INKS = { pith: '#fff3dc', dim: '#b9ad9b', orange: '#ff9a2e', teal: '#5affdc', shield: '#33a6ff', hull: '#8cd966', low: '#ff4026', energy: '#ffd84a', warn: '#ff3d52' } as const;

/** A pilot's color for text: the same as accentText(), in the form Ink takes. */
export function pilotInk(accent: number): string {
  const n = ACCENT_HUES.length, hue = ACCENT_HUES[((accent % n) + n) % n]!;
  let ink = inks.get(hue);
  if (!ink) inks.set(hue, ink = `#${new THREE.Color().setHSL(hue / 360, 0.9, hue >= 210 && hue <= 300 ? 0.77 : 0.66, THREE.SRGBColorSpace).getHexString()}`);
  return ink;
}
const inks = new Map<number, string>();

export interface Word { text: string; color: string }
interface Timed { age: number; life: number }
export interface Notice extends Timed { text: string; color: string }
export interface KillLine extends Timed { words: Word[]; mine: boolean }
export interface Floater extends Timed { text: string; color: string; pos: THREE.Vector3; rise: number; size: number }

/** What an event looked like from the cockpit, for the parts that shake, flash and light up. */
export interface FeedSink {
  kill?: () => void;
  hurt?: (amount: number) => void;
  eat?: (units: number) => void;
  tier?: (gained: boolean) => void;
}

/**
 * The match in words: what the page's HUD shows as toasts, banners and a kill feed (hud/hud.ts), kept as plain data
 * for the cockpit to paint wherever it likes.
 */
export class Feed {
  notices: Notice[] = [];
  kills: KillLine[] = [];
  floaters: Floater[] = [];
  banner: (Timed & { title: string; sub: string }) | null = null;
  /** seconds left on the hit marker, and whether the last hit was the one that did it */
  hit = 0;
  killed = false;
  /** where the last hits came from, in ship space, fading out */
  hurt: (Timed & { from: THREE.Vector3 | null })[] = [];
  private mode: GameMode = 'ffa';
  private phase = '';
  private countdown = -1;
  private matchPoint = false;

  constructor(private beep: (n: number) => void) {}

  reset(): void {
    this.notices = []; this.kills = []; this.floaters = []; this.hurt = []; this.banner = null; this.hit = 0;
    this.phase = ''; this.countdown = -1; this.matchPoint = false;
  }

  say(text: string, color: string = INKS.pith, life = 1.8): void {
    this.notices.push({ text, color, age: 0, life });
    if (this.notices.length > 4) this.notices.shift();
  }

  announce(title: string, sub = '', life = 2): void { this.banner = { title, sub, age: 0, life }; }

  event(e: GameEvent, me: number, roster: RosterEntry[], from: THREE.Vector3 | null, sink: FeedSink): void {
    const name = (id: number) => roster.find((r) => r.id === id)?.name ?? (id < 0 ? 'the mine' : `#${id}`);
    const color = (id: number) => { const r = roster.find((x) => x.id === id); return r ? pilotInk(r.accent) : INKS.dim; };
    const line = (mine: boolean, ...words: Word[]) => {
      this.kills.push({ words, mine, age: 0, life: 6 });
      if (this.kills.length > 5) this.kills.shift();
    };
    const float = (text: string, at: { x: number; y: number; z: number }, c: string, life: number, rise: number, size: number) => {
      this.floaters.push({ text, color: c, pos: new THREE.Vector3(at.x, at.y, at.z), age: 0, life, rise, size });
      if (this.floaters.length > 16) this.floaters.shift();
    };
    switch (e.t) {
      case 'death': {
        const mine = e.killerId === me || e.victimId === me;
        const victim: Word = { text: name(e.victimId), color: color(e.victimId) };
        if (e.killerId >= 0 && e.killerId !== e.victimId) {
          line(mine, { text: name(e.killerId), color: color(e.killerId) }, { text: WEAPON_NAMES[e.weapon] ?? e.weapon, color: INKS.dim }, victim);
        } else line(mine, victim, { text: 'crashed', color: INKS.dim });
        if (e.killerId === me && e.victimId !== me) {
          this.hit = 0.35; this.killed = true;
          this.say(`Destroyed ${victim.text}`);
          sink.kill?.();
        }
        break;
      }
      case 'hit':
        if (e.attackerId === me && e.targetId !== me) {
          if (this.hit <= 0.15) { this.hit = 0.15; this.killed = false; }
          const d = Math.round(e.shield + e.hull);
          if (settings.damageNumbers && d > 0) float(`${d}`, e.pos, e.hull > 0 ? INKS.pith : INKS.shield, 0.6, 2, 1);
        }
        if (e.targetId === me) {
          this.hurt.push({ from, age: 0, life: 0.9 });
          if (this.hurt.length > 6) this.hurt.shift();
          sink.hurt?.(e.shield + e.hull);
        }
        break;
      case 'pickupTake':
        if (e.shipId === me) { float(`+${e.units}`, e.pos, INKS.orange, 0.9, 4, 1.6); sink.eat?.(e.units); }
        break;
      case 'tier':
        if (e.shipId === me) {
          this.say(e.gained ? `Tier ${[2, 4, 6, 8, 10][e.index] ?? 0}: ${e.name}` : `Power lost: ${e.name}`, e.gained ? INKS.orange : INKS.dim, 2.2);
          sink.tier?.(e.gained);
        }
        break;
      case 'phase':
        if (e.phase === 'inProgress') this.announce(MODE_INFO[this.mode].start, MODE_INFO[this.mode].rule);
        break;
      case 'wave': this.announce(`Wave ${e.wave}`, `${e.count} hostile${e.count === 1 ? '' : 's'} inbound`); break;
      case 'checkpoint':
        if (e.shipId === me) {
          if (e.index >= e.total) this.announce('Course complete', `All ${e.total} checkpoints`, 2.6);
          else this.say(`Checkpoint ${e.index}/${e.total}`, INKS.teal, 1.4);
        }
        break;
      case 'powerupSpawn': this.say(`${POWERUPS[e.kind].name} has spawned`, powerupCss(e.kind), 2.2); break;
      case 'powerupTake':
        if (e.shipId === me) { this.announce(POWERUPS[e.kind].name, POWERUPS[e.kind].blurb, 2.4); sink.tier?.(true); }
        else line(false, { text: name(e.shipId), color: color(e.shipId) }, { text: 'took', color: INKS.dim }, { text: POWERUPS[e.kind].name, color: powerupCss(e.kind) });
        break;
      case 'powerupEnd':
        if (e.shipId === me && e.reason === 'expire') this.say(`${POWERUPS[e.kind].name} wore off`, INKS.dim, 2);
        break;
      default: break;
    }
  }

  update(dt: number, match: MatchView, roster: RosterEntry[]): void {
    this.mode = match.mode;
    const keep = <T extends Timed>(list: T[]) => list.filter((x) => (x.age += dt) < x.life);
    this.notices = keep(this.notices); this.kills = keep(this.kills); this.floaters = keep(this.floaters); this.hurt = keep(this.hurt);
    if (this.banner && (this.banner.age += dt) >= this.banner.life) this.banner = null;
    this.hit = Math.max(0, this.hit - dt);

    if (match.phase === 'warmup') {
      const n = Math.ceil(match.timeLeft);
      if (n !== this.countdown && n > 0) { this.countdown = n; this.announce(`Warmup ${n}`, 'Weapons safe', 1.05); this.beep(n); }
    } else this.countdown = -1;
    if (match.phase !== this.phase) { if (match.phase === 'inProgress') this.matchPoint = false; this.phase = match.phase; }
    if (match.phase === 'inProgress' && !this.matchPoint) {
      const leader = roster.find((r) => r.kills === KILLS_TO_WIN - 1);
      if (leader) { this.matchPoint = true; this.announce('Match point', `${leader.name} needs one more`, 2.2); }
    }
  }
}

/** Fade for something that lives `life` seconds: quick in, slower out. */
export const fade = ({ age, life }: Timed): number => Math.min(1, age * 8, (life - age) * 3);
