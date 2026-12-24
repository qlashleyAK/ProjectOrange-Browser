import { MAX_POWER } from '@orange/shared';

const NS = 'http://www.w3.org/2000/svg';
const TAU = Math.PI * 2;
const INNER = 17, OUTER = 42;

const at = (r: number, a: number) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;

/** One segment of the fruit. The stroke rounds its corners, so the outline is drawn a stroke-width inside. */
function segment(i: number): string {
  const step = TAU / MAX_POWER, a0 = i * step, a1 = a0 + step;
  // equal-width membranes: the gap is a distance, so it takes a wider angle near the core
  const g = 3.1, o = OUTER - 2, n = INNER + 2;
  return `M${at(n, a0 + g / n)} L${at(o, a0 + g / o)} A${o} ${o} 0 0 1 ${at(o, a1 - g / o)} L${at(n, a1 - g / n)} Z`;
}

/** Juice sacs: three short strokes fanning out along a segment. */
function sacs(i: number): string {
  const mid = ((i + 0.5) * TAU) / MAX_POWER;
  return [-0.13, 0, 0.13].map((d, k) => `M${at(k === 1 ? 30 : 32, mid + d * 0.8)} L${at(k === 1 ? 37 : 36, mid + d)}`).join(' ');
}

/**
 * The power gauge: an orange cut across the middle, with a segment for every orange you're carrying.
 * Leaves on the rim mark the counts where a tier starts.
 */
export class Citrus {
  readonly root: SVGSVGElement;
  private segments: SVGGElement[] = [];
  private leaves: SVGPathElement[] = [];
  private count: SVGTextElement;
  private shown = -1;
  private tierKey = '';

  constructor(parent: HTMLElement, cls = '') {
    this.root = document.createElementNS(NS, 'svg');
    this.root.setAttribute('viewBox', '-60 -60 120 120');
    this.root.setAttribute('class', `citrus ${cls}`);
    this.root.innerHTML = `
      <circle class="rind" r="49"/><circle class="pith" r="45.5"/>
      ${Array.from({ length: MAX_POWER }, (_, i) => `<path class="leaf" transform="rotate(${((i + 1) * 360) / MAX_POWER})" d="M0 -51 C-5 -53 -5 -58 0 -61 C5 -58 5 -53 0 -51Z"/>`).join('')}
      ${Array.from({ length: MAX_POWER }, (_, i) => `<g class="seg"><path class="flesh" d="${segment(i)}"/><path class="sacs" d="${sacs(i)}"/></g>`).join('')}
      <circle class="core" r="15"/><text class="count" y="7.5"></text>`;
    this.segments = [...this.root.querySelectorAll<SVGGElement>('.seg')];
    this.leaves = [...this.root.querySelectorAll<SVGPathElement>('.leaf')];
    this.count = this.root.querySelector('.count') as SVGTextElement;
    parent.appendChild(this.root);
  }

  /** Light `n` segments; `label` replaces the number in the core. */
  set(n: number, label = String(n)): void {
    if (this.count.textContent !== label) this.count.textContent = label;
    if (n === this.shown) return;
    this.shown = n;
    this.segments.forEach((s, i) => s.classList.toggle('on', i < n));
    this.root.classList.toggle('empty', n <= 0);
    this.root.classList.toggle('full', n >= MAX_POWER);
    this.markLeaves();
  }

  /** The orange counts at which each tier starts. */
  setTiers(units: number[]): void {
    const key = units.join();
    if (key === this.tierKey) return;
    this.tierKey = key;
    this.leaves.forEach((l, i) => l.classList.toggle('tier', units.includes(i + 1)));
    this.markLeaves();
  }

  private markLeaves(): void { this.leaves.forEach((l, i) => l.classList.toggle('on', i < this.shown)); }
}
