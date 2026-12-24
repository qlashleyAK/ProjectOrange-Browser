import * as THREE from 'three';
import { CLASS_LIST, type ClassId, type GameEvent, type RosterEntry, type ShipClassDef } from '@orange/shared';
import type { ArenaView } from '../arena/arenaMesh';
import type { Hud, HudFrame } from '../hud/hud';
import type { InputManager } from '../input/input';
import type { Effects } from '../render/effects';
import type { Haze } from '../render/haze';
import type { LightRig } from '../render/lights';
import { HANGAR_LOOK } from '../render/looks';
import type { Renderer } from '../render/renderer';
import type { ShipRenderer } from '../render/ships';
import { settings } from '../settings';
import type { Menu } from '../ui/menu';
import type { ViewSource } from '../view';
import { Cockpit } from './cockpit';
import { advance, type Work } from './cockpit/kit';
import { cockpitMaterial } from './cockpit/material';
import { TouchPads } from './controls';
import { Feed } from './feed';
import { Glyphs } from './glyphs';
import { installXrGrade, xrExposure } from './grade';
import { Hands } from './hands';
import { Hull } from './hull';
import { Instruments } from './instruments';
import { Lamps } from './lamps';
import { Lite } from './lite';
import { Pace } from './pace';
import { EMPTY_HANDED, Screens } from './screens';
import { Seat } from './seat';
import { Shade } from './shade';
import { Sight } from './sight';
import { Space } from './space';
import { Warmup } from './warmup';

/** What the cockpit needs from the game around it (main.ts). */
export interface VrHost {
  renderer: Renderer;
  effects: Effects;
  lights: LightRig;
  ships: ShipRenderer;
  haze: Haze;
  /** the lamp in the live power-up */
  prize: THREE.PointLight;
  input: InputManager;
  hud: Hud;
  menu: Menu;
  arenaView: () => ArenaView;
  source: () => ViewSource | null;
  openPause: () => void;
  /** the game is about to be shown on something else, or is back on the page */
  displayChanged: () => void;
}

/** What each ship wears in the menu, as in the page's hangar. */
const LOBBY_ACCENT: Record<ClassId, number> = { dart: 4, mule: 0, scythe: 3, brute: 8 };
/** Frames a second to ask of the headset. More would be smoother, but late frames hurt more than that helps. */
const RATE = 72;
/** Light in the cockpit when the ship is hit, and when it gains a power tier. */
const HIT = 0xff2338, TIER = 0xff8a20;
/** A jump farther than this between two frames is a new life, not flying. */
const TELEPORT = 25;

const eye = new THREE.Vector3(), nose = new THREE.Vector3(), turned = new THREE.Quaternion(), roll = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);

/** The game from inside the ship: owns the headset session, the seat, and everything drawn around the pilot. */
export class VrMode {
  readonly pads = new TouchPads();
  readonly seat = new Seat();
  private session: XRSession | null = null;
  private glyphs = new Glyphs();
  private feed: Feed;
  private instruments = new Instruments(this.glyphs);
  private sight = new Sight(this.glyphs);
  private shade = new Shade();
  private screens: Screens;
  private lamps = new Lamps();
  private skin = cockpitMaterial(this.lamps);
  private hands = new Hands(this.glyphs, this.skin);
  private space: Space | null = null;
  private lite = new Lite(this.lamps);
  private warm: Warmup;
  private pace = new Pace();
  /** the map whose shaders have been asked for, and one ship of each side to go with it */
  private ready: ArenaView | null = null;
  private samples: ReturnType<ShipRenderer['sample']>[] = [];

  private cockpits = new Map<ClassId, Cockpit>();
  private works = new Map<ClassId, Work<Cockpit>>();
  private cockpit: Cockpit | null = null;
  private hull: { of: string; model: Hull } | null = null;

  private dt = 0;
  private time = 0;
  /** in a live ship, as of the last frame */
  private flying = false;
  /** showing the menu's scene, as of the last frame */
  private lobbied = false;
  /** the ship's attitude last frame, and how much roll has been kept from the pilot since */
  private was = new THREE.Quaternion();
  private spin = 0;
  /** how fast the view is turning, rad/s */
  private turning = 0;
  /** light thrown across the cockpit by whatever just happened to the ship */
  private wash = new THREE.Color(0);

  constructor(private host: VrHost) {
    installXrGrade();
    this.warm = new Warmup(host.renderer.renderer);
    this.feed = new Feed((n) => host.hud.onCountdown(n));
    this.screens = new Screens(this.glyphs, { menu: host.menu, hud: host.hud, input: host.input, recenter: this.seat.recenter, exit: () => this.exit() }, this.pads);
    this.seat.rig.add(this.sight.group, this.shade.mesh, this.screens.group, this.hands.group);
    host.renderer.renderer.xr.addEventListener('sessionend', () => this.leave());
    this.prepare();
  }

  get presenting(): boolean { return !!this.session && this.host.renderer.presenting; }

  /** What the pilot has in front of them: the name of a screen, or null while there is nothing between them and the glass. */
  get screen(): string | null { return this.screens.showing; }

  /** Where something on that screen is, by its label, in the space the headset tracks. For repro/repro.ts, which has to point at it. */
  find(label: string): THREE.Vector3 | null {
    const at = this.screens.ui.find(label), { rig, room } = this.seat;
    return at && room.worldToLocal(rig.localToWorld(at.clone()));
  }

  /** Open the headset. Rejects if the browser or the pilot says no; the page is untouched in that case. */
  async enter(): Promise<void> {
    const { renderer, input } = this.host;
    const session = await navigator.xr!.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'layers'] });
    const { xr } = renderer.renderer;
    try {
      xr.enabled = true;
      xr.cameraAutoUpdate = false;
      xr.setReferenceSpaceType('local');
      await xr.setSession(session);
    } catch (e) {
      xr.enabled = false;
      void session.end().catch(() => { /* already over */ });
      throw e;
    }
    this.session = session;
    session.addEventListener('visibilitychange', () => this.visibility());
    if (session.supportedFrameRates?.includes(RATE)) void session.updateTargetFrameRate(RATE).catch(() => { /* it keeps its own */ });
    xr.setFoveation(this.pace.now.foveation);
    this.seat.attach(xr);
    this.flying = this.lobbied = false;
    input.releaseLock();
    input.headset = this.pads;
    renderer.renderer.toneMapping = THREE.CustomToneMapping;
    this.host.displayChanged();
    document.body.classList.add('in-vr');
  }

  exit(): void { void this.session?.end().catch(() => { /* already over */ }); }

  private leave(): void {
    const { renderer, input, effects } = this.host;
    this.session = null;
    document.body.classList.remove('in-vr');
    this.seat.detach();
    this.seat.rig.removeFromParent();
    this.lite.undress();
    effects.viewHeight = null;
    input.headset = null;
    this.pads.release();
    renderer.renderer.xr.enabled = false;
    renderer.renderer.toneMapping = THREE.NoToneMapping;
    renderer.resize();
    this.host.displayChanged();
    // put them back at the desk with the game waiting, not flying blind
    if (this.host.source() && !this.host.menu.isOpen) this.host.openPause();
  }

  /** The headset came off, or its own menu is up: the pilot isn't flying. */
  private visibility(): void {
    if (this.session?.visibilityState === 'visible') return;
    this.pads.release();
    this.wait();
  }

  /** Nobody is at the controls: a match that can stop, stops. */
  private wait(): void {
    const { source, menu, openPause } = this.host, src = source();
    if (src && !src.online && !menu.isOpen) openPause();
  }

  // ------------------------------------------------------------------ cockpits
  /** Build the cockpits, and the space the first one hangs in, while nobody is looking: climbing in shouldn't take a wait. */
  private prepare(): void {
    // a page that is never idle still has to get there in the end
    const idle = (fn: (left: number) => void) => ('requestIdleCallback' in window ? requestIdleCallback((d) => fn(d.timeRemaining()), { timeout: 100 }) : setTimeout(() => fn(6), 60));
    const step = (left: number) => {
      if (!this.presenting && !this.host.source()) {
        // what the pilot will see first, then the other ships
        if (!this.space && this.cockpits.has(settings.lastClass)) this.stage();
        else if (!this.space || this.warm.done) this.build(Math.max(12, left - 2));
        else {
          // these are for the headset, so they have to be compiled as if it were on
          const { renderer } = this.host.renderer, page = renderer.toneMapping;
          renderer.toneMapping = THREE.CustomToneMapping;
          this.warm.step(this.seat.camera);
          renderer.toneMapping = page;
        }
      }
      if (this.cockpits.size < CLASS_LIST.length || !this.warm.done) idle(step);
    };
    idle(step);
  }

  /** Set up the menu's scene, with the chosen ship in it. */
  private stage(): THREE.Scene {
    const { scene } = this.space = new Space();
    scene.add(this.seat.rig);
    this.board(settings.lastClass, LOBBY_ACCENT[settings.lastClass]);
    this.lite.ship(this.hull!.model.model);
    this.warm.add(scene, scene, this.sight.group, this.shade.mesh);
    return scene;
  }

  /** Ask for every shader this map and what happens on it will need. */
  private load(view: ArenaView): void {
    const { host: { renderer: { scene }, effects, lights, ships }, warm, lite } = this;
    this.ready = view;
    lite.arena(view, lights);
    warm.add(this.seat.rig, scene);
    if (!this.samples.length) {
      effects.prime();
      warm.add(effects.group, scene);
      effects.clear();
      this.samples = [ships.sample('dart'), ships.sample('scythe')];
      for (const { root, model } of this.samples) { lite.ship(model); warm.add(root, scene); }
    }
    warm.add(scene, scene);
  }

  /** The current map can't be drawn yet without stopping to compile it: keep the pilot in the menu's scene. */
  get loading(): boolean { return this.ready !== this.host.arenaView() || !this.warm.done; }

  /** Get on with the next unbuilt cockpit for this many milliseconds: the chosen ship's first. */
  private build(ms: number): void {
    const id = [settings.lastClass, ...CLASS_LIST.map((c) => c.id)].find((c) => !this.cockpits.has(c));
    if (id) this.construct(id, ms);
  }

  private construct(id: ClassId, ms = Infinity): Cockpit | null {
    let work = this.works.get(id);
    if (!work) this.works.set(id, work = Cockpit.build(id, this.glyphs, this.lamps));
    const c = advance(work, ms);
    if (c) { this.cockpits.set(id, c); this.works.delete(id); }
    return c;
  }

  /** Sit in this ship. */
  board(id: ClassId, accent: number): Cockpit {
    const c = this.cockpits.get(id) ?? this.construct(id)!;
    if (this.cockpit !== c) {
      this.cockpit?.group.removeFromParent();
      this.seat.rig.add(c.group);
      this.cockpit = c;
      this.instruments.mount(c);
    }
    c.paint(accent);
    if (this.hull?.of !== `${id} ${accent}`) {
      this.hull?.model.dispose();
      this.hull = { of: `${id} ${accent}`, model: new Hull(id, accent, c.layout.hollow) };
      this.seat.rig.add(this.hull.model.group);
    }
    return c;
  }

  // ------------------------------------------------------------------ per frame
  /** First thing in a frame: hands, and what they chose in the last one. That can start or end a match, or take the headset off. */
  begin(dt: number): void {
    const { session } = this;
    if (!session) return;
    this.dt = dt;
    this.time += dt;
    const { xr } = this.host.renderer.renderer, awake = session.visibilityState === 'visible';
    this.pads.update(dt, session.inputSources, awake);
    if (awake && this.pace.frame(dt, 1 / (session.frameRate ?? RATE))) xr.setFoveation(this.pace.now.foveation);
    const space = xr.getReferenceSpace();
    for (const view of (space && xr.getFrame()?.getViewerPose(space)?.views) ?? []) view.requestViewportScale?.(this.pace.now.scale);
    if (this.pads.menu) this.screens.toggle(this.host.openPause);
    this.screens.act();
    if (this.flying && this.pads.away > EMPTY_HANDED) this.wait();
  }

  /** No match running, or none that can be shown yet: the cockpit hangs in space with the menu open. */
  lobby(): void {
    const scene = this.space?.scene ?? this.stage(), waiting = this.host.source();
    if (this.seat.rig.parent !== scene || !this.lobbied) { scene.add(this.seat.rig); this.instruments.boot(); this.feed.reset(); }
    this.lobbied = true;
    this.flying = false;
    this.spin = this.pads.spin = this.turning = 0;
    const id = settings.lastClass, c = this.board(id, LOBBY_ACCENT[id]);
    this.instruments.idle(this.dt, id);
    this.sight.hide();
    this.seat.place(eye.set(0, 0, 0), turned.identity());
    this.look();
    this.space!.update(this.dt, this.host.renderer.camera);
    this.screens.note = waiting && `Getting ${waiting.arena.blueprint.name} ready`;
    this.menus(null);
    this.finish(c, 0);
    this.render(scene);
    // the rest is for later, and goes faster once the pilot is waiting for it
    this.build(2);
    const view = this.host.arenaView();
    if (this.ready !== view) this.load(view);
    this.warm.step(this.seat.camera, waiting ? 4 : 1);
  }

  /** Strap the seat to the ship at this pose. */
  fly(pos: THREE.Vector3, rot: THREE.Quaternion, def: ShipClassDef, accent: number): void {
    const { seat: { rig }, dt, was } = this, { scene } = this.host.renderer;
    if (rig.parent !== scene) { scene.add(rig); this.flying = false; }
    this.lobbied = false;
    this.board(def.id, accent);
    eye.set(def.cockpit.x, def.cockpit.y, def.cockpit.z).applyQuaternion(rot).add(pos);
    if (!this.flying || eye.distanceTo(rig.position) > TELEPORT) {
      this.flying = true;
      this.instruments.boot();
      this.shade.close();
      this.spin = this.turning = 0;
      was.copy(rot);
      rig.quaternion.copy(rot);
    }
    // a dodge rolls the ship right round in half a second, about the pilot's own line of sight. It ends where it
    // began, so leaving it out loses nothing but the lunch
    const step = turned.copy(was).invert().multiply(rot), twist = wrap(2 * Math.atan2(step.z, step.w));
    if (settings.vrComfort === 'off') this.spin = 0;
    else if (Math.abs(twist) > def.maxRate.roll * 1.35 * Math.max(dt, 1e-3)) this.spin = wrap(this.spin + twist);
    else this.spin *= Math.exp(-dt * 4);
    was.copy(rot);
    this.pads.spin = this.spin;
    turned.copy(rot).multiply(roll.setFromAxisAngle(Z, -this.spin));
    if (dt > 0) this.turning += (rig.quaternion.angleTo(turned) / dt - this.turning) * (1 - Math.exp(-dt * 14));
    this.seat.place(eye, turned);
  }

  look(): void {
    const { renderer } = this.host;
    const { xr } = renderer.renderer;
    this.seat.track(xr);
    this.seat.copyTo(renderer.camera);
    this.host.effects.viewHeight = xr.getCamera().cameras[0]?.viewport?.w || null;
  }

  event(e: GameEvent, me: number, roster: RosterEntry[], attacker: THREE.Vector3 | null): void {
    // remember which way it came from as the ship sees it, not where it was: the ship will have turned by the next frame
    const from = attacker ? this.seat.rig.worldToLocal(attacker.clone()) : null;
    const { pads } = this;
    this.feed.event(e, me, roster, from, {
      hurt: (amount) => { this.instruments.hurt(amount); pads.pulse('both', 0.25 + amount / 60, 70); this.light(HIT, 0.25 + amount / 50); },
      kill: () => pads.pulse('both', 0.6, 120),
      eat: () => { this.instruments.dial.bump(0.7); pads.pulse(pads.throttleHand, 0.35, 60); },
      tier: (gained) => { if (gained) { this.instruments.dial.bump(1.4); this.light(TIER, 0.9); } },
    });
    // what a hand on the controls would feel
    if (e.t === 'shot' && e.ownerId === me) pads.pulse(pads.stickHand, 0.16, 14);
    else if (e.t === 'missileSpawn' && e.ownerId === me) pads.pulse(pads.throttleHand, 0.55, 70);
    else if (e.t === 'dodge' && e.shipId === me) pads.pulse(pads.stickHand, 0.4, 60);
    else if (e.t === 'scrape' && e.shipId === me) pads.pulse('both', Math.min(0.8, 0.25 + e.force / 4e6), 50);
  }

  hud(f: HudFrame): void {
    const L = f.local, { cockpit, pads } = this;
    this.screens.note = null;
    this.feed.update(f.dt, f.match, f.roster);
    if (!cockpit || !L) return;
    const over = f.match.phase === 'postMatch', menu = this.menus(f);
    if (L.alive) {
      const stick = pads[pads.stickHand], throttle = pads[pads.throttleHand];
      if (menu) cockpit.handle(f.dt, 0, 0, 0, 0);
      else cockpit.handle(f.dt, stick.x, -stick.y, -throttle.y, throttle.x);
      this.instruments.fly(f.dt, f, L, this.feed, menu ? { x: 0, y: 0 } : { x: stick.x, y: -stick.y });
      const world = this.host.source()?.world;
      if (world && !menu) this.sight.update(f, L, this.feed, this.seat.rig, world);
      else this.sight.hide();
    } else {
      this.flying = false;
      this.turning = 0;
      this.instruments.dark(f.dt);
      this.sight.hide();
    }
    this.finish(cockpit, over ? 0.6 : !L.alive ? 0.3 : menu ? 0.5 : 0);
  }

  /** Menus, the hands that work them, and whether any of it is up. */
  private menus(f: HudFrame | null): boolean {
    const { screens, hands, pads, seat } = this, open = screens.open(f);
    hands.update(this.host.renderer.renderer.xr, seat, pads, open);
    screens.update(this.dt, hands.pointers, f);
    hands.draw(screens.ui, seat, screens.labels);
    // a button that worked the menu must not also fire the guns when it closes
    if (open) pads.release();
    return open;
  }

  private light(color: number, amount: number): void {
    this.wash.add(new THREE.Color(color).multiplyScalar(Math.min(1, amount) * (settings.reduceFlashing ? 0.35 : 1)));
  }

  /** What the instruments throw on the cockpit around them, and how much of the world gets through the glass. */
  private finish({ uniforms: u, layout: { trade } }: Cockpit, dim: number): void {
    const { power, dial } = this.instruments;
    u.uPower.value = 0.08 + 0.92 * power;
    u.uPanel.value.set(trade.cut ? 0xff4a6e : 0x9fd4ff).multiplyScalar(0.22 * power);
    u.uDial.value.set(0xff7a18).multiplyScalar(1.1 * dial.glow);
    u.uFlash.value.copy(this.wash);
    this.wash.multiplyScalar(Math.exp(-this.dt * 5));
    this.hull?.model.update(this.time);
    this.cockpit?.swing(this.dt, this.seat.rig);
    this.shade.update(this.dt, this.turning, dim, nose.set(0, 0, -1).applyQuaternion(this.seat.rig.quaternion));
  }

  render(scene: THREE.Scene = this.host.renderer.scene): void {
    const { host: { renderer, lights, ships, haze, prize, arenaView }, lite, lamps, space } = this, { fog, background } = scene, { position } = renderer.camera;
    const playing = scene === renderer.scene;
    renderer.renderer.toneMappingExposure = xrExposure(playing ? renderer.look : HANGAR_LOOK);
    if (this.hull) lite.ship(this.hull.model.model);
    if (playing) {
      // maps change between matches, so check every frame that this one is dressed
      lite.arena(arenaView(), lights);
      for (const m of ships.models()) lite.ship(m);
      lite.update(renderer.look, haze.fog, prize, position);
      scene.fog = lite.fog;
      scene.background = lite.background;
    } else if (space) {
      lamps.begin(HANGAR_LOOK, space.hemi);
      for (const l of space.suns) lamps.sun(l);
      lamps.end(position);
    }
    renderer.renderXr(scene, this.seat.camera);
    scene.fog = fog;
    scene.background = background;
  }
}

/** The same angle, between half a turn left and half a turn right. */
function wrap(a: number): number { return a - Math.PI * 2 * Math.round(a / (Math.PI * 2)); }
