import type * as THREE from 'three';

/** A shader that still isn't ready after this long isn't worth waiting for, ms. */
const PATIENCE = 3000;

interface Job { object: THREE.Object3D; scene: THREE.Scene }

/**
 * Gets shaders compiled before anything needs them. Compiling takes a phone's chip a good part of a second each, and a
 * headset that stops drawing for that long shows a frozen world, so it is done a few at a time while the pilot is
 * looking at a menu.
 */
export class Warmup {
  private queue: Job[] = [];
  private seen = new WeakSet<THREE.Material>();
  private running = new Set<{ since: number }>();

  constructor(private renderer: THREE.WebGLRenderer) {}

  get done(): boolean { return !this.queue.length && !this.running.size; }

  /**
   * Everything under `object`, hidden or not, as `scene` would draw it. three makes a shader for the lights and fog of
   * the scene a material is first drawn in, so leave out what is there but will first be seen in another one.
   */
  add(object: THREE.Object3D, scene: THREE.Scene, ...except: THREE.Object3D[]): void {
    if (except.includes(object)) return;
    const own = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    const fresh = (Array.isArray(own) ? own : own ? [own] : []).filter((m) => !this.seen.has(m));
    if (fresh.length) {
      for (const m of fresh) this.seen.add(m);
      this.queue.push({ object, scene });
    }
    for (const child of object.children) this.add(child, scene, ...except);
  }

  /** Call often: gets on with the next ones, never more than `atOnce` at a time. */
  step(camera: THREE.Camera, atOnce = 1): void {
    for (const job of this.running) if (performance.now() - job.since > PATIENCE) this.running.delete(job);
    while (this.running.size < atOnce) {
      const next = this.queue.shift();
      if (!next) return;
      const job = { since: performance.now() };
      this.running.add(job);
      void this.renderer.compileAsync(next.object, camera, next.scene).finally(() => this.running.delete(job));
    }
  }
}
