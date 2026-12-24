import * as THREE from 'three';
import type { ArenaData, Blueprint } from '@orange/shared';
import type { Look } from './looks';

/** seconds for the air to change color after crossing into another room */
const SETTLE = 0.9;

/**
 * The air in the current room. Far walls sink into a dark tint of the room's landmark color, which gives the
 * big halls depth and tells you which room you're in from the haze alone. Ships and projectiles opt out of
 * fog, so nobody gets to hide in it.
 */
export class Haze {
  readonly fog = new THREE.FogExp2(0x000000, 0);
  private background = new THREE.Color();
  private target = new THREE.Color();
  private tints = new Map<string, THREE.Color>();
  private base = new THREE.Color();
  private outdoors = false;
  private glow = new Map<string, THREE.Color>();
  private ambient = new THREE.Color();

  constructor(scene: THREE.Scene) { scene.fog = this.fog; scene.background = this.background; }

  setArena(arena: ArenaData, look: Look, atmosphere: Blueprint['atmosphere'] | undefined): void {
    this.outdoors = !!atmosphere;
    this.base.setHex(atmosphere?.fog.color ?? look.haze.color);
    this.fog.density = atmosphere?.fog.density ?? look.haze.density;
    this.tints.clear();
    this.glow.clear();
    const sky = new THREE.Color(atmosphere?.hemi?.sky ?? look.hemi.sky);
    this.ambient.copy(sky);
    const tint = new THREE.Color();
    for (const r of arena.blueprint.rooms) {
      tint.setHex(r.landmark);
      this.glow.set(r.id, sky.clone().lerp(tint, this.outdoors ? 0 : 0.28));
      const l = Math.max(tint.r, tint.g, tint.b, 1e-3);
      // the landmark's hue at the haze's own brightness, a third of the way in
      const level = Math.max(this.base.r, this.base.g, this.base.b);
      this.tints.set(r.id, this.base.clone().lerp(tint.multiplyScalar((level * 1.4) / l), this.outdoors ? 0 : 0.35));
    }
    this.fog.color.copy(this.base);
    this.background.copy(this.base);
  }

  /** `place` is a room id, a tunnel id or null; between rooms the last color holds. Ambient light leans the same way. */
  update(place: string | null, dt: number, hemi: THREE.HemisphereLight): void {
    const glow = place ? this.glow.get(place) : undefined;
    if (glow) this.ambient.copy(glow);
    const tint = place ? this.tints.get(place) : undefined;
    if (tint) this.target.copy(tint); else if (this.target.getHex() === 0) this.target.copy(this.base);
    const k = 1 - Math.exp((-3 * dt) / SETTLE);
    this.fog.color.lerp(this.target, k);
    hemi.color.lerp(this.ambient, k);
    this.background.copy(this.fog.color);
  }
}
