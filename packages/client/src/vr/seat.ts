import * as THREE from 'three';

/** Below this the floor of the tracked space is not where the seat is; anything above is a pilot leaning. */
const NEAR = 0.1, FAR = 2500;

const v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Where the pilot sits. `rig` is the cockpit's eye point, placed in the world with the ship; everything bolted to the
 * cockpit hangs off it. `room` is the headset's tracked space inside the cockpit, shifted so that the head the pilot
 * had when they last recentered lands on the eye point, looking at the nose. Turning the head never turns the ship.
 */
export class Seat {
  readonly rig = new THREE.Group();
  readonly room = new THREE.Group();
  /** three writes the tracked head into this one; it is the parent of anything that follows the pilot's gaze */
  readonly camera = new THREE.PerspectiveCamera(90, 1, NEAR, FAR);
  /** put the seat under the head again as soon as the headset knows where that is */
  private stale = true;
  private space: XRReferenceSpace | null = null;
  /** between the pilot's eyes, in `room` */
  private eyes = new THREE.Vector3();

  constructor() {
    this.rig.name = 'cockpit rig';
    this.rig.add(this.room);
    this.room.add(this.camera);
  }

  recenter = (): void => { this.stale = true; };

  attach(xr: THREE.WebXRManager): void {
    this.stale = true;
    this.space = xr.getReferenceSpace();
    // the headset's own recenter (holding the Meta button) moves the space's origin
    this.space?.addEventListener('reset', this.recenter);
  }

  detach(): void {
    this.space?.removeEventListener('reset', this.recenter);
    this.space = null;
  }

  place(pos: THREE.Vector3, rot: THREE.Quaternion): void {
    this.rig.position.copy(pos);
    this.rig.quaternion.copy(rot);
  }

  /** Read this frame's head and settle every matrix the renderer and the game need from it. */
  track(xr: THREE.WebXRManager): void {
    if (this.stale) {
      const pose = this.space && xr.getFrame()?.getViewerPose(this.space)?.transform;
      // untracked poses come back as exactly nothing for a few frames after the headset goes on
      if (pose) {
        this.stale = false;
        const { x, y, z, w } = pose.orientation;
        // only the heading: a head tilted at that moment must not leave the cockpit crooked
        e.setFromQuaternion(q.set(x, y, z, w));
        this.room.quaternion.setFromEuler(e.set(0, -e.y, 0));
        this.room.position.set(pose.position.x, pose.position.y, pose.position.z).applyQuaternion(this.room.quaternion).negate();
      }
    }
    // three derives the eyes from the camera's parent, so the rig has to be settled first
    this.rig.updateMatrixWorld(true);
    xr.updateCamera(this.camera);
    // `camera` itself stands a little behind the eyes, where one view takes in both of theirs
    const { cameras } = xr.getCamera();
    this.eyes.copy(cameras.length ? v.set(0, 0, 0) : this.camera.position);
    for (const c of cameras) this.eyes.addScaledVector(v.setFromMatrixPosition(c.matrix), 1 / cameras.length);
  }

  /** The tracked head in cockpit coordinates: the origin is where the pilot's eyes belong. */
  head(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.eyes).applyMatrix4(this.room.matrix);
  }

  /** Copy the head's place in the world to the camera the rest of the game reads. */
  copyTo(camera: THREE.PerspectiveCamera): void {
    this.camera.matrixWorld.decompose(camera.position, camera.quaternion, v);
    camera.fov = this.camera.fov;
    camera.updateMatrixWorld();
  }
}
