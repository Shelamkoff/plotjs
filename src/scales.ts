export type Bounds = readonly [number, number];

function finite(value: number): void {
  if (!Number.isFinite(value)) throw new RangeError('Expected a finite number');
}

// Avoid overflow when subtracting very large opposite-sign endpoints.
function fraction(value: number, a: number, b: number): number {
  if (value === a) return 0;
  if (value === b) return 1;
  const span = b - a;
  return Number.isFinite(span) ? (value - a) / span : (value / 2 - a / 2) / (b / 2 - a / 2);
}

function interpolate(a: number, b: number, t: number): number {
  if (t === 0) return a;
  if (t === 1) return b;
  // Weighted endpoints avoid overflowing b-a across zero.
  const v = Math.sign(a) !== Math.sign(b) && a !== 0 && b !== 0
    ? a * (1 - t) + b * t
    : a + (b - a) * t;
  return Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
}

export class LinearScale {
  readonly domain: Bounds;
  readonly range: Bounds;

  constructor(domain: Bounds, range: Bounds) {
    const [a,b] = domain; const [c,d] = range;
    for (const n of [a,b,c,d]) finite(n);
    if (!(a < b) || c === d) throw new RangeError('Domain must ascend and range must not be constant');
    this.domain = Object.freeze([a,b] as const);
    this.range = Object.freeze([c,d] as const);
    Object.freeze(this);
  }

  map(value: number): number {
    const [a,b] = this.domain;
    finite(value);
    if (value < a || value > b) throw new RangeError('Value outside scale domain');
    return interpolate(this.range[0], this.range[1], fraction(value,a,b));
  }

  invert(value: number): number {
    const [a,b] = this.range;
    finite(value);
    if (value < Math.min(a,b) || value > Math.max(a,b)) throw new RangeError('Value outside scale range');
    return interpolate(this.domain[0],this.domain[1],fraction(value,a,b));
  }

  ticks(count = 5): readonly number[] {
    if (!Number.isInteger(count) || count < 2 || count > 1000) throw new RangeError('Tick count must be an integer in [2,1000]');
    const result: number[] = [];
    const [a,b] = this.domain;
    for (let i=0;i<count;i++) {
      const v = interpolate(a,b,i/(count-1));
      if (result.length === 0 || v > result[result.length-1]!) result.push(v);
    }
    return result;
  }
}

export function extent(values: Iterable<number>): Bounds {
  let min = Infinity, max = -Infinity;
  for (const v of values) { finite(v); if (v < min) min = v; if (v > max) max = v; }
  if (min === Infinity) return [0,1];
  if (min !== max) return [min,max];
  if (min === 0) return [-1,1];
  const pad = Math.max(Math.abs(min) * 0.05, Number.MIN_VALUE);
  const lo = min - pad, hi = max + pad;
  return [Number.isFinite(lo) ? lo : min, Number.isFinite(hi) ? hi : max];
}
