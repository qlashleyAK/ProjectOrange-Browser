import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ARENAS, arenaById, CLASS_LIST, initPhysics, neutralInput, q4, v3 } from '@orange/shared';
import { buildArena } from '../src/arena/arenaMesh';
import { OfflineSource } from '../src/modes/offline';
import type { Effects } from '../src/render/effects';
import { Hangar } from '../src/render/hangar';
import { PickupRenderer } from '../src/render/projectiles';
import { ShipRenderer } from '../src/render/ships';
import { triangleCount } from '../src/ships/builders';
import { buildShip } from '../src/ships/models';
import type { ShipView } from '../src/view';

beforeAll(async () => { await initPhysics(); });
afterEach(() => { vi.unstubAllGlobals(); });

// Signs and pickup halos require a canvas. All geometry, transforms and
// simulation state below are built by the same modules as the live game.
function canvasStub() {
  const context = {
    fillRect() {}, fillText() {}, beginPath() {}, lineTo() {}, moveTo() {}, stroke() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
}

describe('fleet', () => {
  for (const def of CLASS_LIST) it(`${def.id} stays within the ship budget and keeps its flight anchors`, () => {
    const model = buildShip(def.id, 4);
    try {
      expect(triangleCount(model.group)).toBeLessThan(6000);
      expect(model.meshes.length + Number(!!model.eye)).toBeLessThanOrEqual(6);
      expect(model.engines.length).toBeGreaterThanOrEqual(2);
      expect(model.muzzles.map((m) => m.position.toArray())).toEqual(def.muzzles.map((m) => [m.x, m.y, m.z]));
      for (const mesh of model.meshes) {
        const pos = mesh.geometry.getAttribute('position');
        expect(pos.count).toBeGreaterThan(0);
        expect(pos.array.every(Number.isFinite)).toBe(true);
        expect(mesh.geometry.getAttribute('normal').count).toBe(pos.count);
      }
      model.animate(3);
      expect(model.mats.hull.userData.uniforms.uTime.value).toBe(3);
    } finally { model.dispose(); }
  });

  it('keeps a single preview model when cycling classes and releases the old geometry', () => {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 720);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const hangar = new Hangar(null);
    hangar.update('dart', 0, 0, 1);
    const geometry = (hangar.scene.getObjectByName('dart')!.children[0] as THREE.Mesh).geometry;
    const dispose = vi.fn();
    geometry.addEventListener('dispose', dispose);
    hangar.update('dart', 1, .6, 2);
    expect(dispose).not.toHaveBeenCalled();
    hangar.update('scythe', 0, 0, 3);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(hangar.scene.getObjectByName('dart')).toBeUndefined();
    expect(hangar.scene.getObjectByName('scythe')).toBeDefined();
  });
});

describe('arena presentation', () => {
  for (const map of ARENAS) it(`${map.name} supports practice, animation and teardown`, () => {
    canvasStub();
    const arena = arenaById(map.id);
    const view = buildArena(arena);
    const source = new OfflineSource({ beginFrame() {}, sample: (tick) => neutralInput(tick, tick) },
      'Pilot', 'scythe', 'normal', arena, 1);
    const fixture = view.group.getObjectByName(map.id === 'forest' ? 'glow-fronds' : 'lamp-scatter') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const disposed = vi.fn();
    try {
      source.update(1 / 30);
      expect(source.local()?.def.id).toBe('scythe');
      expect(source.ships()).toHaveLength(2);
      const place = view.updateVisibility(source.ships().find((s) => s.isLocal)!.pos);
      expect(place).toBeTruthy();
      expect(view.zones.get(place!)?.visible).toBe(true);
      expect(fixture.geometry.getAttribute('position').count).toBeGreaterThan(0);
      fixture.material.addEventListener('dispose', disposed);
      view.animate(4);
      if (map.id === 'forest') expect(fixture.material.uniforms.uTime.value).toBe(4);
      if (map.id === 'gyre') {
        const rotor = view.group.getObjectByName('mover:gyre-rotor')!;
        const rotation = rotor.quaternion.clone();
        view.animate(5);
        expect(rotation.equals(rotor.quaternion)).toBe(false);
      }
    } finally {
      source.dispose();
      view.dispose();
    }
    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it('keeps fruit, leaves and halo in sync during pickup expiry', () => {
    canvasStub();
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const pickups = new PickupRenderer(scene);
    const drop = { id: 0, pos: v3(), units: 1, drop: true, expireIn: 3, killerId: -1 };
    const counts = () => scene.children.map((o) => (o as THREE.InstancedMesh).count);
    pickups.update([drop], 0, camera);
    expect(counts()).toEqual([1, 1, 1]);
    pickups.update([drop], .25, camera);
    expect(counts()).toEqual([0, 0, 0]);
  });
});

it('cuts boost trails on cloak, first person, death, teleport, respawn and Low', () => {
  const scene = new THREE.Scene();
  const effects = { debrisEnabled: true } as Effects;
  const ships = new ShipRenderer(scene, effects);
  const ship: ShipView = {
    id: 1, name: 'Pilot', isBot: false, classId: 'dart', accent: 0, alive: true, gen: 1,
    pos: v3(), vel: v3(0, 0, -30), rot: q4(), hullFrac: 1, shieldFrac: 1, power: 0, tierIndex: 0,
    cloaked: false, shimmer: false, bulwark: false, overdrive: false, spawnProtected: false, safe: false,
    boosting: true, isLocal: true, powerup: null,
  };
  const frame = () => {
    ship.pos.z -= 1;
    ships.update([ship], 1 / 30, -ship.pos.z / 30);
    return scene.getObjectByName('boost-wake')!.visible;
  };
  const establish = () => {
    frame();
    expect(frame()).toBe(true);
  };
  for (const flag of ['cloaked', 'shimmer'] as const) {
    establish();
    ship[flag] = true;
    expect(frame()).toBe(false);
    ship[flag] = false;
  }
  establish();
  ships.hideLocal = true;
  expect(frame()).toBe(false);
  ships.hideLocal = false;
  establish();
  ship.alive = false;
  expect(frame()).toBe(false);
  ship.alive = true;
  establish();
  ship.pos.x += 80;
  expect(frame()).toBe(false);
  establish();
  ship.gen++;
  expect(frame()).toBe(false);
  establish();
  effects.debrisEnabled = false;
  expect(frame()).toBe(false);
  ships.update([], 0, 0);
  expect(scene.getObjectByName('boost-wake')).toBeUndefined();
});
