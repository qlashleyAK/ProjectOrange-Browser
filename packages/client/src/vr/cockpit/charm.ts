import * as THREE from 'three';
import { cylZ, sphere } from '../../ships/builders';
import { Kit, plate, pose, type V3, type Work } from './kit';

/** String from the hook to the middle of the fruit, m. */
const LENGTH = 0.056;
/** The pull of the floor, how much of the ship's own acceleration gets through, and the most of that, m/s². */
const WEIGHT = 5, GIVE = 0.07, MOST = 9;
const STEP = 1 / 120;

const DOWN = new THREE.Vector3(0, -1, 0);
const now = new THREE.Vector3(), speed = new THREE.Vector3(), pull = new THREE.Vector3(), taut = new THREE.Vector3(), q = new THREE.Quaternion();

/** A lucky orange on a string. It swings the way the pilot would, which says more about a turn than any gauge. */
export class Charm {
  readonly mesh: THREE.Mesh;
  private hook: THREE.Vector3;
  private bob = DOWN.clone().multiplyScalar(LENGTH);
  private swing = new THREE.Vector3();
  /** where the hook was and how fast it went, in the world */
  private was: THREE.Vector3 | null = null;
  private went = new THREE.Vector3();
  private push = new THREE.Vector3();

  static *build(): Work<THREE.BufferGeometry> {
    const kit = new Kit(), leaf = { color: 0x4c8a3c, gloss: 0.4 };
    kit.add(cylZ(0.0007, LENGTH, 5), { color: 0xd9d3c3, gloss: 0.2 }, [0, -LENGTH / 2, 0], [90, 0, 0]);
    kit.add(cylZ(0.0034, 0.005, 8), { color: 0x9aa4ad, gloss: 0.8 }, [0, 0, 0], [90, 0, 0]);
    kit.add(sphere(0.0135, 16, 11), { color: 0xf87c12, gloss: 0.5 }, [0, -LENGTH, 0]);
    for (const turn of [20, 205]) kit.add(plate([[0, 0], [0.007, 0.0045], [0.018, 0.001], [0.008, -0.004]], 0.001, { bevel: 0, round: 0.004 }), leaf, pose([0, -LENGTH + 0.0135, 0], [-70, turn, 0]));
    return yield* kit.build();
  }

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, at: V3) {
    this.mesh = new THREE.Mesh(geometry, material);
    this.hook = new THREE.Vector3(...at);
    this.mesh.position.copy(this.hook);
  }

  /** `seat` is the cockpit in the world. */
  update(dt: number, seat: THREE.Object3D): void {
    if (dt <= 0) return;
    now.copy(this.hook).applyQuaternion(seat.quaternion).add(seat.position);
    if (this.was) speed.subVectors(now, this.was).divideScalar(dt); else speed.set(0, 0, 0);
    // a respawn is not something to be thrown by
    if (!this.was || speed.lengthSq() > 500 ** 2) { this.went.set(0, 0, 0); this.push.set(0, 0, 0); this.swing.set(0.05, 0, 0.03); } else {
      pull.subVectors(speed, this.went).divideScalar(dt);
      this.push.lerp(pull, 1 - Math.exp(-dt * 10));
      this.went.copy(speed);
    }
    this.was = (this.was ?? new THREE.Vector3()).copy(now);
    pull.copy(this.push).applyQuaternion(q.copy(seat.quaternion).invert()).multiplyScalar(-GIVE).clampLength(0, MOST);
    pull.y -= WEIGHT;
    for (let left = Math.min(dt, 0.05); left > 0; left -= STEP) {
      const h = Math.min(left, STEP);
      this.swing.addScaledVector(pull, h).multiplyScalar(Math.exp(-h * 1.2));
      this.bob.addScaledVector(this.swing, h).setLength(LENGTH);
      taut.copy(this.bob).divideScalar(LENGTH);
      this.swing.addScaledVector(taut, -this.swing.dot(taut));
    }
    this.mesh.quaternion.setFromUnitVectors(DOWN, taut);
  }
}
