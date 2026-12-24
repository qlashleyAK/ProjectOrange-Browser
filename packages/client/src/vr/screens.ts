import * as THREE from 'three';
import { arenaInfo, ARENAS, CLASS_LIST, CLASSES, todayChallenge, type ClassId, type RosterEntry } from '@orange/shared';
import { audio } from '../audio/audio';
import { isDaily, MODE_INFO, sortRows, type Hud, type HudFrame } from '../hud/hud';
import type { InputManager } from '../input/input';
import { saveSettings, settings } from '../settings';
import type { MainMenuActions, Menu, MenuAction, MenuState } from '../ui/menu';
import { facing, polar, pose } from './cockpit/kit';
import type { Hand, TouchPads } from './controls';
import { INKS as C, pilotInk } from './feed';
import type { Glyphs } from './glyphs';
import type { PartName } from './hands';
import { Ink } from './ink';
import { Peel } from './peel';
import { NIGHT_THEME, PEEL_THEME, Ui, type Nudge, type Pointer } from './ui';

export interface ScreenHost {
  menu: Menu;
  hud: Hud;
  input: InputManager;
  recenter: () => void;
  exit: () => void;
}

/** Boards hang this far from the eye: past the canopy, in front of everything outside it. */
const FAR = 1.4;
/** What the depth test takes the boards for: farther than any instrument, nearer than the world. */
const DEPTH = 1.32;
/** radius of the menu's orange, in the millimeters its board is laid out in */
const R = 600;

const spot = (azimuth: number, elevation: number, distance = FAR) => facing(polar(azimuth, elevation, distance));
/** the orange on the left with the choices, and what they are about on the right, as on the page */
const LEFT = spot(-14, 2.5, 1.55), RIGHT = spot(21.5, 3), MIDDLE = spot(0, 1.5);

/** Bare hands get a moment to pick the controllers up before anything is said about it, s. */
export const EMPTY_HANDED = 1.2;

const DAILY: Record<string, string> = { survival: 'Survival: outlast the waves', 'score-attack': 'Score Attack: 5 minutes, highest score', 'mine-run': 'Mine Run: fly the checkpoints' };

type Page = 'settings' | 'controls' | null;
type Rows = [label: string, draw: (x: number, y: number, w: number, h: number) => void][];

/** Everything the pilot can read or press outside the cockpit: the page's menus (ui/menu.ts), said again in 3D. */
export class Screens {
  readonly group = new THREE.Group();
  readonly ui: Ui;
  /** labels to hang on the controllers this frame */
  labels: ((hand: Hand) => Partial<Record<PartName, string>>) | null = null;
  /** said in front of the pilot while there is nothing else to look at */
  note: string | null = null;
  private ink: Ink;
  private peel = new Peel(DEPTH);
  private leaf = leaf();
  private page: Page = null;
  private kind: MenuState['kind'] | 'death' | 'post' = 'hidden';
  private stickWas = { x: 0, y: 0 };
  /** what was chosen, and from which menu, if it is more than this one's own business */
  private chosen: { on: MenuState['kind']; fn: () => void } | null = null;

  constructor(glyphs: Glyphs, private host: ScreenHost, private pads: TouchPads) {
    this.ink = new Ink(glyphs, 2400, { depth: DEPTH, name: 'menu' });
    this.ink.mesh.renderOrder = 31;
    this.ui = new Ui(this.ink);
    this.ui.onFocus = (hand) => { if (hand) pads.pulse(hand, 0.12, 12); };
    this.ui.onChoose = (hand) => { pads.pulse(hand, 0.45, 26); audio.play('click', { bus: 'ui' }); };
    this.leaf.renderOrder = 32;
    this.group.add(this.peel.mesh, this.ink.mesh, this.leaf);
    this.group.name = 'screens';
  }

  /** Do what was chosen. Between frames, because it can end the match, and what is left of the frame still needs its world. */
  act(): void {
    const { chosen } = this;
    this.chosen = null;
    // the server can take a match away in between, and its menu with it
    if (chosen?.on === this.host.menu.state.kind) chosen.fn();
  }

  private choose(fn: () => void): void { this.chosen = { on: this.host.menu.state.kind, fn }; }

  /** Both sticks were held in: open the menu, or back out of it. */
  toggle(openPause: () => void): void {
    const { state } = this.host.menu;
    if (this.page) this.page = null;
    else if (state.kind === 'pause') state.actions.resume();
    else if (state.kind === 'hidden') openPause();
  }

  /** The name of the page or screen that was last drawn, or null when it was none. */
  get showing(): string | null { return this.page ?? (this.kind !== 'hidden' ? this.kind : this.note ? 'loading' : null); }

  /** What is up right now, before drawing it: is there anything here for the lasers to point at? */
  open(f: HudFrame | null): boolean {
    const { kind } = this.host.menu.state;
    return kind !== 'hidden' || (!!f?.local && (!f.local.alive || f.match.phase === 'postMatch'));
  }

  update(dt: number, pointers: Pointer[], f: HudFrame | null): void {
    const { ink, ui, pads, host } = this;
    const { state } = host.menu;
    const L = f?.local;
    const kind = state.kind !== 'hidden' ? state.kind : L && f.match.phase === 'postMatch' ? 'post' : L && !L.alive ? 'death' : 'hidden';
    if (kind !== this.kind) { this.kind = kind; this.page = null; }
    if (L?.alive) host.hud.pickerOpen = false;

    this.labels = null;
    ink.begin();
    ui.begin(pointers, kind === 'hidden' ? null : this.nudge(), { left: pads.left.trigger > 0.4, right: pads.right.trigger > 0.4 });
    const fruit = kind === 'main' || kind === 'pause' || kind === 'message', idle = pads.away > EMPTY_HANDED;
    const grown = this.peel.update(dt, fruit, LEFT, R / 1000);
    this.leaf.visible = false;
    if (kind !== 'hidden') {
      // nobody can press anything without a controller
      ink.alpha = (fruit ? grown : 1) * (idle ? 0.2 : 1);
      if ((pads.left.pressed.upper || pads.right.pressed.upper) && this.page) this.page = null;
      if (kind === 'main') this.rightOfMain(state as MenuState & { kind: 'main' });
      if (kind === 'pause' && f) this.standings(f);
      if (this.page === 'settings') this.settings();
      else if (this.page === 'controls') this.controls();
      else if (state.kind === 'main') this.main(state.actions, state.room);
      else if (state.kind === 'pause') this.pause(state.actions);
      else if (state.kind === 'message') this.message(state.title, state.sub, state.actions);
      else if (kind === 'post') this.post(f!);
      else this.death(f!);
    } else if (this.note) {
      ink.alpha = 1;
      ui.on(MIDDLE, 0, 0).text(this.note, 0, 0, 52, '#fff3dc', { align: 'center' });
    }
    if (idle) {
      ink.alpha = 1;
      ui.on(fruit ? LEFT : MIDDLE, 0, 0).lift(20);
      ink.box(0, 0, 760, 128, '#180e09', { radius: 64, alpha: 0.95 });
      ink.text('Pick up your controllers', 0, -20, 58, '#fff3dc', { align: 'center' });
    }
    ink.end();
  }

  /** Thumbstick flicks and the lower face button, from either hand. */
  private nudge(): Nudge | null {
    const { left, right } = this.pads;
    const from = Math.hypot(left.x, left.y) > Math.hypot(right.x, right.y) ? left : right, hand: Hand = from === left ? 'left' : 'right';
    const step = (now: number, was: number) => (Math.abs(now) > 0.6 && Math.abs(was) < 0.45 ? Math.sign(now) : 0);
    const x = step(from.x, this.stickWas.x), y = -step(from.y, this.stickWas.y);
    this.stickWas = { x: from.x, y: from.y };
    const press: Hand | null = left.pressed.lower ? 'left' : right.pressed.lower ? 'right' : null;
    if (!x && !y && !press) return null;
    return { x: Math.abs(from.x) >= Math.abs(from.y) ? x : 0, y: Math.abs(from.x) >= Math.abs(from.y) ? 0 : y, press: !!press, hand: press ?? hand };
  }

  private orange(): Ink {
    this.ui.theme = PEEL_THEME;
    return this.ui.on(LEFT, R * 2, R * 2).lift(14);
  }

  private heading(title: string, y = 330, size = 118): void {
    const { ink } = this;
    ink.text(title, 4, y - 6, size, '#a83c00', { align: 'center', face: 'logo', max: 840 });
    ink.text(title, 0, y, size, '#fff3dc', { align: 'center', face: 'logo', max: 840 });
  }

  // ------------------------------------------------------------------ main menu
  private main(a: MainMenuActions, room: string | null): void {
    const { ui, host } = this, ink = this.orange();
    // the wordmark, leaf and all
    ink.text('Orange', 5, 262, 190, '#b34700', { align: 'center', face: 'logo' });
    ink.text('Orange', 0, 270, 190, '#fff3dc', { align: 'center', face: 'logo' });
    const w = ink.measure('Orange', 190, 'logo');
    ink.text('Project', -w / 2 + 186, 425, 50, PEEL_THEME.text);
    this.leaf.matrix.copy(LEFT).multiply(pose([(-w / 2 + 70) / 1000, 0.402, 0.02]));
    this.leaf.matrixWorldNeedsUpdate = true;
    this.leaf.visible = true;

    const map = arenaInfo(settings.arena).name;
    const items: [string, string, () => void][] = [];
    if (!a.offline) {
      if (room) items.push([`Join room ${room}`, 'Private match from your invite link', () => a.joinPrivate(room)]);
      items.push(['Quick Match', host.menu.regionText || 'Join the fullest public match', a.quickPlay]);
      items.push(['Daily challenge', DAILY[todayChallenge().mode] ?? '', a.daily]);
    }
    items.push(['Practice vs bots', `${map}, offline`, a.practice]);
    const h = items.length > 3 ? 94 : 116, gap = 12;
    items.forEach(([label, sub, fn], i) => {
      if (ui.button(label, 0, 178 - h / 2 + 18 - i * (h + gap), 700, h, { sub, primary: i === 0, align: 'left', size: items.length > 3 ? 42 : 48 })) this.choose(fn);
    });
    const y = -278;
    if (ui.button('Settings', -226, y, 210, 66, { size: 34, bare: true })) this.page = 'settings';
    if (ui.button('Controls', 0, y, 210, 66, { size: 34, bare: true })) this.page = 'controls';
    if (ui.button('Leave VR', 226, y, 210, 66, { size: 34, bare: true })) this.choose(host.exit);
  }

  /** The ship you are sitting in, the others, and where and against whom you would fly it. */
  private rightOfMain(state: MenuState & { kind: 'main' }): void {
    const { ui } = this;
    ui.theme = NIGHT_THEME;
    const ink = ui.on(RIGHT, 640, 800), c = CLASSES[settings.lastClass], x = -290;
    ink.text(c.name, x, 262, 128, '#fff3dc', { face: 'logo' });
    ink.text(c.archetype, x, 204, 38, '#fff3dc');
    ink.text(`${c.primary.name}, ${c.secondary.name}, ${c.ability.name}`, x, 164, 27, C.dim, { max: 580 });
    [['Speed', `${c.maxSpeed.fwd}`, 'm/s'], ['Hull', `${c.hull}`, ''], ['Shield', `${c.shield}`, '']].forEach(([label, value, unit], i) => {
      ink.text(label!, x + i * 180, 108, 26, C.dim);
      const w = ink.text(value!, x + i * 180, 52, 56, '#fff3dc');
      if (unit) ink.text(unit, x + i * 180 + w + 9, 52, 27, C.dim);
    });
    const ship = ui.choice(CLASS_LIST.map((s) => [s.id, s.name] as const), settings.lastClass, 0, -12, 580, 72, { id: 'ship-' });
    if (ship) { settings.lastClass = ship; saveSettings(); this.host.menu.refresh(); }
    ink.text('Arena', x, -92, 26, C.dim);
    const map = ui.choice(ARENAS.map((m) => [m.id, m.name] as const), settings.arena, 0, -136, 580, 58, { columns: 2, id: 'map-', size: 27 });
    if (map) { settings.arena = map; saveSettings(); state.actions.mapChanged(map); this.host.menu.refresh(); }
    ink.text('Practice bots', x, -258, 26, C.dim);
    const skill = ui.choice([['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']] as const, settings.botSkill, 0, -302, 580, 58, { id: 'bots-', size: 27 });
    if (skill) { settings.botSkill = skill; saveSettings(); this.host.menu.refresh(); }
  }

  // ------------------------------------------------------------------ in a match
  private pause(a: { resume: () => void; leave: () => void; online: boolean }): void {
    const { ui, host } = this, ink = this.orange();
    this.heading(a.online ? 'Menu' : 'Paused', 330, 140);
    if (a.online) ink.text('The match keeps running', 0, 268, 32, PEEL_THEME.dim, { align: 'center' });
    if (ui.button('Resume', 0, 166, 700, 116, { primary: true, size: 50 })) this.choose(a.resume);
    const pair = (i: number) => [i % 2 ? 179 : -179, 42 - Math.floor(i / 2) * 104] as const;
    const items: [string, () => void][] = [
      ['Recenter seat', host.recenter], ['Settings', () => { this.page = 'settings'; }],
      ['Controls', () => { this.page = 'controls'; }], ['Leave VR', host.exit],
    ];
    items.forEach(([label, fn], i) => { const [x, y] = pair(i); if (ui.button(label, x, y, 342, 90, { size: 36 })) this.choose(fn); });
    if (ui.button('Leave match', 0, -170, 342, 84, { size: 36, bare: true })) this.choose(a.leave);
  }

  private message(title: string, sub: string, actions: MenuAction[]): void {
    const { ui } = this, ink = this.orange();
    this.heading(title, 190, 112);
    ink.paragraph(sub, 0, 108, 38, 780, PEEL_THEME.text, { align: 'center' });
    actions.forEach((x, i) => { if (ui.button(x.label, 0, -74 - i * 118, 560, 100, { primary: i === 0, size: 42 })) this.choose(x.fn); });
  }

  /** Who is winning, beside the pause menu. */
  private standings(f: HudFrame): void {
    this.ui.theme = NIGHT_THEME;
    const ink = this.ui.on(RIGHT, 700, 760);
    const rows = sortRows(f.roster, f.match.mode).slice(0, 8);
    const h = 150 + rows.length * 50, top = h / 2;
    ink.box(0, 0, 640, h, '#180e09', { radius: 34, alpha: 0.86 });
    ink.text(MODE_INFO[f.match.mode].name === 'FFA' ? 'Standings' : MODE_INFO[f.match.mode].name, -286, top - 66, 46, '#fff3dc');
    this.table(ink, rows, f, 0, top - 104, 572, 50);
  }

  private table(ink: Ink, rows: RosterEntry[], f: HudFrame, x: number, y: number, w: number, h: number): void {
    const daily = isDaily(f.match.mode), left = x - w / 2, columns: [string, (r: RosterEntry) => string][] = [
      ['K', (r) => `${r.kills}`], ['D', (r) => `${r.deaths}`], ['A', (r) => `${r.assists}`],
    ];
    if (daily) columns.unshift(['Score', (r) => `${r.score}`]);
    const right = (i: number) => x + w / 2 - 12 - (columns.length - 1 - i) * 78;
    ink.text('Pilot', left + 14, y, 23, C.dim);
    columns.forEach(([name], i) => ink.text(name, right(i), y, 23, C.dim, { align: 'right' }));
    rows.forEach((r, i) => {
      const at = y - (i + 1) * h;
      if (r.id === f.local?.shipId) ink.box(x, at + h * 0.18, w, h * 0.9, '#fff3dc', { radius: 10, alpha: 0.13 });
      const n = ink.text(r.name, left + 14, at, h * 0.62, pilotInk(r.accent), { max: 240 });
      ink.text(`${CLASSES[r.classId].name}${r.isBot ? ', bot' : ''}`, left + 24 + n, at, h * 0.42, C.dim);
      columns.forEach(([, value], k) => ink.text(value(r), right(k), at, h * 0.62, '#fff3dc', { align: 'right' }));
    });
  }

  private death(f: HudFrame): void {
    const { ui, host: { hud } } = this, L = f.local!;
    ui.theme = NIGHT_THEME;
    const ink = ui.on(MIDDLE, 900, 520);
    const killer = L.killerId >= 0 && L.killerId !== L.shipId ? f.roster.find((r) => r.id === L.killerId) : null;
    const out = f.match.mode === 'survival' && f.match.phase === 'inProgress';
    ink.box(0, 10, 800, 400, '#180e09', { radius: 44, alpha: 0.84 });
    const title = out ? (killer ? `Out! ${killer.name} got you` : 'Out!') : killer ? `Destroyed by ${killer.name}` : 'Destroyed';
    ink.text(title, 0, 124, 62, '#fff3dc', { align: 'center', max: 720 });
    const waiting = L.respawnIn > 0;
    const wait = out ? `You reached wave ${f.match.wave}. The run ends when the last pilot falls.`
      : `${waiting ? `Back in ${L.respawnIn.toFixed(1)} s` : hud.pickerOpen ? 'Ready when you are' : 'Launching…'}${hud.pickerOpen ? `, holding your spawn for ${Math.ceil(L.holdLeft)} s` : ''}`;
    ink.text(wait, 0, 66, 34, C.dim, { align: 'center', max: 720 });
    const pick = ui.choice(CLASS_LIST.map((c) => [c.id, c.name] as const), hud.selectedClass, 0, -10, 720, 76, { id: 'ship-' });
    if (pick) hud.pick(pick as ClassId);
    if (out) return;
    if (hud.pickerOpen) { if (ui.button(waiting ? `Launch in ${Math.ceil(L.respawnIn)}` : 'Launch', 0, -112, 420, 92, { primary: true, size: 44 })) hud.onLaunch(); }
    else ink.text('Pick a ship to change. That holds your spawn.', 0, -118, 29, C.dim, { align: 'center' });
  }

  private post(f: HudFrame): void {
    const { ui } = this, m = f.match;
    ui.theme = NIGHT_THEME;
    const rows = sortRows(f.roster, m.mode), winner = rows.find((r) => r.id === m.winnerId) ?? rows[0], mine = rows.find((r) => r.id === f.local?.shipId);
    const n = Math.min(8, rows.length), h = 330 + n * 46, top = h / 2 + 40;
    const ink = ui.on(MIDDLE, 1000, h);
    ink.box(0, 40, 900, h, '#180e09', { radius: 48, alpha: 0.9 });
    ink.text(winner ? `${winner.name} wins` : 'Match over', 0, top - 106, 92, '#fff3dc', { align: 'center', face: 'logo', max: 800 });
    ink.text(`Next match${m.nextArena ? ` on ${arenaInfo(m.nextArena).name}` : ''} in ${Math.ceil(m.timeLeft)} s`, 0, top - 156, 33, C.dim, { align: 'center' });
    this.table(ink, rows.slice(0, n), f, 0, top - 208, 780, 46);
    if (!mine) return;
    const accuracy = mine.shotsFired > 0 ? Math.round((mine.shotsHit / mine.shotsFired) * 100) : 0;
    const own = isDaily(m.mode) ? `Your ${MODE_INFO[m.mode].name} score: ${mine.score}` : `You: ${mine.damage} damage, ${accuracy}% accuracy, ${mine.oranges} oranges, peak power ${mine.peakPower}`;
    ink.text(own, 0, top - 208 - (n + 1) * 46 - 22, 30, '#ffb24a', { align: 'center', max: 780 });
  }

  // ------------------------------------------------------------------ pages of their own
  private settings(): void {
    const { ui, host: { input } } = this, ink = this.orange();
    this.heading('Settings', 372, 104);
    const flip = (key: 'assistDefault' | 'invertPitch' | 'vrHaptics' | 'reduceFlashing' | 'vrLeftHanded', no: string, yes: string) => (x: number, y: number, w: number, h: number) => {
      const v = ui.choice([['0', no], ['1', yes]] as const, settings[key] ? '1' : '0', x, y, w, h, { id: key, size: 30 });
      if (!v) return;
      settings[key] = v === '1';
      if (key === 'assistDefault') input.assist = settings[key];
      saveSettings();
    };
    const slide = (key: 'vrTurnSpeed' | 'masterVolume', min: number, max: number) => (x: number, y: number, w: number, h: number) => {
      const v = ui.slider(key, settings[key], min, max, x, y, w - h, h);
      if (v !== null) { settings[key] = v; saveSettings(); }
    };
    const rows: Rows = [
      ['Comfort', (x, y, w, h) => {
        const v = ui.choice([['off', 'Off'], ['light', 'Light'], ['strong', 'Strong']] as const, settings.vrComfort, x, y, w, h, { id: 'comfort-', size: 30 });
        if (v) { settings.vrComfort = v; saveSettings(); }
      }],
      ['Turn speed', slide('vrTurnSpeed', 0.4, 1.2)],
      ['Flight stick', flip('vrLeftHanded', 'Right hand', 'Left hand')],
      ['Pitch', flip('invertPitch', 'Normal', 'Inverted')],
      ['Flight assist', flip('assistDefault', 'Off', 'On')],
      ['Rumble', flip('vrHaptics', 'Off', 'On')],
      ['Flashes', flip('reduceFlashing', 'Full', 'Reduced')],
      ['Volume', slide('masterVolume', 0, 1)],
    ];
    rows.forEach(([label, draw], i) => {
      const y = 288 - i * 72;
      ink.text(label, -410, y - 12, 36, PEEL_THEME.text);
      draw(155, y, 500, 58);
    });
    this.back(-330);
  }

  private controls(): void {
    const ink = this.orange(), { vrLeftHanded } = settings;
    this.heading('Controls', 372, 104);
    const throttle: [string, string][] = [['Stick', 'Fly'], ['Stick click', 'Boost'], ['Trigger', 'Hold to lock, let go to fire'], ['Grip', 'Down'], ['Lower button', 'Roll left'], ['Upper button', 'Roll right']];
    const stick: [string, string][] = [['Stick', 'Turn'], ['Stick click', 'Repel'], ['Trigger', 'Guns'], ['Grip', 'Up'], ['Lower button', 'Dodge'], ['Upper button', 'Ability']];
    const column = (title: string, x: number, rows: [string, string][]) => {
      ink.text(title, x, 262, 40, '#fff3dc');
      rows.forEach(([key, does], i) => {
        ink.text(key, x, 200 - i * 66, 27, PEEL_THEME.dim);
        ink.text(does, x, 172 - i * 66, 34, PEEL_THEME.text, { max: 370 });
      });
    };
    column('Left hand', -410, vrLeftHanded ? stick : throttle);
    column('Right hand', 30, vrLeftHanded ? throttle : stick);
    ink.text('Both grips: brake.  Both sticks held in: this menu.', 0, -236, 30, PEEL_THEME.text, { align: 'center' });
    this.back(-318);
    this.labels = (hand) => ((hand === 'left') === vrLeftHanded
      ? { stick: 'Turn', trigger: 'Guns', squeeze: 'Up', lower: 'Dodge', upper: 'Ability' }
      : { stick: 'Fly, click to boost', trigger: 'Missiles', squeeze: 'Down', lower: 'Roll left', upper: 'Roll right' });
  }

  private back(y: number): void {
    if (this.ui.button('Back', 0, y, 300, 76, { primary: true, size: 38 })) this.page = null;
  }
}

/** The wordmark's leaf (the same outline as the page's), growing from the top of the O. */
function leaf(): THREE.Mesh {
  const s = new THREE.Shape();
  s.moveTo(3, -31); s.bezierCurveTo(5, -13, 24, -1, 57, -3); s.bezierCurveTo(55, -22, 32, -35, 9, -30); s.lineTo(4, -34); s.closePath();
  const vein = new THREE.Shape();
  vein.moveTo(7, -30); vein.bezierCurveTo(18, -19, 32, -11, 49, -7); vein.bezierCurveTo(32, -12.5, 18, -20.5, 8, -31); vein.closePath();
  const g = new THREE.ShapeGeometry([s, vein], 10);
  g.translate(-6, 32, 0);
  g.scale(0.00235, 0.00235, 1);
  const c = new Float32Array(g.getAttribute('position').count * 3), tint = new THREE.Color();
  // the vein is the second shape: its vertices come after the leaf's
  const body = new THREE.ShapeGeometry(s, 10).getAttribute('position').count;
  for (let i = 0; i < c.length / 3; i++) tint.set(i < body ? 0x2f7a2c : 0x8fd14f).toArray(c, i * 3);
  for (let i = body; i < c.length / 3; i++) g.getAttribute('position').setZ(i, 0.0015);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, transparent: true, side: THREE.DoubleSide }));
  m.matrixAutoUpdate = false;
  m.visible = false;
  m.frustumCulled = false;
  return m;
}
