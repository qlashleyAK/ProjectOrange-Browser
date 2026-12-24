import type { OrbPlace } from '../render/orb';

/** main: the front menu and pause. wide: screens with tables or sliders. */
export type ScreenSize = 'main' | 'wide';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Phones held upright: the orange rises from the bottom edge instead of the left. */
export const isPortrait = (w: number, h: number) => w < 760 && h > w;

/**
 * Where the menu's orange sits for a screen, and the text column that fits inside its limb. The canvas draws
 * the fruit and CSS lays out the column, so both take their numbers from here.
 */
export function menuLayout(size: ScreenSize, w: number, h: number): { orb: OrbPlace; pad: number; column: number; top: number } {
  if (isPortrait(w, h)) {
    const top = size === 'main' ? clamp(h * 0.35, 230, 330) : Math.min(h * 0.1, 84);
    const r = Math.max(w * 1.25, h * 0.74);
    return { orb: { x: w / 2, y: top + r, r }, pad: 24, column: w - 48, top: top + 34 };
  }
  const phone = h < 500;
  const edge = size === 'main'
    ? clamp(w * (phone ? 0.55 : 0.425), 400, Math.max(720, h * 0.82))
    : clamp(w * (phone ? 0.74 : 0.57), 560, Math.max(940, h * 1.05));
  const r = h * 1.12;
  const pad = clamp(w * 0.043, 22, 110);
  // the limb curves in toward the top and bottom of the column
  const pinch = r - Math.sqrt(r * r - (h * 0.4) ** 2);
  return { orb: { x: edge - r, y: h / 2, r }, pad, column: Math.min(edge, w) - pinch - pad - Math.max(10, h * 0.022), top: 0 };
}
