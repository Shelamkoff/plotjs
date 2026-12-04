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
/** Internal: all operands are finite, a < b. No caller-supplied BigInts,
 * decimal parsing or unbounded shifts: exponents come only from binary64. */
export function exactAffine(value:number,a:number,b:number,c:number,d:number):number {
  const aa=decode(a),cc=decode(c);
  const denominator=subtract(decode(b),aa);
  const numerator=add(multiply(cc,denominator),multiply(subtract(decode(d),cc),subtract(decode(value),aa)));
  return roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e);
}
