export type Bounds = readonly [number, number];
/** Strict, numeric projection; both bounds are inclusive. */
export interface NumericScale {
  readonly domain: Bounds;
  readonly range: Bounds;
  map(value: number): number;
  invert(position: number): number;
  ticks(count?: number): readonly number[];
}
export function validateTickCount(count: number): void {
  if (!Number.isInteger(count) || count < 2 || count > 1000) throw new RangeError('Tick count must be an integer in [2,1000]');
}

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

export class LinearScale implements NumericScale {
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
    validateTickCount(count);
    const result: number[] = [];
    const [a,b] = this.domain;
    for (let i=0;i<count;i++) {
      const v = interpolate(a,b,i/(count-1));
      if (result.length === 0 || v > result[result.length-1]!) result.push(v);
    }
    return result;
  }
}

// Parse the shortest round-trip decimal spelling, not an already rounded
// subtraction or quotient of binary64 values. The shared decimal unit
// spans at most the finite binary64 exponent range plus three places.
function decimalParts(value:number):readonly [bigint,number] {
  const [mantissa='',exponent='0']=String(value).split('e');
  const dot=mantissa.indexOf('.');
  const places=dot<0?0:mantissa.length-dot-1;
  return [BigInt(mantissa.replace('.','')),Number(exponent)-places];
}
function floorDiv(a:bigint,b:bigint):bigint {
  const quotient=a/b;
  return a<0n&&a%b!==0n?quotient-1n:quotient;
}
/** Opt-in decimal 1/2/5 grid within an unchanged ascending linear domain.
 * Count is an upper bound; if fewer than two distinct binary64 grid
 * values survive, use ordinary evenly subdivided ticks. */
export function niceLinearTicks(domain:Bounds,count=5):readonly number[] {
  validateTickCount(count);
  const scale=new LinearScale(domain,[0,1]);
  const [a,b]=scale.domain,[an,ae]=decimalParts(a),[bn,be]=decimalParts(b);
  // Three extra decimal places suffice for division by at most 999.
  const unit=Math.min(ae,be)-3;
  const lo=an*10n**BigInt(ae-unit),hi=bn*10n**BigInt(be-unit);
  const intervals=BigInt(count-1),span=hi-lo,target=(span+intervals-1n)/intervals;
  const decade=10n**BigInt(target.toString().length-1);
  const step=target<=decade?decade:target<=2n*decade?2n*decade:target<=5n*decade?5n*decade:10n*decade;
  const first=-floorDiv(-lo,step),last=floorDiv(hi,step);
  const result:number[]=[];
  // Exact integer ordinals avoid overflowing the span, unsafe lattice
  // indices, repeated float addition and drifting decimal fractions.
  for(let k=first;k<=last;k++){
    const value=Number(String(k*step)+'e'+unit);
    if(Number.isFinite(value)&&value>=a&&value<=b&&(!result.length||value>result[result.length-1]!))result.push(value);
  }
  return result.length>=2?result:scale.ticks(count);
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

// Relative logarithms preserve precision for nearly coincident positive endpoints.
function logDistance(a: number, b: number): number {
  const relative = (b-a)/a;
  return Number.isFinite(relative) ? Math.log1p(relative) : Math.log(b)-Math.log(a);
}
export class LogScale implements NumericScale {
  readonly domain: Bounds;
  readonly range: Bounds;
  readonly #span: number;
  readonly #unit: LinearScale;
  constructor(domain: Bounds, range: Bounds) {
    const [a,b]=domain;
    if (!(Number.isFinite(a)&&Number.isFinite(b)&&a>0&&a<b)) throw new RangeError('Log domain must be positive, finite and ascending');
    this.#span=logDistance(a,b);
    this.#unit=new LinearScale([0,1],range);
    this.domain=Object.freeze([a,b] as const);
    this.range=this.#unit.range;
    Object.freeze(this);
  }
  map(value: number): number {
    const [a,b]=this.domain;
    if (!Number.isFinite(value)||value<a||value>b) throw new RangeError('Value outside log domain');
    const t=value===a?0:value===b?1:Math.min(1,Math.max(0,logDistance(a,value)/this.#span));
    return this.#unit.map(t);
  }
  #at(t:number):number {
    const [a,b]=this.domain;
    if(t===0)return a;if(t===1)return b;
    const delta=this.#span*t;
    // Each exponential factor is bounded and nondecreasing in delta.
    // expm1 preserves tiny relative changes, even for adjacent endpoints.
    const first=Math.min(delta,700),second=Math.min(delta-first,700);
    const value=(a+a*Math.expm1(first))*Math.exp(second)*Math.exp(delta-first-second);
    return Math.max(a,Math.min(b,value));
  }
  invert(position:number):number {return this.#at(this.#unit.invert(position));}
  ticks(count=5):readonly number[] {
    validateTickCount(count);
    const result:number[]=[];
    for(let i=0;i<count;i++) {const v=this.#at(i/(count-1));if(!result.length||v>result[result.length-1]!)result.push(v);}
    return result;
  }
}
const DATE_LIMIT=8_640_000_000_000_000;
export function validateEpoch(value:number):void {
  if(!Number.isInteger(value)||Math.abs(value)>DATE_LIMIT)throw new RangeError('Expected integral UTC epoch milliseconds in Date range');
}
export class TimeScale implements NumericScale {
  readonly domain:Bounds;
  readonly range:Bounds;
  readonly #linear:LinearScale;
  constructor(domain:Bounds,range:Bounds) {
    validateEpoch(domain[0]);validateEpoch(domain[1]);
    this.#linear=new LinearScale(domain,range);this.domain=this.#linear.domain;this.range=this.#linear.range;
    Object.freeze(this);
  }
  map(value:number):number {validateEpoch(value);return this.#linear.map(value);}
  invert(position:number):number {return Math.round(this.#linear.invert(position))||0;}
  ticks(count=5):readonly number[] {
    const result:number[]=[];
    for(const n of this.#linear.ticks(count)){const v=Math.round(n)||0;if(!result.length||v>result[result.length-1]!)result.push(v);}
    return result;
  }
}
