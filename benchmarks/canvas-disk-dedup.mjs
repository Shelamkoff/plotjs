// Experimental renderer-only exact disk selection. Not imported by src/.
const MAX_UNIQUE=16384;
const negativeZero=Symbol('negative zero');
const key=value=>Object.is(value,-0)?negativeZero:value;
/**
 * Stable first-occurrence ordinals, or undefined when admission fails.
 * A bounded table is discarded before any native path is constructed.
 * Distinct binary64 values, including signed zeros, remain distinct.
 */
export function selectUniqueDisks(mark,maxUnique=MAX_UNIQUE){
 if(mark.type!=='dots'&&mark.type!=='circles')throw TypeError('Expected disk mark');
 if(!Number.isSafeInteger(maxUnique)||maxUnique<1||maxUnique>MAX_UNIQUE)throw RangeError('Invalid unique disk budget');
 const c=mark.coordinates,stride=mark.type==='dots'?2:3,count=c.length/stride;
 if(!Number.isSafeInteger(count)||count<1||count>0xffffffff)return undefined;
 if(stride===2&&(!Number.isFinite(mark.radius)||mark.radius<0))return undefined;
 const byX=new Map(),ordinals=new Uint32Array(Math.min(count,maxUnique));
 let size=0;
 for(let i=0;i<count;i++){
  const j=i*stride,x=c[j],y=c[j+1],r=stride===3?c[j+2]:mark.radius;
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(r)||r<0||!Number.isFinite(x+r)||!Number.isFinite(x-r))return undefined;
  const kx=key(x),ky=key(y),kr=key(r);
  let ys=byX.get(kx);
  if(!ys)byX.set(kx,ys=new Map());
  let radii=ys.get(ky);
  if(!radii)ys.set(ky,radii=new Set());
  if(radii.has(kr))continue;
  if(size===ordinals.length)return undefined;
  radii.add(kr);ordinals[size++]=i;
 }
 return size<count?ordinals.subarray(0,size):undefined;
}
