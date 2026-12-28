/** Rare-path exact arithmetic for finite binary64 affine extrapolation.
 * Every operand is a dyadic rational; a quotient need not be dyadic.
 * Round the final quotient to nearest binary64, ties to even. Keep the
 * established floating-point operation order on the ordinary fast path. */
interface Dyadic {readonly n:bigint;readonly e:number}
const ZERO:Dyadic=Object.freeze({n:0n,e:0});
const scratch=new DataView(new ArrayBuffer(8));
const SIGN=1n<<63n,FRACTION=(1n<<52n)-1n,HIDDEN=1n<<52n;
function decode(value:number):Dyadic {
  scratch.setFloat64(0,value);
  const bits=scratch.getBigUint64(0),exponent=Number((bits>>52n)&2047n);
  const significand=(bits&FRACTION)|(exponent===0?0n:HIDDEN);
  if(significand===0n)return ZERO;
  return {n:(bits&SIGN)!==0n?-significand:significand,e:exponent===0?-1074:exponent-1075};
}
function add(a:Dyadic,b:Dyadic):Dyadic {
  // A zero's exponent carries no information. Aligning a nonzero
  // significand with the former -1074 zero exponent could manufacture
  // thousands of redundant bits in otherwise ordinary geometry.
  if(a.n===0n)return b;
  if(b.n===0n)return a;
  if(a.e===b.e)return {n:a.n+b.n,e:a.e};
  if(a.e<b.e)return {n:a.n+(b.n<<BigInt(b.e-a.e)),e:a.e};
  return {n:(a.n<<BigInt(a.e-b.e))+b.n,e:b.e};
}
function subtract(a:Dyadic,b:Dyadic):Dyadic {
  if(b.n===0n)return a;
  if(a.n===0n)return {n:-b.n,e:b.e};
  if(a.e===b.e)return {n:a.n-b.n,e:a.e};
  return add(a,{n:-b.n,e:b.e});
}
function multiply(a:Dyadic,b:Dyadic):Dyadic {
  return a.n===0n||b.n===0n?ZERO:{n:a.n*b.n,e:a.e+b.e};
}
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
/** Round a nonnegative, nondecreasing n/d * 2^exponent sequence.
 * The denominator and exponent are fixed; the exact next-binade
 * threshold is an integer ceiling. Subnormals and the first normal
 * binade share the minimum quantum. Recompute the bit length only
 * when the exact quotient crosses the cached scale boundary.
 * Internal radial caller supplies d>0 and bounded finite angles. */
function monotoneRadialQuotient(d:bigint,exponent:number):(n:bigint)=>number {
  const denominatorBits=d.toString(2).length;
  let unit=-1074,quantum=Number.MIN_VALUE,shift=0n,divisor=d,threshold=0n;
  function prepare(nextUnit:number):void {
    unit=nextUnit;quantum=2**unit;
    shift=BigInt(Math.max(0,exponent-unit));
    divisor=exponent>=unit?d:d<<BigInt(unit-exponent);
    const k=unit+53-exponent;
    // n/d * 2^exponent >= 2^(unit+53) iff n reaches this
    // integer threshold. Do not truncate a fractional threshold.
    threshold=k>=0?d<<BigInt(k):((d-1n)>>BigInt(-k))+1n;
  }
  prepare(-1074);
  return (n:bigint)=>{
    if(n>=threshold){
      let ratioExponent=n.toString(2).length-denominatorBits;
      if(ratioExponent>=0?n<(d<<BigInt(ratioExponent)):(n<<BigInt(-ratioExponent))<d)ratioExponent--;
      prepare(Math.max(-1074,ratioExponent+exponent-52));
    }
    const scaled=n<<shift;
    let rounded=scaled/divisor;
    const twiceRemainder=(scaled-rounded*divisor)<<1n;
    if(twiceRemainder>divisor||(twiceRemainder===divisor&&(rounded&1n)!==0n))rounded++;
    // The integer has at most 54 bits including an exact carry.
    // In particular a carry into the next binade needs no re-rounding.
    return Number(rounded)*quantum;
  };
}

type RadialWeightRow={readonly value:number;readonly visible:boolean};
/** Exact raw-weight absolute boundary accumulator for an entire
 * selected radial scene. Form the numerator on one fixed exponent
 * lattice, adding turn*weight instead of rebuilding a dyadic product
 * and sum at every boundary. Binary64 inputs and maximum array length
 * bound integer size independently of n. */
export function createExactRadialBoundaries(data:readonly RadialWeightRow[],origin:number,turn:number):(value:number)=>number {
  let total=ZERO;
  for(const row of data){
    if(!row.visible||row.value===0)continue;
    total=add(total,decode(row.value));
  }
  if(total.n===0n)return ()=>origin;
  const start=decode(origin),angle=decode(turn),denominator=total.n;
  const exponent=start.n===0n?angle.e:Math.min(start.e,angle.e);
  const base=start.n===0n?0n:(start.n*denominator)<<BigInt(start.e-exponent);
  const angleShift=angle.e-exponent,quotient=monotoneRadialQuotient(denominator,exponent);
  let numerator=base;
  return (value:number)=>{
    const row=decode(value);
    // Each positive input was included in the exact total, so the
    // shift onto its lattice is nonnegative. Preserve zero calls too.
    if(row.n!==0n)numerator+=(angle.n*row.n)<<BigInt(angleShift+row.e-total.e);
    return quotient(numerator);
  };
}
/** Exact dyadic ranking, optionally seeded by the previous integer
 * incumbent. Both lanes compare the same unscaled determinant. */
/** Small integral coordinates need no binary64 significand padding.
 * This is an exact alternative encoding, not an arithmetic shortcut. */
function triangleCoordinate(value:number):Dyadic {
  return Number.isSafeInteger(value)?(value===0?ZERO:{n:BigInt(value),e:0}):decode(value);
}
/** Compare the same exact determinant as a linear form. Keep the
 * anchor-dependent constant and incumbent on one integer lattice.
 * Its exponent only decreases when a finer candidate term arrives. */
function dyadicTriangleRank(anchorX:Dyadic,anchorY:Dyadic,dx:Dyadic,dy:Dyadic,initial?:Dyadic):(x:number,y:number)=>boolean {
  const offset=subtract(multiply(dx,anchorY),multiply(anchorX,dy));
  let exponent=Math.min(offset.n===0n?Infinity:offset.e,initial===undefined||initial.n===0n?Infinity:initial.e);
  let constant=offset.n===0n?0n:offset.n<<BigInt(offset.e-exponent);
  let best=initial===undefined?-1n:initial.n===0n?0n:initial.n<<BigInt(initial.e-exponent);
  return (x:number,y:number)=>{
    const a=dy.n===0n?ZERO:triangleCoordinate(x),b=dx.n===0n?ZERO:triangleCoordinate(y);
    const p=a.n*dy.n,q=b.n*dx.n,pe=a.e+dy.e,qe=b.e+dx.e;
    const lower=Math.min(exponent,p===0n?Infinity:pe,q===0n?Infinity:qe);
    if(lower<exponent){
      if(exponent!==Infinity){
        const shift=BigInt(exponent-lower);
        constant<<=shift;
        if(best>0n)best<<=shift;
      }
      exponent=lower;
    }
    // Zero terms need no exponent conversion, including the initial
    // all-zero lattice. Exact cancellation remains ordinary BigInt
    // subtraction, regardless of the magnitudes of the terms.
    // Subtract coefficients before alignment when both products share
    // an exponent. Exact cancellation leaves the translated constant;
    // neither cancelled nor already aligned terms need a BigInt shift.
    let cross:bigint;
    if(pe===qe&&p!==0n&&q!==0n){
      const difference=p-q;
      cross=difference===0n?constant:constant+(pe===exponent?difference:difference<<BigInt(pe-exponent));
    }else cross=constant+(p===0n?0n:p<<BigInt(pe-exponent))-(q===0n?0n:q<<BigInt(qe-exponent));
    const score=cross<0n?-cross:cross;
    if(score>best){
      best=score;return true;
    }
    return false;
  };
}
/** Rank the exact absolute displacement on one axis. A nonzero common
 * determinant factor cannot affect the order. Correctly rounded absolute
 * differences are monotone, even when they overflow to Infinity. Only
 * rounded ties on opposite sides require exact dyadic comparison. */
function axisTriangleRank(anchor:number):(value:number)=>boolean {
  let best=anchor,bestGap=-1,exactAnchor:Dyadic|undefined;
  return (value:number)=>{
    const gap=Math.abs(value-anchor);
    if(gap<bestGap)return false;
    if(gap===bestGap){
      if(value===best)return false;
      if((value>=anchor)===(best>=anchor)){
        if(value>=anchor?value<=best:value>=best)return false;
      }else{
        const a=exactAnchor??=triangleCoordinate(anchor);
        if(subtract(absDyadic(subtract(triangleCoordinate(value),a)),absDyadic(subtract(triangleCoordinate(best),a))).n<=0n)return false;
      }
    }
    best=value;bestGap=gap;return true;
  };
}
/** An exact zero displacement makes every candidate a true tie. */
function zeroTriangleRank():(x:number,y:number)=>boolean {
  let first=true;
  return ()=>{const result=first;first=false;return result;};
}
function axisAlignedTriangleRank(ax:number,ay:number,zeroX:boolean,zeroY:boolean):((x:number,y:number)=>boolean)|undefined {
  if(zeroX&&zeroY)return zeroTriangleRank();
  if(zeroX){const rank=axisTriangleRank(ax);return x=>rank(x);}
  if(zeroY){const rank=axisTriangleRank(ay);return (_x,y)=>rank(y);}
  return undefined;
}
/** A safe integer input and a safe integer result prove each
 * individual integer arithmetic operation is exact in binary64.
 * Check both products before subtraction, even when they cancel. */
function integerTriangleRank(ax:number,ay:number,dx:number,dy:number):(x:number,y:number)=>boolean {
  let best=-1,fallback:((x:number,y:number)=>boolean)|undefined;
  return (x:number,y:number)=>{
    if(fallback!==undefined)return fallback(x,y);
    const u=x-ax,v=y-ay,p=u*dy,q=dx*v,cross=p-q;
    if(Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&Number.isSafeInteger(u)&&Number.isSafeInteger(v)&&
       Number.isSafeInteger(p)&&Number.isSafeInteger(q)&&Number.isSafeInteger(cross)){
      const score=Math.abs(cross);
      if(score>best){best=score;return true;}
      return false;
    }
    // Promote exactly once, retaining the already ranked incumbent.
    fallback=dyadicTriangleRank(triangleCoordinate(ax),triangleCoordinate(ay),triangleCoordinate(dx),triangleCoordinate(dy),best<0?undefined:triangleCoordinate(best));
    return fallback(x,y);
  };
}

/** Rank original finite binary64 candidates against an exact centroid.
 * Multiply each determinant by the positive bucket count. Integer
 * sums and determinants stay on Number only while every intermediate
 * is a safe integer; otherwise promote without losing exact state. */
export function createExactTriangleRank(ax:number,ay:number,points:Iterable<readonly [number,number]>):(x:number,y:number)=>boolean {
  // Each raw centroid sum is independent of the anchor and other axis.
  // Undefined denotes a certified safe-integer partial sum; promote
  // only the affected axis, once, before losing any exact information.
  let integer=true,sx=0,sy=0,count=0;
  let sumX:Dyadic|undefined,sumY:Dyadic|undefined;
  for(const [x,y] of points){
    count++;
    if(integer){
      const nx=sx+x,ny=sy+y;
      if(Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&Number.isSafeInteger(nx)&&Number.isSafeInteger(ny)){
        sx=nx;sy=ny;continue;
      }
      integer=false;
    }
    if(sumX===undefined){
      const nx=sx+x;
      if(Number.isSafeInteger(x)&&Number.isSafeInteger(nx))sx=nx;
      else sumX=add(triangleCoordinate(sx),triangleCoordinate(x));
    }else sumX=add(sumX,triangleCoordinate(x));
    if(sumY===undefined){
      const ny=sy+y;
      if(Number.isSafeInteger(y)&&Number.isSafeInteger(ny))sy=ny;
      else sumY=add(triangleCoordinate(sy),triangleCoordinate(y));
    }else sumY=add(sumY,triangleCoordinate(y));
  }
  if(integer){
    if(Number.isSafeInteger(ax)&&Number.isSafeInteger(ay)){
      const px=count*ax,py=count*ay,dx=sx-px,dy=sy-py;
      if(Number.isSafeInteger(px)&&Number.isSafeInteger(py)&&Number.isSafeInteger(dx)&&Number.isSafeInteger(dy))return axisAlignedTriangleRank(ax,ay,dx===0,dy===0)??integerTriangleRank(ax,ay,dx,dy);
    }
  }
  const anchorX=triangleCoordinate(ax),anchorY=triangleCoordinate(ay),n=triangleCoordinate(count),dx=subtract(sumX??triangleCoordinate(sx),multiply(n,anchorX)),dy=subtract(sumY??triangleCoordinate(sy),multiply(n,anchorY));
  return axisAlignedTriangleRank(ax,ay,dx.n===0n,dy.n===0n)??dyadicTriangleRank(anchorX,anchorY,dx,dy);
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
  return anchorResidual(decode(origin),decode(sourceSpan),decode(candidateSpan),sourcePosition,sourceRange,range,target);
}

/** Keep the virtual data coordinate continuous even when it falls
 * between adjacent representable timestamps or numeric values. */
export function exactAffineAnchorResidual(source:readonly [number,number],candidate:readonly [number,number],
  sourcePosition:number,sourceRange:readonly [number,number],range:readonly [number,number],target:number):number {
  const a=decode(source[0]),c=decode(candidate[0]);
  return anchorResidual(subtract(a,c),subtract(decode(source[1]),a),subtract(decode(candidate[1]),c),
    sourcePosition,sourceRange,range,target);
}

function anchorResidual(origin:Dyadic,sourceSpan:Dyadic,candidateSpan:Dyadic,sourcePosition:number,
  sourceRange:readonly [number,number],range:readonly [number,number],target:number):number {
  const sourceStart=decode(sourceRange[0]),candidateStart=decode(range[0]);
  const sourcePixels=subtract(decode(sourceRange[1]),sourceStart),candidatePixels=subtract(decode(range[1]),candidateStart);
  const relative=add(multiply(origin,sourcePixels),
    multiply(sourceSpan,subtract(decode(sourcePosition),sourceStart)));
  const denominator=multiply(sourcePixels,candidateSpan);
  const numerator=add(multiply(subtract(candidateStart,decode(target)),denominator),multiply(candidatePixels,relative));
  return Math.abs(roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e));
}



/** Positive gap to the exact far rectangle edge. Inputs are finite. */
export function exactRectGap(position:number,origin:number,extent:number):number {
  const gap=subtract(subtract(decode(position),decode(origin)),decode(extent));
  return gap.n<=0n?0:roundQuotient(gap.n,1n,gap.e);
}

/** Error-free residual of a finite rounded sum, with FastTwoSum
 * magnitude ordering. Shared by exact-boundary admission filters. */
export function sumResidual(a:number,b:number,sum:number):number {
  return Math.abs(a)>=Math.abs(b)?b-(sum-a):a-(sum-b);
}

/** Largest representable radius not exceeding the nominal radius or
 * any exact clearance of the represented center. Intersect the exact
 * plot extent with its rounded physical far edge used by picking.
 * All supplied operands are finite, with nonnegative origin and limit. */
export function exactFittingRadius(x:number,y:number,width:number,height:number,cx:number,cy:number,limit:number):number {
  let allowed=decode(limit);
  for(const [origin,span,center] of [[x,width,cx],[y,height,cy]] as const){
    const o=decode(origin),c=decode(center);
    let far=add(o,decode(span));
    const roundedFar=origin+span;
    if(Number.isFinite(roundedFar)){
      const rounded=decode(roundedFar);
      if(subtract(rounded,far).n<0n)far=rounded;
    }
    for(const clearance of [subtract(c,o),subtract(far,c)]){
      if(subtract(clearance,allowed).n<0n)allowed=clearance;
    }
  }
  if(allowed.n<=0n)return 0;
  const radius=roundQuotient(allowed.n,1n,allowed.e);
  return subtract(decode(radius),allowed).n>0n?positiveFloat(positiveBits(radius)-1n):radius;
}

const POSITIVE_INFINITY_BITS=0x7ff0000000000000n;
function positiveBits(value:number):bigint {scratch.setFloat64(0,value);return scratch.getBigUint64(0);}
function positiveFloat(bits:bigint):number {scratch.setBigUint64(0,bits);return scratch.getFloat64(0);}
/** Midpoint between a finite positive encoding and its successor.
 * The successor is one quantum of the lower encoding, even at a
 * binade boundary, the normal/subnormal transition, or virtual 2^1024.
 * Construct the exact odd significand directly instead of decoding two
 * Numbers and aligning their exponents. Callers exclude Infinity. */
function midpointAfter(bits:bigint):Dyadic {
  const exponent=Number((bits>>52n)&2047n);
  const significand=(bits&FRACTION)|(exponent===0?0n:HIDDEN);
  return {n:(significand<<1n)|1n,e:exponent===0?-1075:exponent-1076};
}
function absDyadic(value:Dyadic):Dyadic {return value.n<0n?{n:-value.n,e:value.e}:value;}
function positiveGap(value:Dyadic):number {
  return value.n<=0n?0:Math.max(Number.MIN_VALUE,roundQuotient(value.n,1n,value.e));
}
function binaryExponent(value:Dyadic):number {
  if(value.n===0n)return -Infinity;
  return (value.n<0n?-value.n:value.n).toString(2).length-1+value.e;
}
/** Correctly round a positive distance with an exact rounding predicate.
 * The estimate usually lands within a few ULPs. At most 63 binary
 * comparisons are needed if the estimate is less accurate. */
function roundPositiveDistance(estimate:number,roundsAtMost:(bits:bigint)=>boolean):number {
  let bits=positiveBits(estimate);
  for(let i=0;i<4;i++){
    if(!roundsAtMost(bits)){bits++;continue;}
    if(bits!==0n&&roundsAtMost(bits-1n)){bits--;continue;}
    return Math.max(Number.MIN_VALUE,positiveFloat(bits));
  }
  let lo=0n,hi=POSITIVE_INFINITY_BITS;
  while(lo<hi){
    const mid=(lo+hi)>>1n;
    if(roundsAtMost(mid))hi=mid;else lo=mid+1n;
  }
  return Math.max(Number.MIN_VALUE,positiveFloat(lo));
}
/** Distance outside a closed disk, or inside an open radial hole.
 * Determine the side exactly from squared dyadic operands. Estimate
 * the positive gap by rationalization, then verify its rounding using
 * exact midpoint comparisons with the squared radius. Only exceptional
 * near-boundary/overflow queries use this bounded arithmetic. */
export function exactRadialGap(x:number,y:number,cx:number,cy:number,radius:number,inner:boolean):number {
  const dx=subtract(decode(x),decode(cx)),dy=subtract(decode(y),decode(cy)),r=decode(radius);
  // On a coordinate axis sqrt(dx^2+dy^2) is exactly |dx|+|dy|.
  // Retain original coordinate subtraction, not a rounded hypot.
  if(dx.n===0n||dy.n===0n){
    const norm=absDyadic(dx.n===0n?dy:dx);
    return positiveGap(inner?subtract(r,norm):subtract(norm,r));
  }
  const squared=add(multiply(dx,dx),multiply(dy,dy)),r2=multiply(r,r);
  const difference=inner?subtract(r2,squared):subtract(squared,r2);
  if(difference.n<=0n)return 0;
  // Normalize actual displacements, not absolute screen origins.
  const e=Math.max(binaryExponent(dx),binaryExponent(dy),binaryExponent(r));
  const unit=(v:Dyadic)=>roundQuotient(v.n,1n,v.e-e);
  const denominator=decode(Math.hypot(unit(dx),unit(dy))+unit(r));
  const estimate=roundQuotient(difference.n,denominator.n,difference.e-denominator.e-e);
  // A positive exact gap smaller than half a subnormal quantum still
  // must not be reported as containment at tolerance zero.
  function roundsAtMost(bits:bigint):boolean {
    if(bits===POSITIVE_INFINITY_BITS)return true;
    const midpoint=midpointAfter(bits);
    const edge=inner?subtract(r,midpoint):add(r,midpoint);
    if(inner&&edge.n<0n)return true;
    const edgeSquared=multiply(edge,edge);
    const cmp=inner?subtract(edgeSquared,squared).n:subtract(squared,edgeSquared).n;
    return cmp<0n||(cmp===0n&&(bits&1n)===0n);
  }
  return roundPositiveDistance(estimate,roundsAtMost);
}


/** Exact side of a ray using the finite observed direction components
 * and original point/center coordinates, before subtracting or scaling
 * coordinates into rounded binary64 displacements. */
export function exactRaySide(x:number,y:number,cx:number,cy:number,u:number,v:number):-1|0|1 {
  const dx=subtract(decode(x),decode(cx)),dy=subtract(decode(y),decode(cy));
  const cross=subtract(multiply(decode(u),dy),multiply(decode(v),dx)).n;
  return cross<0n?-1:cross>0n?1:0;
}
/** Square root of an exact nonnegative rational distance squared.
 * Round once, preserving strictly positive gaps below the subnormal
 * rounding threshold. The denominator is positive and nonzero. */
function roundedDistanceRoot(numerator:Dyadic,denominator:Dyadic):number {
  if(numerator.n===0n)return 0;
  const exponent=Math.floor((binaryExponent(numerator)-binaryExponent(denominator))/2);
  const unit=Math.sqrt(roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e-2*exponent));
  const estimate=exponent>1023?Infinity:exponent< -1075?0:exponent>=-1022?
    unit*2**exponent:(unit*2**(exponent+54))*2**-54;
  return roundPositiveDistance(estimate,bits=>{
    if(bits===POSITIVE_INFINITY_BITS)return true;
    const midpoint=midpointAfter(bits);
    const comparison=subtract(numerator,multiply(denominator,multiply(midpoint,midpoint))).n;
    return comparison<0n||(comparison===0n&&(bits&1n)===0n);
  });
}
/** Exact distance to the finite radial segment whose endpoints are
 * radius*direction relative to the center. Trigonometric components
 * are observed binary64 values, not arbitrary-precision sin/cos.
 * Use dot/norm to select the endpoint or interior projection without
 * rounding the parameter, endpoint or squared distance. */
export function exactSectorEdgeGap(x:number,y:number,cx:number,cy:number,u:number,v:number,inner:number,outer:number):number {
  const dx=subtract(decode(x),decode(cx)),dy=subtract(decode(y),decode(cy)),du=decode(u),dv=decode(v);
  const norm=add(multiply(du,du),multiply(dv,dv));
  const dot=add(multiply(dx,du),multiply(dy,dv));
  const lo=decode(inner),hi=decode(outer);
  let edge:Dyadic;
  if(subtract(dot,multiply(norm,lo)).n<=0n)edge=lo;
  else if(subtract(dot,multiply(norm,hi)).n>=0n)edge=hi;
  else{
    // A unit cardinal ray has exact unit norm. Its interior
    // distance is the absolute perpendicular displacement; avoid
    // squaring, square root and midpoint search entirely.
    if(v===0&&Math.abs(u)===1)return positiveGap(absDyadic(dy));
    if(u===0&&Math.abs(v)===1)return positiveGap(absDyadic(dx));
    const cross=subtract(multiply(du,dy),multiply(dv,dx));
    return roundedDistanceRoot(multiply(cross,cross),norm);
  }
  const ex=subtract(dx,multiply(edge,du)),ey=subtract(dy,multiply(edge,dv));
  return roundedDistanceRoot(add(multiply(ex,ex),multiply(ey,ey)),{n:1n,e:0});
}
