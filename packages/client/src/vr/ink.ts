import * as THREE from 'three';
import type { Face, Glyphs } from './glyphs';

/** `#rrggbb`, or a number as in 0xrrggbb. Colors are display values, like CSS: nothing here is lit or graded. */
export type Paint = string | number;

export interface TextStyle {
  align?: 'left' | 'center' | 'right';
  face?: Face;
  alpha?: number;
  /** squeeze the line to fit this width */
  max?: number;
}

const FLOATS = 21;
const BOX = 0, ARC = 1, POLYGON = 2, GLYPH = 3, GLOW = 4;
const TAU = Math.PI * 2;
const parsed = new Map<Paint, readonly [number, number, number]>();

function rgb(paint: Paint): readonly [number, number, number] {
  let c = parsed.get(paint);
  if (!c) {
    const n = typeof paint === 'number' ? paint : parseInt(paint.slice(1), 16);
    c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    parsed.set(paint, c);
  }
  return c;
}

/**
 * A pen for flat vector shapes and text in 3D. Everything drawn between `begin` and `end` becomes one instanced draw
 * call: each instance is a rectangle anywhere in space, and its pixels work out the shape (box, arc, polygon, letter)
 * from a distance function, so edges stay clean however close or tilted they are.
 */
export class Ink {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** multiplies the alpha of everything drawn from here on */
  alpha = 1;
  /** draw a dark halo behind text and shapes, for reading against the world */
  halo = 0;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private n = 0;
  // the current plane: origin, and the vectors one unit right and one unit up
  private o = new THREE.Vector3();
  private x = new THREE.Vector3(1, 0, 0);
  private y = new THREE.Vector3(0, 1, 0);
  private z = new THREE.Vector3(0, 0, 1);

  /** `depth`: draw as if at this distance, so nearer things (the cockpit) hide it and nothing in the world can. */
  constructor(private glyphs: Glyphs, private capacity: number, opts: { depth?: number; name?: string } = {}) {
    this.data = new Float32Array(capacity * FLOATS);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, FLOATS, 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (name: string, size: number, offset: number) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
    at('iCenter', 3, 0); at('iX', 3, 3); at('iY', 3, 6); at('iSize', 4, 9); at('iShape', 4, 13); at('iColor', 4, 17);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, inkMaterial(glyphs.texture, opts.depth ?? 0));
    this.mesh.name = opts.name ?? 'ink';
    this.mesh.frustumCulled = false;
  }

  begin(): void { this.n = 0; this.alpha = 1; this.halo = 0; }

  end(): void {
    const { buffer } = this;
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, this.n * FLOATS);
    buffer.needsUpdate = true;
  }

  get count(): number { return this.n; }

  /** Draw on the xy plane of `m`, where one unit is `unit` meters. */
  plane(m: THREE.Matrix4, unit = 1): this {
    m.extractBasis(this.x, this.y, this.z);
    this.o.setFromMatrixPosition(m);
    this.x.multiplyScalar(unit); this.y.multiplyScalar(unit); this.z.multiplyScalar(unit);
    return this;
  }

  /** Draw on the plane through `at` spanned by `right` and `up` (unit vectors). */
  span(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, unit = 1): this {
    this.o.copy(at);
    this.x.copy(right).multiplyScalar(unit);
    this.y.copy(up).multiplyScalar(unit);
    this.z.crossVectors(this.x, this.y).normalize().multiplyScalar(unit);
    return this;
  }

  /** Lift the plane off its surface by this many units. */
  lift(units: number): this { this.o.addScaledVector(this.z, units); return this; }

  private put(kind: number, cx: number, cy: number, hw: number, hh: number, angle: number, extra: number, a: number, b: number, c: number, d: number, paint: Paint, alpha: number): void {
    if (this.n >= this.capacity || Math.abs(alpha * this.alpha) <= 0.002) return;
    const { data, o, x, y } = this;
    let i = this.n++ * FLOATS;
    data[i++] = o.x + x.x * cx + y.x * cy;
    data[i++] = o.y + x.y * cx + y.y * cy;
    data[i++] = o.z + x.z * cx + y.z * cy;
    const co = Math.cos(angle), si = Math.sin(angle);
    data[i++] = (x.x * co + y.x * si) * hw; data[i++] = (x.y * co + y.y * si) * hw; data[i++] = (x.z * co + y.z * si) * hw;
    data[i++] = (y.x * co - x.x * si) * hh; data[i++] = (y.y * co - x.y * si) * hh; data[i++] = (y.z * co - x.z * si) * hh;
    data[i++] = hw; data[i++] = hh; data[i++] = kind; data[i++] = extra;
    data[i++] = a; data[i++] = b; data[i++] = c; data[i++] = d;
    const [r, g, bl] = rgb(paint);
    data[i++] = r; data[i++] = g; data[i++] = bl; data[i] = alpha * this.alpha;
  }

  /** Rounded rectangle around (cx, cy); `stroke` > 0 draws only its outline. */
  box(cx: number, cy: number, w: number, h: number, paint: Paint, { radius = 0, stroke = 0, alpha = 1, angle = 0 } = {}): void {
    const edge = Math.min(w, h) * 0.5;
    const pad = edge * 0.25 + this.halo;
    if (this.halo) this.put(BOX, cx, cy, w / 2 + pad, h / 2 + pad, angle, this.halo, w / 2, h / 2, Math.min(radius, edge), stroke, 0, alpha * 0.5);
    this.put(BOX, cx, cy, w / 2 + pad, h / 2 + pad, angle, 0, w / 2, h / 2, Math.min(radius, edge), stroke, paint, alpha);
  }

  line(x0: number, y0: number, x1: number, y1: number, width: number, paint: Paint, alpha = 1): void {
    const dx = x1 - x0, dy = y1 - y0;
    this.box((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(dx, dy) + width, width, paint, { radius: width / 2, alpha, angle: Math.atan2(dy, dx) });
  }

  disc(cx: number, cy: number, r: number, paint: Paint, alpha = 1): void { this.box(cx, cy, r * 2, r * 2, paint, { radius: r, alpha }); }

  /** Part of a ring, clockwise from the top; `from` and `sweep` in turns (0..1). */
  arc(cx: number, cy: number, r: number, width: number, paint: Paint, { from = 0, sweep = 1, alpha = 1 } = {}): void {
    if (sweep <= 0) return;
    const pad = r + width + this.halo;
    if (this.halo) this.put(ARC, cx, cy, pad, pad, 0, this.halo, r, width / 2, from * TAU, Math.min(1, sweep) * TAU, 0, alpha * 0.5);
    this.put(ARC, cx, cy, pad, pad, 0, 0, r, width / 2, from * TAU, Math.min(1, sweep) * TAU, paint, alpha);
  }

  /** Regular polygon with its first corner at the top; `r` reaches the corners. */
  polygon(cx: number, cy: number, r: number, sides: number, paint: Paint, { stroke = 0, alpha = 1, turn = 0 } = {}): void {
    const pad = r * 1.15 + this.halo;
    const inner = r * Math.cos(Math.PI / sides);
    if (this.halo) this.put(POLYGON, cx, cy, pad, pad, turn * TAU, this.halo, inner, stroke, sides, 0, 0, alpha * 0.5);
    this.put(POLYGON, cx, cy, pad, pad, turn * TAU, 0, inner, stroke, sides, 0, paint, alpha);
  }

  /** A soft light: adds to whatever is behind it. */
  glow(cx: number, cy: number, r: number, paint: Paint, alpha = 1): void { this.put(GLOW, cx, cy, r, r, 0, 0, 0, 0, 0, 0, paint, alpha); }

  measure(text: string, size: number, face: Face = 'ui'): number { return this.glyphs.measure(text, face) * size; }

  /** One line of text with its baseline at y. Returns the width it took. */
  text(text: string, x: number, y: number, size: number, paint: Paint, { align = 'left', face = 'ui', alpha = 1, max = 0 }: TextStyle = {}): number {
    const { glyphs } = this;
    let width = glyphs.measure(text, face) * size;
    if (max && width > max) { size *= max / width; width = max; }
    const range = glyphs.range(face) * size;
    let pen = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
    for (const c of text) {
      const g = glyphs.get(c, face);
      if (g.w) {
        const cx = pen + (g.x + g.w / 2) * size, cy = y + (g.y + g.h / 2) * size, hw = (g.w * size) / 2, hh = (g.h * size) / 2;
        if (this.halo) this.put(GLYPH, cx, cy, hw, hh, 0, range, g.u0, g.v0, g.u1, g.v1, 0, -alpha * 0.8);
        this.put(GLYPH, cx, cy, hw, hh, 0, range, g.u0, g.v0, g.u1, g.v1, paint, alpha);
      }
      pen += g.advance * size;
    }
    return width;
  }

  /** Text broken into lines at `width`; returns the y below the last one. */
  paragraph(text: string, x: number, y: number, size: number, width: number, paint: Paint, style: TextStyle & { leading?: number } = {}): number {
    const leading = (style.leading ?? 1.25) * size;
    let line = '';
    for (const word of text.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.measure(next, size, style.face) > width) {
        this.text(line, x, y, size, paint, style);
        y -= leading;
        line = word;
      } else line = next;
    }
    if (line) { this.text(line, x, y, size, paint, style); y -= leading; }
    return y;
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

function inkMaterial(atlas: THREE.Texture, depth: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: depth ? 'ink-world' : 'ink',
    uniforms: { uAtlas: { value: atlas }, uDepth: { value: depth } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    // premultiplied, so one draw call can both cover (text) and add light (glows)
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec3 iCenter, iX, iY;
      attribute vec4 iSize, iShape, iColor;
      uniform float uDepth;
      varying vec2 vP;
      flat varying vec4 vSize, vShape, vColor;
      varying vec2 vUv;
      void main() {
        vP = position.xy * iSize.xy;
        vUv = mix(iShape.xy, iShape.zw, position.xy * .5 + .5);
        vSize = iSize; vShape = iShape; vColor = iColor;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(iCenter + iX * position.x + iY * position.y, 1.);
        if (uDepth > 0.) {
          vec4 near = projectionMatrix * vec4(0., 0., -uDepth, 1.);
          gl_Position.z = near.z / near.w * gl_Position.w;
        }
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      varying vec2 vP;
      varying vec2 vUv;
      flat varying vec4 vSize, vShape, vColor;
      void main() {
        float px = max(length(vec2(length(dFdx(vP)), length(dFdy(vP)))) * .7071, 1e-6);
        float d;
        float kind = vSize.z;
        if (kind < .5) {
          vec2 q = abs(vP) - vShape.xy + vShape.z;
          d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - vShape.z;
          if (vShape.w > 0.) d = abs(d + vShape.w * .5) - vShape.w * .5;
        } else if (kind < 1.5) {
          float r = length(vP);
          d = abs(r - vShape.x) - vShape.y;
          float h = vShape.w * .5;
          if (h < 3.14) {
            // turn the middle of the sweep to the top; then one side mirrors the other
            float mid = vShape.z + h;
            vec2 q = mat2(cos(mid), sin(mid), -sin(mid), cos(mid)) * vP;
            q.x = abs(q.x);
            vec2 edge = vec2(sin(h), cos(h));
            float side = q.x * edge.y - q.y * edge.x;
            if (dot(q, edge) < 0.) side = side < 0. ? -r : r;
            d = max(d, side);
          }
        } else if (kind < 2.5) {
          float seg = 6.2831853 / vShape.z, a = atan(vP.x, vP.y) + seg * .5;
          d = cos((floor(a / seg) + .5) * seg - a) * length(vP) - vShape.x;
          if (vShape.y > 0.) d = abs(d + vShape.y * .5) - vShape.y * .5;
        } else if (kind < 3.5) {
          d = (.5 - texture2D(uAtlas, vUv).r) * vSize.w;
          // a negative alpha asks for the halo of a letter: its outline, spread and softened
          if (vColor.a < 0.) {
            float s = 1. - smoothstep(-.1, .42, d / vSize.w);
            gl_FragColor = vec4(0., 0., 0., -vColor.a * s);
            return;
          }
        } else {
          float g = max(0., 1. - dot(vP, vP) / (vSize.x * vSize.x));
          gl_FragColor = vec4(vColor.rgb * vColor.a * g * g * g, 0.);
          return;
        }
        float a = vSize.w > 0. && kind < 2.5 ? 1. - smoothstep(-.5, 1., d / vSize.w) : clamp(.5 - d / px, 0., 1.);
        a *= vColor.a;
        gl_FragColor = vec4(vColor.rgb * a, a);
      }`,
  });
}
