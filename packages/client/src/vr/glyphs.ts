import * as THREE from 'three';

/** ui = Barlow Condensed 600, logo = Shrikhand (names and headlines), as on the page. */
export type Face = 'ui' | 'logo';

export interface Glyph {
  /** place in the atlas, 0..1 */
  u0: number; v0: number; u1: number; v1: number;
  /** the same box around the pen position, in ems, y up from the baseline */
  x: number; y: number; w: number; h: number;
  advance: number;
}

const FONTS: Record<Face, string> = { ui: '600 1em "Barlow Condensed", "Arial Narrow", sans-serif', logo: '400 1em Shrikhand, serif' };
const ATLAS = 1024;
const EM: Record<Face, number> = { ui: 52, logo: 72 };
/** how far around the outline distances are kept, in atlas pixels */
export const SPREAD = 7;
const PAD = SPREAD + 1;
const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const EXTRA = '·—–…×°•●▲▼◀▶✓’‘“”';

/**
 * Letters as distance fields: one small texture that stays sharp at any size and angle, which is what text painted on
 * a tilted instrument needs. Glyphs are drawn once with the browser's own font engine, so a pilot name in any script
 * works; ones we didn't expect are added the first time they are used.
 */
export class Glyphs {
  readonly texture: THREE.DataTexture;
  private data = new Uint8Array(ATLAS * ATLAS);
  private map: Record<Face, Map<string, Glyph>> = { ui: new Map(), logo: new Map() };
  private x = 0;
  private y = 0;
  private row = 0;
  private ctx: CanvasRenderingContext2D;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = EM.logo * 2 + PAD * 2;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    this.texture = new THREE.DataTexture(this.data, ATLAS, ATLAS, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.anisotropy = 4;
    this.texture.unpackAlignment = 1;
    for (const c of PRINTABLE + EXTRA) this.get(c, 'ui');
    for (const c of PRINTABLE) this.get(c, 'logo');
  }

  get(char: string, face: Face): Glyph {
    let g = this.map[face].get(char);
    if (!g) { g = this.draw(char, face); this.map[face].set(char, g); }
    return g;
  }

  /** Width of a line of text, in ems. */
  measure(text: string, face: Face): number {
    let w = 0;
    for (const c of text) w += this.get(c, face).advance;
    return w;
  }

  private draw(char: string, face: Face): Glyph {
    const { ctx } = this;
    const em = EM[face];
    ctx.font = FONTS[face].replace('1em', `${em}px`);
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(char);
    const advance = m.width / em;
    const left = Math.ceil(m.actualBoundingBoxLeft), right = Math.ceil(m.actualBoundingBoxRight);
    const top = Math.ceil(m.actualBoundingBoxAscent), bottom = Math.ceil(m.actualBoundingBoxDescent);
    const w = left + right + PAD * 2, h = top + bottom + PAD * 2;
    const nothing: Glyph = { u0: 0, v0: 0, u1: 0, v1: 0, x: 0, y: 0, w: 0, h: 0, advance };
    if (left + right <= 0 || top + bottom <= 0 || w > ctx.canvas.width || h > ctx.canvas.height) return nothing;
    if (this.x + w > ATLAS) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > ATLAS) return nothing; // full: hundreds of different letters in one sitting

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.fillText(char, PAD + left, PAD + top);
    const field = distanceField(ctx.getImageData(0, 0, w, h).data, w, h);
    // the atlas runs bottom up, like the texture coordinates
    for (let j = 0; j < h; j++) this.data.set(field.subarray((h - 1 - j) * w, (h - j) * w), (this.y + j) * ATLAS + this.x);
    this.texture.needsUpdate = true;
    const g: Glyph = {
      u0: this.x / ATLAS, v0: this.y / ATLAS, u1: (this.x + w) / ATLAS, v1: (this.y + h) / ATLAS,
      x: -(PAD + left) / em, y: -(PAD + bottom) / em, w: w / em, h: h / em, advance,
    };
    this.x += w;
    this.row = Math.max(this.row, h);
    return g;
  }

  /** ems covered by the full 0..1 range of the field */
  range(face: Face): number { return (2 * SPREAD) / EM[face]; }

  dispose(): void { this.texture.dispose(); }
}

/** Signed distance to the glyph's edge, 0..255 with the edge at 127.5 and inside brighter. */
function distanceField(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const n = w * h;
  const outside = new Float64Array(n), inside = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // partial coverage says how far the edge is within that pixel
    const a = rgba[i * 4 + 3]! / 255;
    outside[i] = a === 1 ? 0 : a === 0 ? Infinity : Math.max(0, 0.5 - a) ** 2;
    inside[i] = a === 0 ? 0 : a === 1 ? Infinity : Math.max(0, a - 0.5) ** 2;
  }
  squaredDistances(outside, w, h);
  squaredDistances(inside, w, h);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.sqrt(outside[i]!) - Math.sqrt(inside[i]!);
    out[i] = Math.max(0, Math.min(255, Math.round(127.5 - (127.5 * d) / SPREAD)));
  }
  return out;
}

/** Exact Euclidean distance transform (Felzenszwalb & Huttenlocher), columns then rows, in place. */
function squaredDistances(grid: Float64Array, w: number, h: number): void {
  const size = Math.max(w, h);
  const f = new Float64Array(size), z = new Float64Array(size + 1), v = new Uint16Array(size);
  const line = (offset: number, stride: number, length: number) => {
    let k = 0, any = false;
    for (let q = 0; q < length; q++) { f[q] = Math.min(1e12, grid[offset + q * stride]!); any ||= f[q]! < 1e12; }
    if (!any) return;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < length; q++) {
      let s: number;
      do {
        const r = v[k]!;
        s = (f[q]! - f[r]! + q * q - r * r) / (q - r) / 2;
      } while (s <= z[k]! && --k > -1);
      k++;
      v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < length; q++) {
      while (z[k + 1]! < q) k++;
      const r = v[k]!;
      grid[offset + q * stride] = f[r]! + (q - r) * (q - r);
    }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
}
