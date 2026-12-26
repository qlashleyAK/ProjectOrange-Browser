import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, arenaById, CLASS_LIST } from '@orange/shared';
import { buildArena } from '../src/arena/arenaMesh';
import { NOISE } from '../src/arena/materials';
import { LightRig } from '../src/render/lights';
import { HANGAR_LOOK, lookFor, LOOKS } from '../src/render/looks';
import { buildShip } from '../src/ships/models';
import { cockpitMaterial } from '../src/vr/cockpit/material';
import { gradeColor, installXrGrade, xrExposure } from '../src/vr/grade';
import { Lamps } from '../src/vr/lamps';
import { Lite } from '../src/vr/lite';
import { noiseVolumes } from '../src/vr/volume';
import { Warmup } from '../src/vr/warmup';
import { stubCanvas } from './vr';

beforeEach(() => { stubCanvas(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const ALL_LOOKS = [HANGAR_LOOK, ...Object.values(LOOKS)];
const meshes = (root: THREE.Object3D) => { const all: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh); }); return all; };

/** The uniforms a shader declares and nobody gives it: each would be black, or 0, without a word from the browser. */
function unset({ vertexShader, fragmentShader, uniforms }: THREE.ShaderMaterial): string[] {
  const names: string[] = [];
  for (const [, list] of `${vertexShader}\n${fragmentShader}`.matchAll(/^\s*uniform\s+(?:highp\s+)?\w+\s+([^;]+);/gm)) names.push(...list!.split(',').map((n) => n.trim().replace(/\[.*$/, '')));
  return [...new Set(names)].filter((n) => !(n in uniforms));
}

describe('the grade in a headset', () => {
  it('still finds the place three keeps for it, and goes in once', () => {
    installXrGrade();
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
    expect(chunk.match(/vec3 CustomToneMapping\(/g)).toHaveLength(1);
    // materials that write straight to the display use this one
    expect(chunk).toContain('vec3 xrDisplay(');
    installXrGrade();
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toBe(chunk);
  });

  it('packs which look it is and how bright into the one number three hands over', () => {
    // as the shader takes it apart
    ALL_LOOKS.forEach((look, i) => {
      const packed = xrExposure(look);
      expect(Math.floor(packed / 8)).toBe(i);
      expect(packed % 8).toBeCloseTo(look.grade.exposure);
    });
  });

  it('gives fog and sky a color a screen can show, brighter for more light and never the wrong hue', () => {
    for (const look of ALL_LOOKS) {
      let last = -1;
      for (let light = 0; light <= 4; light += 0.05) {
        const c = gradeColor(look, new THREE.Color(light, light, light)), l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
        expect(Math.min(c.r, c.g, c.b)).toBeGreaterThanOrEqual(0); expect(Math.max(c.r, c.g, c.b)).toBeLessThanOrEqual(1);
        expect(l).toBeGreaterThan(last - 1e-3);
        last = l;
      }
      const teal = gradeColor(look, new THREE.Color(0.02, 0.2, 0.18));
      expect(teal.g).toBeGreaterThan(teal.r);
      // twice the exposure is twice the light
      const longer = gradeColor({ ...look, grade: { ...look.grade, exposure: look.grade.exposure * 2 } }, new THREE.Color(0.01, 0.1, 0.09));
      expect(longer.toArray().map((n) => +n.toFixed(6))).toEqual(teal.toArray().map((n) => +n.toFixed(6)));
    }
  });
});

describe('noise kept in textures', () => {
  const { uLattice, uCloud } = noiseVolumes();

  it('repeats without a seam', () => {
    const { data, width: n } = uCloud.value.image as { data: Uint8Array; width: number };
    const at = (x: number, y: number, z: number) => data[((z * n + y) * n + x) * 4]!;
    let inside = 0, across = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      inside = Math.max(inside, Math.abs(at(31, i, j) - at(30, i, j)), Math.abs(at(i, 31, j) - at(i, 30, j)), Math.abs(at(i, j, 31) - at(i, j, 30)));
      across = Math.max(across, Math.abs(at(0, i, j) - at(n - 1, i, j)), Math.abs(at(i, 0, j) - at(i, n - 1, j)), Math.abs(at(i, j, 0) - at(i, j, n - 1)));
    }
    expect(across).toBeLessThan(inside * 1.4);
  });

  it('is as light on the whole as the noise it stands in for, and knows its own slope', () => {
    const { data, width: n } = uCloud.value.image as { data: Uint8Array; width: number };
    const mean = (d: Uint8Array, step: number) => { let sum = 0; for (let i = 0; i < d.length; i += step) sum += d[i]!; return sum / (d.length / step) / 255; };
    expect(mean(data, 4)).toBeCloseTo(0.5, 1);
    expect(mean((uLattice.value.image as { data: Uint8Array }).data, 1)).toBeCloseTo(0.5, 1);
    // a texel is a quarter of a cell; slopes are kept around the middle of a byte, 2 to either side
    for (const [x, y, z] of [[5, 9, 40], [63, 0, 12], [30, 63, 63]] as const) {
      const o = (i: number, j: number, k: number) => (((k + n) % n) * n + ((j + n) % n)) * n + ((i + n) % n), here = o(x, y, z) * 4;
      const slopes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(([i, j, k]) => ((data[o(x + i!, y + j!, z + k!) * 4]! - data[o(x - i!, y - j!, z - k!) * 4]!) / 255) * 2);
      slopes.forEach((s, i) => expect((data[here + 1 + i]! / 255 - 0.5) * 4).toBeCloseTo(s, 1));
    }
  });
});

describe('stand-in materials', () => {
  for (const { id, name } of ARENAS) it(`dress ${name} and give everything back`, () => {
    const view = buildArena(arenaById(id)), rig = new LightRig(new THREE.Scene(), view, new Map(), new Map()), lite = new Lite(new Lamps());
    const own = new Map(meshes(view.group).map((m) => [m, m.material])), ships = CLASS_LIST.map((c) => buildShip(c.id, 2));
    for (const s of ships) for (const m of s.meshes) own.set(m, m.material);
    lite.arena(view, rig);
    for (const s of ships) lite.ship(s);

    const twins = new Set<THREE.ShaderMaterial>();
    for (const [m, was] of own) {
      const now = m.material as THREE.ShaderMaterial;
      if (now !== was) twins.add(now);
      // whatever works its noise out for every pixel has to have one
      if ((was as THREE.Material).userData.arena || (was as THREE.Material).userData.code) expect(now, (was as THREE.Material).name).not.toBe(was);
      if (now.isShaderMaterial) expect(now.fragmentShader.includes(NOISE), now.name).toBe(false);
    }
    expect(twins.size).toBeGreaterThan(8);
    for (const t of twins) expect(unset(t), t.name).toEqual([]);
    const lit = () => [...rig.statics, ...rig.dynamics].filter((l) => l.visible).length;
    expect(lit()).toBe(3);

    lite.undress();
    for (const [m, was] of own) expect(m.material).toBe(was);
    expect(lit()).toBe(rig.statics.length + rig.dynamics.length);

    // the same clothes again, and gone with the map
    lite.arena(view, rig);
    expect(meshes(view.group).filter((m) => m.material !== own.get(m)).every((m) => twins.has(m.material as THREE.ShaderMaterial))).toBe(true);
    lite.undress();
    const gone = new Set<unknown>();
    for (const t of twins) t.addEventListener('dispose', () => gone.add(t));
    view.dispose();
    for (const s of ships) s.dispose();
    expect(gone.size).toBe(twins.size);
  });

  it('come off a ship that cloaked while wearing them', () => {
    const lite = new Lite(new Lamps()), ship = buildShip('scythe', 0), hull = ship.meshes[0]!, own = hull.material, cloak = new THREE.MeshBasicMaterial();
    lite.ship(ship);
    // as render/ships.ts does it: put the clothes aside, wear the cloak
    hull.userData.mat = hull.material;
    hull.material = cloak;
    lite.undress();
    expect(hull.material).toBe(cloak);
    expect(hull.userData.mat).toBe(own);
    ship.dispose();
  });

  it('are given everything they ask for, as is the cockpit', () => {
    expect(unset(cockpitMaterial(new Lamps()))).toEqual([]);
  });
});

describe('light in the cockpit', () => {
  const look = lookFor('hollowdeep'), hemi = new THREE.HemisphereLight(0x8899aa, 0x223344, 0.5), seat = new THREE.Vector3();
  const lamp = (x: number, intensity: number, color = 0xffffff) => { const l = new THREE.PointLight(color, intensity, 60, 2); l.position.set(x, 4, 0); return l; };
  const numbers = (l: Lamps) => Object.values(l.uniforms).flatMap(({ value: v }) => (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === 'number' ? x : x instanceof Float32Array ? [...x] : x.toArray())));

  it('is worked out even where there is none', () => {
    const lamps = new Lamps();
    lamps.begin(look, hemi);
    lamps.end(seat);
    expect(numbers(lamps).every(Number.isFinite)).toBe(true);
    // a lamp that is off is no lamp; one out of reach is, but gives nothing
    lamps.begin(look, hemi);
    lamps.lamp(lamp(5, 0)); lamps.lamp(lamp(500, 900));
    lamps.end(seat);
    expect(lamps.uniforms.uLamps.value).toBe(1);
    expect(numbers(lamps).every(Number.isFinite)).toBe(true);
    expect(lamps.uniforms.uKeyHue.value.every((c) => c.r + c.g + c.b === 0)).toBe(true);
  });

  it('comes from the nearest lamps, and never flicks as they trade places', () => {
    const lamps = new Lamps(), all = [lamp(-12, 300, 0xff0000), lamp(-4, 300, 0x00ff00), lamp(4, 300, 0x0000ff), lamp(12, 300, 0xffff00), lamp(20, 300, 0x00ffff)];
    const at = (x: number) => {
      lamps.begin(look, hemi);
      for (const l of all) lamps.lamp(l);
      lamps.end(seat.set(x, 0, 0));
      // light arriving at the seat, by direction and color: which slot a lamp has is nobody's business
      const sum = new Array<number>(9).fill(0);
      lamps.uniforms.uKeyHue.value.forEach((c, i) => { const to = lamps.uniforms.uKeyTo.value[i]!.toArray(); [c.r, c.g, c.b].forEach((v, j) => to.forEach((t, k) => { sum[j * 3 + k]! += v * t; })); });
      return sum;
    };
    let last = at(-14), most = 0, jump = 0;
    for (let x = -14; x <= 22; x += 0.05) {
      const now = at(x);
      most = Math.max(most, ...now.map(Math.abs));
      jump = Math.max(jump, ...now.map((v, i) => Math.abs(v - last[i]!)));
      last = now;
    }
    expect(most).toBeGreaterThan(0.2);
    expect(jump).toBeLessThan(most * 0.05);
  });

  it('takes no more lamps than the shaders have room for', () => {
    const lamps = new Lamps();
    lamps.begin(look, hemi);
    for (let i = 0; i < 30; i++) lamps.lamp(lamp(i, 100));
    lamps.end(seat);
    expect(lamps.uniforms.uLamps.value * 4).toBe(lamps.uniforms.uLampAt.value.length);
  });
});

describe('compiling shaders ahead of time', () => {
  const mesh = (material = new THREE.MeshBasicMaterial()) => new THREE.Mesh(new THREE.BufferGeometry(), material);
  /** three's side of it: remembers what was asked for, and finishes when told to. */
  function compiler() {
    const asked: THREE.Object3D[] = [], finish: (() => void)[] = [];
    const renderer = { compileAsync: (o: THREE.Object3D) => { asked.push(o); return new Promise<void>((done) => finish.push(done)); } } as unknown as THREE.WebGLRenderer;
    return { asked, finish, warm: new Warmup(renderer) };
  }
  const settled = () => new Promise((done) => setTimeout(done, 0));

  it('takes each material once, hidden or not, and leaves out what it is told to', async () => {
    const { asked, finish, warm } = compiler(), scene = new THREE.Scene(), shared = new THREE.MeshBasicMaterial(), group = new THREE.Group(), later = new THREE.Group();
    const a = mesh(shared), b = mesh(shared), hidden = mesh(), other = mesh();
    hidden.visible = false;
    group.add(b, hidden); later.add(other); scene.add(a, group, later);
    warm.add(scene, scene, later);
    expect(warm.done).toBe(false);
    warm.step(new THREE.Camera(), 1);
    // one at a time, so that the menu keeps moving
    expect(asked).toEqual([a]);
    finish[0]!(); await settled();
    warm.step(new THREE.Camera(), 4);
    expect(asked).toEqual([a, hidden]);
    finish[1]!(); await settled();
    expect(warm.done).toBe(true);
    // its turn comes with the scene it will be seen in
    warm.add(later, scene);
    expect(warm.done).toBe(false);
    warm.step(new THREE.Camera(), 4);
    expect(asked).toEqual([a, hidden, other]);
  });

  it('gives up on one that never finishes rather than keep the pilot waiting', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const { warm } = compiler(), scene = new THREE.Scene();
    scene.add(mesh());
    warm.add(scene, scene);
    warm.step(new THREE.Camera());
    vi.advanceTimersByTime(2000); warm.step(new THREE.Camera());
    expect(warm.done).toBe(false);
    vi.advanceTimersByTime(2000); warm.step(new THREE.Camera());
    expect(warm.done).toBe(true);
  });
});
