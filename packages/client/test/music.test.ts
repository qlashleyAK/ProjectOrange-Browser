import { expect, it } from 'vitest';
import { renderMatchMusic, renderMenuMusic } from '../src/audio/sounds';
import { SR } from '../src/audio/synth';

it('renders a phrase-aligned stereo score with headroom and a clean loop seam', () => {
  for (const [render, bars] of [[renderMatchMusic, 16], [renderMenuMusic, 8]] as const) {
    const [l, r] = render();
    const frames = Math.round(SR * 60 / 112 * 4 * bars);
    expect(l.length).toBe(frames);
    expect(r.length).toBe(frames);
    let peak = 0, energy = 0, side = 0;
    for (let i = 0; i < frames; i++) {
      peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
      energy += (l[i]! ** 2 + r[i]! ** 2) / 2;
      side += (l[i]! - r[i]!) ** 2;
    }
    expect(peak).toBeLessThan(0.9);
    expect(Math.sqrt(energy / frames)).toBeGreaterThan(0.055);
    expect(side / energy).toBeGreaterThan(0.005);
    for (const channel of [l, r]) expect(Math.abs(channel[0]! - channel[frames - 1]!)).toBeLessThan(0.025);
  }
});
