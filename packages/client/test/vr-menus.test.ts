import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, arenaById, CLASS_LIST, initPhysics, KILLS_TO_WIN, neutralInput, type ClassId, type GameEvent, type RosterEntry } from '@orange/shared';
import type { HudFrame } from '../src/hud/hud';
import { OfflineSource } from '../src/modes/offline';
import { resetSettings, settings } from '../src/settings';
import type { MainMenuActions, MenuState } from '../src/ui/menu';
import { Cockpit } from '../src/vr/cockpit';
import { advance } from '../src/vr/cockpit/kit';
import { TouchPads, type Hand } from '../src/vr/controls';
import { Feed, pilotInk } from '../src/vr/feed';
import { Glyphs } from '../src/vr/glyphs';
import { Ink } from '../src/vr/ink';
import { Lamps } from '../src/vr/lamps';
import { Screens } from '../src/vr/screens';
import { Ui, type Nudge, type Pointer } from '../src/vr/ui';
import { Eye, stubCanvas } from './vr';

let glyphs: Glyphs;
beforeAll(async () => { await initPhysics(); stubCanvas(); glyphs = new Glyphs(); });
beforeEach(() => { resetSettings(); });
afterEach(() => { resetSettings(); });
afterAll(() => { vi.unstubAllGlobals(); });

describe('pointing and choosing', () => {
  /** Three buttons in a column and one far off to the side, a meter in front. Places in millimeters. */
  const PLACES: Record<string, [number, number]> = { top: [0, 100], middle: [0, 0], bottom: [0, -100], far: [700, 140] };
  const FRAME = new THREE.Matrix4().makeTranslation(0, 0, -1);

  class Board {
    ui = new Ui(new Ink(glyphs, 400));
    buzzes: (Hand | null)[] = [];
    at: Partial<Record<Hand, [number, number]>> = {};
    constructor() { this.ui.onFocus = (hand) => this.buzzes.push(hand); }
    /** One frame; returns what was chosen. `held` triggers click on the frame they are named in `click`. */
    frame({ click = null as Hand | null, nudge = null as Nudge | null, held = {} as Partial<Record<Hand, boolean>>, more = () => {} } = {}): string[] {
      const pointers = Object.entries(this.at).map(([hand, [x, y]]): Pointer => {
        const origin = new THREE.Vector3(hand === 'left' ? -0.2 : 0.2, -0.3, 0);
        return { hand: hand as Hand, origin, dir: new THREE.Vector3(x / 1000, y / 1000, -1).sub(origin).normalize(), click: click === hand };
      });
      this.ui.begin(pointers, nudge, held);
      this.ui.on(FRAME, 1600, 600);
      const chosen = Object.entries(PLACES).filter(([id, [x, y]]) => this.ui.button(id, x, y, 300, 80)).map(([id]) => id);
      more();
      return chosen;
    }
    push(x: number, y: number, hand: Hand = 'left') { return this.frame({ nudge: { x, y, press: false, hand } }); }
    press(hand: Hand) { return this.frame({ nudge: { x: 0, y: 0, press: true, hand } }); }
  }

  it('works with either laser', () => {
    const b = new Board();
    b.at = { left: PLACES.bottom, right: PLACES.top };
    expect(b.frame()).toEqual([]);
    expect(b.frame({ click: 'right' })).toEqual(['top']);
    expect(b.frame({ click: 'left' })).toEqual(['bottom']);
    b.at.left = [0, 250];
    expect(b.frame({ click: 'left' })).toEqual([]);
    // and shows where each one ends
    expect(b.ui.hits.right!.at.z).toBeCloseTo(-1);
    expect([b.ui.hits.right!.hot, b.ui.hits.left!.hot]).toEqual([true, false]);
  });

  it('ticks once when a laser comes to a button, not for as long as it stays', () => {
    const b = new Board();
    b.at = { left: PLACES.bottom, right: PLACES.top };
    for (let i = 0; i < 20; i++) b.frame();
    expect(b.buzzes.sort()).toEqual(['left', 'right']);
  });

  it('lets the stick walk away from resting lasers, until one of them moves on', () => {
    const b = new Board();
    b.at = { left: PLACES.top, right: PLACES.far };
    b.frame(); b.frame();
    b.push(0, -1); b.frame();
    expect(b.press('left')).toEqual(['middle']);
    b.push(0, -1); b.frame();
    expect(b.press('right')).toEqual(['bottom']);
    // there is nothing further down
    b.push(0, -1); b.frame();
    expect(b.press('left')).toEqual(['bottom']);
    b.at.left = PLACES.middle;
    b.frame(); b.frame();
    expect(b.press('left')).toEqual(['middle']);
  });

  it('does not jump to something off to the side that is only a little higher', () => {
    const b = new Board();
    b.at = { right: PLACES.middle };
    b.frame(); b.frame();
    b.push(0, 1); b.frame();
    expect(b.press('left')).toEqual(['top']);
    b.push(0, 1); b.frame();
    expect(b.press('left')).toEqual(['top']);
    b.push(1, 0); b.frame();
    expect(b.press('left')).toEqual(['far']);
  });

  it('means what its own hand points at by the lower button', () => {
    const b = new Board();
    b.at = { left: PLACES.top, right: PLACES.bottom };
    b.frame(); b.frame();
    expect(b.press('right')).toEqual(['bottom']);
    expect(b.press('left')).toEqual(['top']);
    // a hand that points at nothing speaks for the other
    b.at.left = [0, 280];
    b.frame(); b.frame();
    expect(b.press('left')).toEqual(['bottom']);
  });

  it('drags a slider past everything else, to its ends and no further', () => {
    const b = new Board(), seen: number[] = [];
    let value = 0.5;
    const more = () => { const v = b.ui.slider('volume', value, 0, 1, 0, -200, 400, 60); if (v !== null) { value = v; seen.push(v); } };
    b.at = { right: [0, -200] };
    b.frame({ more });
    b.frame({ click: 'right', held: { right: true }, more });
    expect(value).toBeCloseTo(0.5);
    const buzzes = b.buzzes.length;
    b.at.right = [100, 0];
    b.frame({ held: { right: true }, more });
    expect(value).toBeCloseTo(0.75);
    expect(b.buzzes.length).toBe(buzzes);
    expect(b.ui.hits.right!.hot).toBe(false);
    b.at.right = [390, -90];
    b.frame({ held: { right: true }, more });
    expect(value).toBe(1);
    // let go: the bar stays where it is
    const n = seen.length;
    b.at.right = [0, -200];
    b.frame({ more }); b.frame({ more });
    expect(seen.length).toBe(n);
  });
});

describe('lettering', () => {
  it('finds room for the names of pilots from anywhere, and says nothing once there is none', () => {
    const g = new Glyphs(), boxes: [number, number, number, number][] = [];
    for (let i = 0; i < 1500; i++) {
      const { u0, v0, u1, v1, w } = g.get(String.fromCharCode(0x4e00 + i), 'ui');
      if (w) boxes.push([u0, v0, u1, v1]);
    }
    expect(boxes.length).toBeGreaterThan(200); expect(boxes.length).toBeLessThan(1500);
    expect(boxes.flat().every((n) => n >= 0 && n <= 1)).toBe(true);
    const px = new Set<string>();
    for (const [u0, v0] of boxes) px.add(`${u0},${v0}`);
    expect(px.size).toBe(boxes.length);
  });

  it('squeezes and wraps text to the width it is given', () => {
    const ink = new Ink(glyphs, 200);
    ink.begin();
    const free = ink.text('Hollowdeep', 0, 0, 40, '#ffffff');
    expect(ink.text('Hollowdeep', 0, 0, 40, '#ffffff', { max: free / 2 })).toBeCloseTo(free / 2);
    const bottom = ink.paragraph('one two three four', 0, 100, 20, ink.measure('one two', 20) + 1, '#ffffff');
    // "one two", "three", "four"
    expect(bottom).toBeCloseTo(100 - 3 * 25);
    // more than it has room for is dropped, not written over the edge
    for (let i = 0; i < 50; i++) ink.text('more and more', 0, 0, 10, '#ffffff');
    ink.end();
    expect(ink.count).toBe(200);
    expect(ink.mesh.geometry.instanceCount).toBe(200);
  });
});

describe('the match in words', () => {
  const ME = 1, OTHER = 2, INK = /^#[0-9a-f]{6}$/;
  const roster = [{ id: ME, name: 'Navel', accent: 0, kills: 0 }, { id: OTHER, name: 'Clem', accent: 5, kills: 0 }] as RosterEntry[];
  const kill = { t: 'death', killerId: ME, victimId: OTHER, weapon: 'pulse' } as unknown as GameEvent;
  const hit = { t: 'hit', attackerId: ME, targetId: OTHER, shield: 12, hull: 3, pos: { x: 0, y: 0, z: 0 } } as unknown as GameEvent;
  const match = (more = {}) => ({ phase: 'inProgress', timeLeft: 100, mode: 'ffa', wave: 0, ...more }) as never;

  it('names who did what to whom', () => {
    const feed = new Feed(() => {}), killed = vi.fn(), hurt = vi.fn();
    feed.event(kill, ME, roster, null, { kill: killed });
    expect(feed.kills[0]).toMatchObject({ mine: true, words: [{ text: 'Navel' }, {}, { text: 'Clem' }] });
    expect(feed.notices[0]!.text).toBe('Destroyed Clem');
    expect(feed.killed).toBe(true);
    expect(killed).toHaveBeenCalledOnce();
    const from = new THREE.Vector3(0, 0, 5);
    feed.event({ ...hit, attackerId: OTHER, targetId: ME } as GameEvent, ME, roster, from, { hurt });
    expect(hurt).toHaveBeenCalledWith(15);
    expect(feed.hurt[0]!.from).toBe(from);
    // the pen only knows #rrggbb: anything else comes out black
    for (const w of feed.kills.flatMap((k) => k.words)) expect(w.color).toMatch(INK);
    for (let accent = -3; accent < 30; accent++) expect(pilotInk(accent)).toMatch(INK);
  });

  it('shows damage numbers only to those who want them', () => {
    const feed = new Feed(() => {});
    feed.event(hit, ME, roster, null, {});
    expect(feed.floaters.map((f) => f.text)).toEqual(['15']);
    settings.damageNumbers = false;
    feed.event(hit, ME, roster, null, {});
    expect(feed.floaters).toHaveLength(1);
    expect(feed.hit).toBeGreaterThan(0);
  });

  it('counts down once a second, says match point once, and lets everything fade', () => {
    const beeps: number[] = [], feed = new Feed((n) => beeps.push(n));
    for (let t = 2.95; t > 0; t -= 0.1) feed.update(0.1, match({ phase: 'warmup', timeLeft: t }), roster);
    expect(beeps).toEqual([3, 2, 1]);
    const nearly = [{ ...roster[0]!, kills: KILLS_TO_WIN - 1 }, roster[1]!], said: string[] = [];
    for (let i = 0; i < 60; i++) { feed.update(0.1, match(), nearly); said.push(feed.banner?.title ?? ''); }
    // up for a couple of seconds, then gone for good
    expect(said[0]).toBe('Match point');
    expect(said.lastIndexOf('Match point')).toBeLessThan(25);
    expect(feed.banner).toBeNull();
    feed.event(kill, ME, roster, null, {});
    for (let i = 0; i < 70; i++) feed.update(0.1, match(), roster);
    expect([feed.kills, feed.notices, feed.floaters, feed.hurt]).toEqual([[], [], [], []]);
  });
});

describe('the menus around the pilot', () => {
  const practice = vi.fn(), refresh = vi.fn(), resume = vi.fn();
  const main = (offline: boolean): MenuState => ({ kind: 'main', room: offline ? null : 'ABCDE', actions: { offline, practice, quickPlay() {}, daily() {}, joinPrivate() {}, mapChanged() {} } as unknown as MainMenuActions });
  const pause: MenuState = { kind: 'pause', actions: { resume, leave() {}, online: true } as never };

  function open() {
    const pads = new TouchPads(), menu = { state: main(false), regionText: 'Frankfurt, 24 ms', refresh }, hud = { selectedClass: 'dart' as ClassId, pickerOpen: true, pick: vi.fn(), onLaunch: vi.fn() };
    const screens = new Screens(glyphs, { menu, hud, input: { assist: true }, recenter() {}, exit() {} } as never, pads);
    return { screens, menu, hud, pads };
  }
  /** Half a match with seven bots in it, as the HUD is shown it. */
  function frameOf(): HudFrame {
    const source = new OfflineSource({ beginFrame() {}, sample: (tick) => neutralInput(tick, tick) }, 'Navel', 'dart', 'normal', arenaById('hollowdeep'), 7);
    for (let i = 0; i < 20; i++) source.update(1 / 60);
    const f = { dt: 0.02, match: source.match(), roster: source.roster(), local: source.local()! } as unknown as HudFrame;
    source.dispose();
    return f;
  }

  it('can be read from every seat: nothing in a cockpit stands in front of a word or a button', () => {
    const { screens, menu } = open(), f = frameOf(), seen = new Map<string, string>();
    const dead = { ...f, local: { ...f.local!, alive: false, killerId: f.roster[1]!.id, respawnIn: 2, holdLeft: 9 } }, over = { ...f, match: { ...f.match, phase: 'postMatch', winnerId: f.roster[2]!.id } } as HudFrame;
    expect(f.roster.length).toBe(8);
    const at = new THREE.Vector3(), way = new THREE.Vector3();
    /** Note every direction in which something is written or drawn on a screen. */
    const note = (name: string, state: MenuState, frame: HudFrame | null, page: string | null = null) => {
      menu.state = state;
      // twice: the first makes the kind of screen known, the orange needs a moment to grow, and pages open after that
      screens.update(1, [], frame);
      (screens as unknown as { page: string | null }).page = page;
      screens.update(1, [], frame);
      const { geometry } = screens.group.children.find((o) => o.name === 'menu') as THREE.Mesh<THREE.InstancedBufferGeometry>;
      expect(geometry.instanceCount, name).toBeGreaterThan(20);
      const [center, right, up] = ['iCenter', 'iX', 'iY'].map((n) => geometry.getAttribute(n));
      for (let i = 0; i < geometry.instanceCount; i++) for (const [x, y] of [[0, 0], [-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
        at.fromBufferAttribute(center!, i).addScaledVector(way.fromBufferAttribute(right!, i), x!).addScaledVector(way.fromBufferAttribute(up!, i), y!);
        const yaw = Math.round(Math.atan2(-at.x, -at.z) * 57.29578), pitch = Math.round(Math.asin(at.y / at.length()) * 57.29578);
        if (!seen.has(`${yaw},${pitch}`)) seen.set(`${yaw},${pitch}`, name);
      }
    };
    for (const page of [null, 'settings', 'controls']) note(`main ${page ?? ''}`, main(false), null, page);
    note('pause', pause, f);
    note('message', { kind: 'message', title: 'Disconnected', sub: 'The connection to the server was lost.', actions: [{ label: 'Reconnect', fn() {} }, { label: 'Back to menu', fn() {} }] }, null);
    note('death', { kind: 'hidden' }, dead);
    note('post-match', { kind: 'hidden' }, over);
    for (const { id } of CLASS_LIST) {
      const c = advance(Cockpit.build(id, glyphs, new Lamps()))!, eye = new Eye((c.group.children[0] as THREE.Mesh).geometry);
      const hidden = [...seen].filter(([way]) => { const [yaw, pitch] = way.split(',').map(Number); return eye.look(yaw!, pitch!) < 1.32; });
      expect(hidden, id).toEqual([]);
      c.dispose();
    }
  });

  it('start a match, change the ship, and go back', () => {
    const { screens, pads, hud, menu } = open();
    const spots = () => (screens.ui as unknown as { spots: { id: string; at: THREE.Vector3 }[] }).spots;
    const point = (id: string, click: boolean): Pointer[] => {
      const at = spots().find((s) => s.id === id)?.at;
      if (!at) throw new Error(`no ${id} among ${spots().map((s) => s.id).join(', ')}`);
      const origin = new THREE.Vector3(0.2, -0.3, -0.3);
      return [{ hand: 'right', origin, dir: at.clone().sub(origin).normalize(), click }];
    };
    screens.update(1, [], null);
    // everything there is to choose, once each
    expect(new Set(spots().map((s) => s.id)).size).toBe(spots().length);
    expect(spots().map((s) => s.id)).toEqual(expect.arrayContaining(['Quick Match', 'Practice vs bots', 'Settings', 'Leave VR', ...CLASS_LIST.map((c) => `ship-${c.id}`), ...ARENAS.map((a) => `map-${a.id}`)]));
    screens.update(0.02, point('ship-brute', true), null);
    expect(settings.lastClass).toBe('brute');
    screens.update(0.02, point('Practice vs bots', true), null);
    // not in the middle of a frame that is still being drawn
    expect(practice).not.toHaveBeenCalled();
    screens.act(); screens.act();
    expect(practice).toHaveBeenCalledOnce();
    // nor at all once something else has replaced the menu it was on
    screens.update(0.02, point('Practice vs bots', true), null);
    const { state } = menu;
    menu.state = { kind: 'message', title: 'Connection lost', sub: '', actions: [] };
    screens.act();
    menu.state = state;
    screens.act();
    expect(practice).toHaveBeenCalledOnce();
    screens.update(0.02, point('Settings', true), null);
    screens.update(0.02, [], null);
    screens.update(0.02, point('vrLeftHanded1', true), null);
    expect(settings.vrLeftHanded).toBe(true);
    pads.left.pressed.upper = true;
    screens.update(0.02, [], null);
    pads.left.pressed.upper = false;
    screens.update(0.02, [], null);
    expect(spots().some((s) => s.id === 'Practice vs bots')).toBe(true);
    // without a server there is only practice
    menu.state = main(true);
    screens.update(0.02, [], null);
    expect(spots().some((s) => s.id === 'Quick Match')).toBe(false);
    // dead: another ship, and off again
    menu.state = { kind: 'hidden' };
    const f = frameOf(), dead = { ...f, local: { ...f.local!, alive: false, respawnIn: 0, holdLeft: 5 } };
    expect(screens.open(f)).toBe(false); expect(screens.open(dead)).toBe(true);
    screens.update(0.02, [], dead);
    screens.update(0.02, point('ship-scythe', true), dead);
    expect(hud.pick).toHaveBeenCalledWith('scythe');
    screens.update(0.02, point('Launch', true), dead);
    expect(hud.onLaunch).toHaveBeenCalledOnce();
  });

  it('come and go with both sticks held in', () => {
    const { screens, menu } = open(), openPause = vi.fn();
    menu.state = { kind: 'hidden' };
    screens.toggle(openPause);
    expect(openPause).toHaveBeenCalledOnce();
    menu.state = pause;
    screens.toggle(openPause);
    expect(resume).toHaveBeenCalledOnce();
  });
});
