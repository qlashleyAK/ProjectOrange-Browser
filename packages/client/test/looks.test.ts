import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, arenaById, PRIMARY_TABLE, type ArenaData } from '@orange/shared';
import { Effects } from '../src/render/effects';
import { Haze } from '../src/render/haze';
import { HANGAR_LOOK, LOOKS, lookFor } from '../src/render/looks';
import { ProjectileRenderer } from '../src/render/projectiles';
import { menuLayout } from '../src/ui/layout';
import type { ProjView } from '../src/view';

const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000);

beforeEach(() => {
  const context = {
    fillRect() {}, putImageData() {},
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  vi.stubGlobal('window', { innerHeight: 720, devicePixelRatio: 1 });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('looks', () => {
  it('covers every arena and falls back for an unknown one', () => {
    for (const a of ARENAS) expect(LOOKS[a.id], a.id).toBeDefined();
    expect(lookFor('nowhere')).toBeDefined();
  });

  it('keeps every ambient color out of the reserved orange band', () => {
    const hsl = { h: 0, s: 0, l: 0 };
    for (const look of [...Object.values(LOOKS), HANGAR_LOOK]) {
      for (const hex of [look.env.zenith, look.env.horizon, look.env.ground, look.env.key, look.env.rim, look.haze.color, look.hemi.sky, look.hemi.ground]) {
        new THREE.Color(hex).getHSL(hsl, THREE.SRGBColorSpace);
        const deg = hsl.h * 360;
        expect(hsl.s > 0.12 && deg >= 10 && deg <= 50, `#${hex.toString(16)}`).toBe(false);
      }
    }
  });

  it('eases the air and the ambient light toward the room you are in', () => {
    const scene = new THREE.Scene();
    const haze = new Haze(scene);
    const def = arenaById('hollowdeep');
    haze.setArena({ blueprint: def.blueprint } as unknown as ArenaData, lookFor('hollowdeep'), undefined);
    const hemi = new THREE.HemisphereLight(0xffffff, 0, 1);
    const settle = (room: string) => { for (let i = 0; i < 240; i++) haze.update(room, 1 / 60, hemi); return haze.fog.color.clone(); };
    const foundry = settle('foundry');
    const dock = settle('dock');
    expect(foundry.r / foundry.b).toBeGreaterThan(dock.r / dock.b);
    // a tunnel has no color of its own: the air holds
    expect(settle('some-tunnel').getHex()).toBe(dock.getHex());
    expect(hemi.color.b).toBeGreaterThan(hemi.color.r);
  });
});

describe('effects', () => {
  it('opens a slice that rides along, hides with a hidden ship and is reused', () => {
    const fx = new Effects(new THREE.Scene());
    const ship = new THREE.Object3D();
    const before = fx.group.children.length;
    fx.slice(ship.position, 3, 10, 0.5, 1, { follow: ship });
    const card = fx.group.children[before] as THREE.Mesh;
    ship.position.set(5, 6, 7);
    fx.update(0.1, camera);
    expect(card.position.toArray()).toEqual([5, 6, 7]);
    expect(card.visible).toBe(true);
    ship.visible = false;
    fx.update(0.1, camera);
    expect(card.visible).toBe(false);
    for (let i = 0; i < 10; i++) fx.update(0.1, camera);
    expect(fx.group.children.length).toBe(before);
    fx.glare(ship.position, 0xffffff, 10, 0.3);
    expect(fx.group.children[before]).not.toBe(card);
    fx.slice(ship.position, 1, 2, 0.3);
    expect(fx.group.children[before + 1]).toBe(card);
  });
});

describe('tracers', () => {
  it('draws one streak per round, head at the round and tail behind it, within its buffer', () => {
    const scene = new THREE.Scene();
    const tracers = new ProjectileRenderer(scene);
    const mesh = scene.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>;
    const round = (id: number) => ({ id, pos: { x: id, y: 0, z: 0 }, vel: { x: 0, y: 0, z: -400 }, age: 1, weapon: PRIMARY_TABLE[0]! }) as unknown as ProjView;
    tracers.update([round(1), round(2)]);
    expect(mesh.geometry.instanceCount).toBe(2);
    expect(mesh.geometry.getAttribute('aHead').getX(1)).toBe(2);
    expect(mesh.geometry.getAttribute('aTail').getZ(1)).toBeCloseTo(12);
    tracers.update(Array.from({ length: 900 }, (_, i) => round(i)));
    expect(mesh.geometry.instanceCount).toBe(600);
    tracers.update([]);
    expect(mesh.visible).toBe(false);
  });
});

describe('menu layout', () => {
  for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1080], [1024, 768], [863, 360], [412, 839]] as const) {
    it(`keeps the column on the peel at ${w}×${h}`, () => {
      const l = menuLayout('main', w, h);
      const right = l.pad + l.column;
      expect(right).toBeLessThan(w);
      // the column's corners at mid-height sit inside the orange
      expect(Math.hypot(right - l.orb.x, h * 0.6 - l.orb.y)).toBeLessThan(l.orb.r);
    });
  }
});
