import {exactAffine,exactEpochAffine} from './affine-fallback.js';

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

// Direction-specific policy chosen once, not from mutable data.
const MIN_NORMAL=2**-1022;
const CANCELLATION_RATIO=2**-26;
type AffineMode=0|1|2;
function affineMode(a:number,b:number,c:number,d:number):AffineMode {
  const sourceSpan=Math.abs(b-a),targetSpan=Math.abs(d-c);
  // For a sign-crossing destination, even an ordinary-looking unit
  // fraction can lose the entire answer through cancellation.
  if(!Number.isFinite(sourceSpan)||!Number.isFinite(targetSpan)||
    sourceSpan<MIN_NORMAL||targetSpan<MIN_NORMAL||
    (c<0&&d>0)||(c>0&&d<0))return 2;
  // Use the smaller-magnitude endpoint as the origin on a range that
  // descends toward zero, preventing cancellation near its end.
  return Math.abs(d)<Math.abs(c)*CANCELLATION_RATIO?1:0;
}
/** Only modes 0/1 enter here: the source and destination differences
 * are finite normal numbers, with no strictly sign-crossing output.
 * Preserve the preceding fraction, multiplication, addition and clamp
 * order; never replace the division with a rounded reciprocal. */
function finiteAffine(value:number,a:number,b:number,c:number,d:number):number {
  const t=(value-a)/(b-a);
  // An interior fraction can underflow even though the final output
  // is representable. Keep exact recovery, including reversed inputs.
  if(t<MIN_NORMAL)return exactAffine(value,a,b,c,d);
  if(t===1)return d;
  return Math.min(Math.max(c,d),Math.max(Math.min(c,d),c+(d-c)*t));
}
function strictAffine(value:number,a:number,b:number,c:number,d:number,mode:AffineMode):number {
  if(value===a)return c;
  if(value===b)return d;
  if(mode===2)return exactAffine(value,a,b,c,d);
  return mode===1?finiteAffine(value,b,a,d,c):finiteAffine(value,a,b,c,d);
}

export class LinearScale implements NumericScale {
  readonly domain: Bounds;
  readonly range: Bounds;
  // Frozen public tuples are retained for the API, but the hot path
  // need not iterate/index them for each projected datum.
  readonly #a:number;
  readonly #b:number;
  readonly #c:number;
  readonly #d:number;
  readonly #mapMode:AffineMode;
  readonly #invertMode:AffineMode;

  constructor(domain: Bounds, range: Bounds) {
    const [a,b] = domain; const [c,d] = range;
    for (const n of [a,b,c,d]) finite(n);
    if (!(a < b) || c === d) throw new RangeError('Domain must ascend and range must not be constant');
    this.domain = Object.freeze([a,b] as const);
    this.range = Object.freeze([c,d] as const);
    this.#a=a;this.#b=b;this.#c=c;this.#d=d;
    this.#mapMode=affineMode(a,b,c,d);this.#invertMode=affineMode(c,d,a,b);
    Object.freeze(this);
  }

  map(value: number): number {
    const a=this.#a,b=this.#b;
    finite(value);
    if (value < a || value > b) throw new RangeError('Value outside scale domain');
    return strictAffine(value,a,b,this.#c,this.#d,this.#mapMode);
  }

  invert(value: number): number {
    const a=this.#c,b=this.#d;
    finite(value);
    if (value < Math.min(a,b) || value > Math.max(a,b)) throw new RangeError('Value outside scale range');
    return strictAffine(value,a,b,this.#a,this.#b,this.#invertMode);
  }

  ticks(count = 5): readonly number[] {
    validateTickCount(count);
    const result: number[] = [];
    const a=this.#a,b=this.#b;
    const mode=affineMode(0,count-1,a,b);
    for (let i=0;i<count;i++) {
      const v = strictAffine(i,0,count-1,a,b,mode);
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
// Used only for the rare shift whose exponential cannot be safely
// materialized as a normal binary64 factor. The split ln(2) keeps the
// range reduction accurate at the ends of the positive binary64 range.
const LOG_BITS=new DataView(new ArrayBuffer(8));
const LN2_HI=6.93147180369123816490e-01,LN2_LO=1.90821492927058770002e-10;
function scaledLogShift(value:number,delta:number):number {
  if(delta===0)return value;
  if(Math.abs(delta)<=.5){
    const adjustment=Math.expm1(delta);
    // Near the subnormal lattice, do not round the displacement and
    // then add it to the base. Round their exact affine combination.
    if(value<2*MIN_NORMAL)return exactAffine(adjustment,0,1,value,2*value);
    return value+value*adjustment;
  }
  if(Math.abs(delta)<=700)return value*Math.exp(delta);
  const tiny=value<MIN_NORMAL;
  LOG_BITS.setFloat64(0,tiny?value*2**54:value);
  const high=LOG_BITS.getUint32(0);
  let exponent=(high>>>20)-1023-(tiny?54:0);
  LOG_BITS.setUint32(0,(high&0xfffff)|0x3ff00000);
  const k=Math.round(delta/Math.LN2),r=(delta-k*LN2_HI)-k*LN2_LO;
  let mantissa=LOG_BITS.getFloat64(0)*Math.exp(r);
  exponent+=k;
  if(mantissa<1){mantissa*=2;exponent--;}
  else if(mantissa>=2){mantissa*=.5;exponent++;}
  if(exponent>1023)return Infinity;
  if(exponent< -1075)return 0;
  // Scale into the subnormal lattice only at the final multiplication.
  return exponent>=-1022?mantissa*2**exponent:(mantissa*2**(exponent+54))*2**-54;
}
export class LogScale implements NumericScale {
  readonly domain: Bounds;
  readonly range: Bounds;
  readonly #a:number;
  readonly #b:number;
  readonly #c:number;
  readonly #d:number;
  readonly #span:number;
  readonly #midpoint:number;
  readonly #pixelMidpoint:number;
  readonly #mapMode:AffineMode;
  readonly #reverseMapMode:AffineMode;
  readonly #invertMode:AffineMode;
  readonly #reverseInvertMode:AffineMode;
  constructor(domain: Bounds, range: Bounds) {
    const [a,b]=domain,[c,d]=range;
    if (!(Number.isFinite(a)&&Number.isFinite(b)&&a>0&&a<b)) throw new RangeError('Log domain must be positive, finite and ascending');
    finite(c);finite(d);
    if(c===d)throw new RangeError('Domain must ascend and range must not be constant');
    this.#a=a;this.#b=b;this.#c=c;this.#d=d;
    this.#span=logDistance(a,b);
    this.#midpoint=Math.max(a,Math.min(b,scaledLogShift(a,this.#span*.5)));
    this.#mapMode=affineMode(0,1,c,d);this.#reverseMapMode=affineMode(0,1,d,c);
    this.#invertMode=affineMode(c,d,0,1);this.#reverseInvertMode=affineMode(d,c,0,1);
    this.#pixelMidpoint=strictAffine(.5,0,1,c,d,this.#mapMode);
    this.domain=Object.freeze([a,b] as const);
    this.range=Object.freeze([c,d] as const);
    Object.freeze(this);
  }
  map(value: number): number {
    const a=this.#a,b=this.#b,c=this.#c,d=this.#d;
    if (!Number.isFinite(value)||value<a||value>b) throw new RangeError('Value outside log domain');
    if(value===a)return c;if(value===b)return d;
    const t=logDistance(a,value)/this.#span;
    if(t<=.5){
      const p=strictAffine(Math.max(0,t),0,1,c,d,this.#mapMode);
      return c<d?Math.min(p,this.#pixelMidpoint):Math.max(p,this.#pixelMidpoint);
    }
    // Do not recover the upper distance as 1-t: it may have already
    // vanished in the rounded quotient even for a representable pixel.
    const u=Math.min(.5,Math.max(0,logDistance(value,b)/this.#span));
    const p=strictAffine(u,0,1,d,c,this.#reverseMapMode);
    return c<d?Math.max(p,this.#pixelMidpoint):Math.min(p,this.#pixelMidpoint);
  }
  #at(distance:number,upper:boolean):number {
    if(distance===0)return upper?this.#b:this.#a;
    const delta=this.#span*Math.min(.5,distance);
    if(upper)return Math.max(this.#midpoint,Math.min(this.#b,scaledLogShift(this.#b,-delta)));
    return Math.max(this.#a,Math.min(this.#midpoint,scaledLogShift(this.#a,delta)));
  }
  invert(position:number):number {
    const c=this.#c,d=this.#d;
    finite(position);
    if(position<Math.min(c,d)||position>Math.max(c,d))throw new RangeError('Value outside scale range');
    if(position===c)return this.#a;if(position===d)return this.#b;
    const t=strictAffine(position,c,d,0,1,this.#invertMode);
    // A rounded t===1 is not an endpoint test. Compute the reverse
    // fraction directly, including descending physical ranges.
    return t<=.5?this.#at(t,false):this.#at(strictAffine(position,d,c,0,1,this.#reverseInvertMode),true);
  }
  ticks(count=5):readonly number[] {
    validateTickCount(count);
    const result:number[]=[],last=count-1;
    for(let i=0;i<count;i++){
      const v=i<=last-i?this.#at(i/last,false):this.#at((last-i)/last,true);
      if(!result.length||v>result[result.length-1]!)result.push(v);
    }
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
  invert(position:number):number {
    const [a,b]=this.range,[c,d]=this.domain;
    finite(position);
    if(position<Math.min(a,b)||position>Math.max(a,b))throw new RangeError('Value outside scale range');
    if(position===a)return c||0;if(position===b)return d||0;
    return exactEpochAffine(position,a,b,c,d)||0;
  }
  ticks(count=5):readonly number[] {
    validateTickCount(count);
    const result:number[]=[],[a,b]=this.domain;
    for(let i=0;i<count;i++){
      const v=exactEpochAffine(i,0,count-1,a,b)||0;
      if(!result.length||v>result[result.length-1]!)result.push(v);
    }
    return result;
  }
}


const DAY_MS=86_400_000;
// Fixed UTC durations, aligned to the epoch except Monday-based weeks.
const CLOCK_STEPS=[
  1,2,5,10,20,50,100,200,500,
  1_000,2_000,5_000,10_000,15_000,30_000,
  60_000,120_000,300_000,600_000,900_000,1_800_000,
  3_600_000,7_200_000,10_800_000,21_600_000,43_200_000,
  DAY_MS,2*DAY_MS,7*DAY_MS,14*DAY_MS,
] as const;
const MONTH_STEPS=[
  1,2,3,6,12,24,60,120,240,600,1_200,2_400,6_000,12_000,
  24_000,60_000,120_000,240_000,600_000,1_200_000,2_400_000,
  6_000_000,12_000_000,
] as const;

/** UTC calendar grid, preserving the original time domain. Count is an
 * upper bound. Choose the finest supported grid with at least two ticks,
 * falling back to ordinary integral TimeScale ticks if none qualifies. */
export function calendarTimeTicks(domain:Bounds,count=5):readonly number[] {
  validateTickCount(count);
  const scale=new TimeScale(domain,[0,1]),[a,b]=scale.domain;
  // The full Date span can exceed Number.MAX_SAFE_INTEGER even though
  // every individual epoch value is an exact safe integer.
  const lo=BigInt(a),hi=BigInt(b),max=BigInt(count);
  for(const duration of CLOCK_STEPS){
    const step=BigInt(duration),anchor=duration>=7*DAY_MS?BigInt(4*DAY_MS):0n;
    const first=-floorDiv(anchor-lo,step),last=floorDiv(hi-anchor,step),n=last-first+1n;
    if(n<2n||n>max)continue;
    const ticks:number[]=[];
    for(let k=first;k<=last;k++)ticks.push(Number(anchor+k*step));
    return ticks;
  }
  const start=new Date(a),end=new Date(b);
  // Calendar month ordinals are small exact integers across the complete
  // ECMAScript Date range. Use astronomical year numbering (year 0).
  const startMonth=start.getUTCFullYear()*12+start.getUTCMonth();
  const firstMonth=startMonth+(start.getUTCDate()===1&&a%DAY_MS===0?0:1);
  const lastMonth=end.getUTCFullYear()*12+end.getUTCMonth();
  for(const step of MONTH_STEPS){
    const first=Math.ceil(firstMonth/step),last=Math.floor(lastMonth/step),n=last-first+1;
    if(n<2||n>count)continue;
    const ticks:number[]=[],date=new Date(0);
    for(let k=first;k<=last;k++){
      const ordinal=k*step,year=Math.floor(ordinal/12),month=ordinal-year*12;
      // Date.UTC treats years 0..99 as 1900..1999. setUTCFullYear
      // does not. Construct only boundaries already inside the domain.
      ticks.push(date.setUTCFullYear(year,month,1));
    }
    return ticks;
  }
  return scale.ticks(count);
}
