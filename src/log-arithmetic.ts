import {exactAffine} from './affine-fallback.js';

const MIN_NORMAL=2**-1022;
// Relative logarithms preserve precision for nearly coincident positive endpoints.
export function logDistance(a: number, b: number): number {
  if(b<a)return -logDistance(b,a);
  const relative = (b-a)/a;
  return Number.isFinite(relative) ? Math.log1p(relative) : Math.log(b)-Math.log(a);
}
// Used only for the rare shift whose exponential cannot be safely
// materialized as a normal binary64 factor. The split ln(2) keeps the
// range reduction accurate at the ends of the positive binary64 range.
const LOG_BITS=new DataView(new ArrayBuffer(8));
const LN2_HI=6.93147180369123816490e-01,LN2_LO=1.90821492927058770002e-10;
/** Internal: positive finite base and finite shift within the full binary64 log span. */
export function scaledLogShift(value:number,delta:number):number {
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
