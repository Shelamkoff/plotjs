/** Rare-path exact arithmetic for finite binary64 affine extrapolation.
 * Every operand is a dyadic rational; a quotient need not be dyadic.
 * Round the final quotient to nearest binary64, ties to even. Keep the
 * established floating-point operation order on the ordinary fast path. */
interface Dyadic {readonly n:bigint;readonly e:number}
const scratch=new DataView(new ArrayBuffer(8));
const SIGN=1n<<63n,FRACTION=(1n<<52n)-1n,HIDDEN=1n<<52n;
function decode(value:number):Dyadic {
  scratch.setFloat64(0,value);
  const bits=scratch.getBigUint64(0),exponent=Number((bits>>52n)&2047n);
  const significand=(bits&FRACTION)|(exponent===0?0n:HIDDEN);
  return {n:(bits&SIGN)!==0n?-significand:significand,e:exponent===0?-1074:exponent-1075};
}
function add(a:Dyadic,b:Dyadic):Dyadic {
  const e=Math.min(a.e,b.e);
  return {n:(a.n<<BigInt(a.e-e))+(b.n<<BigInt(b.e-e)),e};
}
function subtract(a:Dyadic,b:Dyadic):Dyadic {return add(a,{n:-b.n,e:b.e});}
function multiply(a:Dyadic,b:Dyadic):Dyadic {return {n:a.n*b.n,e:a.e+b.e};}
function roundQuotient(n:bigint,d:bigint,e:number):number {
  if(n===0n)return 0;
  const negative=(n<0n)!==(d<0n);
  if(n<0n)n=-n;if(d<0n)d=-d;
  // floor(log2(n/d)) by integer comparison, without rounded Number ratios.
  let ratioExponent=n.toString(2).length-d.toString(2).length;
  if(ratioExponent>=0?n<(d<<BigInt(ratioExponent)):(n<<BigInt(-ratioExponent))<d)ratioExponent--;
  const exponent=ratioExponent+e;
  if(exponent>1023)return negative?-Infinity:Infinity;
  if(exponent< -1075)return negative?-0:0;
  const unit=Math.max(-1074,exponent-52),shift=e-unit;
  if(shift>=0)n<<=BigInt(shift);else d<<=BigInt(-shift);
  let rounded=n/d;
  const twiceRemainder=(n%d)<<1n;
  if(twiceRemainder>d||(twiceRemainder===d&&(rounded&1n)!==0n))rounded++;
  // rounded has at most 54 bits, including the exact power-of-two carry.
  // This multiplication is exact for every finite representable result.
  const value=Number(rounded)*2**unit;
  return negative?-value:value;
}
function affineQuotient(value:number,a:number,b:number,c:number,d:number):readonly [Dyadic,Dyadic] {
  const aa=decode(a),cc=decode(c);
  const denominator=subtract(decode(b),aa);
  const numerator=add(multiply(cc,denominator),multiply(subtract(decode(d),cc),subtract(decode(value),aa)));
  return [numerator,denominator];
}
/** Internal: all operands are finite, a !== b (either orientation).
 * No caller-supplied BigInts or unbounded shifts. */
export function exactAffine(value:number,a:number,b:number,c:number,d:number):number {
  const [numerator,denominator]=affineQuotient(value,a,b,c,d);
  return roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e);
}


/** Exact division rounded to the integral time lattice (nearest,
 * ties toward +Infinity), without a preceding binary64 rounding. */
function roundEpoch(numerator:Dyadic,denominator:Dyadic):number {
  const shift=numerator.e-denominator.e;
  let n=numerator.n,d=denominator.n;
  if(shift>=0)n<<=BigInt(shift);else d<<=BigInt(-shift);
  if(d<0n){n=-n;d=-d;}
  let q=n/d,r=n%d;
  if(r<0n){q--;r+=d;}
  return Number(q+((r<<1n)>=d?1n:0n));
}
/** Round an affine inverse directly to the integer millisecond lattice.
 * All inputs are finite and a !== b. The destination is a Date domain. */
export function exactEpochAffine(value:number,a:number,b:number,c:number,d:number):number {
  const [numerator,denominator]=affineQuotient(value,a,b,c,d);
  return roundEpoch(numerator,denominator);
}
/** Internal: exact affine viewport transformation in data coordinates.
 * Avoid losing a small visible interval by normalizing it against an
 * unrelated enormous full domain. All operands are validated finite
 * binary64 values, the factor is positive and the domains ascend.
 * Keep the original domain if the rounded result would collapse. */
export function exactViewportBounds(full:readonly [number,number],domain:readonly [number,number],
  factor:number,sourceFraction:number,targetFraction:number,time:boolean):readonly [number,number] {
  const a=decode(domain[0]),width=subtract(decode(domain[1]),a),f=decode(factor);
  const lower=multiply(decode(full[0]),f),upper=multiply(decode(full[1]),f);
  if(subtract(subtract(upper,lower),width).n<=0n)return full;
  // Numerators share the positive factor denominator. Clamp the start
  // before rounding either endpoint; never compute an overflowing span.
  const ceiling=subtract(upper,width);
  let start=subtract(multiply(add(a,multiply(width,decode(sourceFraction))),f),multiply(width,decode(targetFraction)));
  if(subtract(start,lower).n<0n)start=lower;
  else if(subtract(start,ceiling).n>0n)start=ceiling;
  const end=add(start,width);
  const round=(value:Dyadic)=>time?roundEpoch(value,f):roundQuotient(value.n,f.n,value.e-f.e);
  const lo=round(start),hi=round(end);
  return lo<hi?[lo,hi]:domain;
}


/** Exact combination of finite binary64 log-span and gesture coefficients.
 * The transcendental span itself is approximate; only the algebra on
 * those observed operands is exact. Return offsets relative to the old
 * lower and upper endpoints respectively, not absolute logarithms. */
export function relativeLogOffsets(width:number,factor:number,source:number,target:number):readonly [number,number] {
  const w=decode(width),f=decode(factor);
  const start=multiply(w,subtract(multiply(f,decode(source)),decode(target)));
  const end=add(start,multiply(w,subtract(decode(1),f)));
  return [roundQuotient(start.n,f.n,start.e-f.e),roundQuotient(end.n,f.n,end.e-f.e)];
}


/** Absolute virtual log anchor residual in logical pixels, rounded
 * once. All arguments are finite; oriented source/destination pixel
 * pairs and their corresponding log spans are nonzero. The observed
 * relative logarithms are approximate, but no rounding of the virtual
 * source fraction, projected coordinate or cancellation at the target
 * precedes the final division. */
export function exactLogAnchorResidual(origin:number,sourceSpan:number,candidateSpan:number,sourcePosition:number,
  sourceRange:readonly [number,number],range:readonly [number,number],target:number):number {
  const sourceStart=decode(sourceRange[0]),candidateStart=decode(range[0]);
  const sourcePixels=subtract(decode(sourceRange[1]),sourceStart),candidatePixels=subtract(decode(range[1]),candidateStart);
  const relative=add(multiply(decode(origin),sourcePixels),
    multiply(decode(sourceSpan),subtract(decode(sourcePosition),sourceStart)));
  const denominator=multiply(sourcePixels,decode(candidateSpan));
  const numerator=add(multiply(subtract(candidateStart,decode(target)),denominator),multiply(candidatePixels,relative));
  return Math.abs(roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e));
}
