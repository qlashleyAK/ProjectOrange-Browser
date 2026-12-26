import type { VrHost, VrMode } from './mode';

/**
 * The part of VR every browser loads: is there a headset, and how to get into it. The cockpit itself (mode.ts and
 * everything it imports) is a separate download, fetched only once a headset has answered.
 */
export class VrEntry {
  /** the cockpit, once downloaded and built */
  mode: VrMode | null = null;
  /** `enter()` will work: there is a headset and the code for it is here */
  ready = false;
  /** why the last attempt to enter failed, for the menu */
  error: string | null = null;
  private loading = false;

  constructor(private host: () => VrHost, private changed: () => void) {
    // a headset plugged into a PC can turn up at any time
    navigator.xr?.addEventListener('devicechange', () => void this.detect());
    void this.detect();
  }

  /** The cockpit while a headset is showing it, otherwise null. */
  get active(): VrMode | null { return this.mode?.presenting ? this.mode : null; }

  private async detect(): Promise<void> {
    if (this.loading || this.active) return;
    this.loading = true;
    try {
      const supported = await navigator.xr?.isSessionSupported('immersive-vr') ?? false;
      if (supported && !this.mode) {
        const { VrMode } = await import('./mode');
        this.mode = new VrMode(this.host());
      }
      if (supported !== this.ready) { this.ready = supported; this.changed(); }
    } catch (e) {
      console.warn('VR unavailable', e);
    } finally {
      this.loading = false;
    }
  }

  /** Call from a click: browsers only open a headset session on a user gesture. */
  async enter(): Promise<void> {
    if (!this.mode || this.active) return;
    this.error = null;
    try {
      await this.mode.enter();
    } catch (e) {
      console.warn('could not enter VR', e);
      this.error = 'The headset did not start. Put it on and try again.';
    }
    this.changed();
  }
}
