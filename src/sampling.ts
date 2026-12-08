import {ColumnarData,xAt,yAt} from './data.js';
import type {SeriesData} from './data.js';
import {createExactTriangleRank} from './affine-fallback.js';

export interface SamplingOptions {
  readonly algorithm:'min-max'|'lttb';
  /** Budget per contiguous non-null segment, not a global budget. */
  readonly maxPointsPerSegment:number;
}
export function validateSampling(options:SamplingOptions):void {
  const {algorithm,maxPointsPerSegment:n}=options;
  if(algorithm!=='min-max'&&algorithm!=='lttb')throw new TypeError('Unknown sampling algorithm');
  if(!Number.isSafeInteger(n)||n<(algorithm==='min-max'?4:3)||n>0xffffffff)throw new RangeError('Invalid sampling budget');
}
// Compute exact integer bucket boundaries even for large source arrays.
function bucketOffset(bucket:number,count:number,inner:number):number {
  const product=bucket*inner;
  return Number.isSafeInteger(product)?(product-product%count)/count:Number(BigInt(bucket)*BigInt(inner)/BigInt(count));
}
function minMax(data:SeriesData,start:number,end:number,budget:number):Uint32Array {
  const buckets=Math.floor((budget-2)/2),inner=end-start-2;
  const result=new Uint32Array(2*buckets+2);let out=0;
  result[out++]=start;
  for(let b=0;b<buckets;b++){
    const from=start+1+bucketOffset(b,buckets,inner),to=b===buckets-1?end-1:start+1+bucketOffset(b+1,buckets,inner);
    let min=from,max=from,lo=yAt(data,from)!,hi=lo;
    for(let i=from+1;i<to;i++){
      const v=yAt(data,i)!;
      if(v<lo){min=i;lo=v;}if(v>hi){max=i;hi=v;}
    }
    result[out++]=Math.min(min,max);if(min!==max)result[out++]=Math.max(min,max);
  }
  result[out++]=end-1;
  return result.subarray(0,out);
}
// Unit-space normalization is an affine transformation. Opposite-sign
// binary64 extrema may overflow max-min; halving both differences avoids it.
function normalizer(lo:number,hi:number):(v:number)=>number {
  if(lo===hi)return ()=>0;
  const span=hi-lo;
  if(Number.isFinite(span))return v=>(v-lo)/span;
  const half=hi/2-lo/2;return v=>(v/2-lo/2)/half;
}
/** Choose a small exact power-of-two lattice for the endpoints of
 * one axis. Scaling upwards by a power of two is exact when finite.
 * Unsupported exponents or unsafe integers disable the certificate. */
function lineAxis(a:number,b:number):readonly [scale:number,anchor:number,delta:number]|undefined {
  const max=Number.MAX_SAFE_INTEGER;
  for(let i=0,scale=1;i<=52;i++,scale*=2){
    const first=a*scale,last=b*scale;
    if(Math.abs(first)>max||Math.abs(last)>max)return undefined;
    if(Number.isSafeInteger(first)&&Number.isSafeInteger(last)){
      const delta=last-first;
      return Number.isSafeInteger(delta)?[scale,first,delta]:undefined;
    }
  }
  return undefined;
}
/** Prove zero original-coordinate cross product without rounded
 * cancellation. Independent exact axis scales preserve collinearity.
 * A failed certificate says nothing about geometric collinearity;
 * the usual LTTB ranking remains authoritative in that case. */
function lineCertificate(ax:number,ay:number,bx:number,by:number):((x:number,y:number)=>boolean)|undefined {
  // A constant axis is handled by the ordinary extent scan. Coincident
  // endpoints cannot define a nonconstant line.
  if(ax===bx||ay===by)return undefined;
  const xs=lineAxis(ax,bx),ys=lineAxis(ay,by);
  if(xs===undefined||ys===undefined)return undefined;
  const [scaleX,anchorX,dx]=xs,[scaleY,anchorY,dy]=ys;
  // Reduce the direction by its positive integer gcd. All operands
  // and remainders are exact safe integers, so the line is unchanged.
  let a=Math.abs(dx),b=Math.abs(dy);
  while(b!==0){const r=a%b;a=b;b=r;}
  const ux=dx/a,uy=dy/a;
  return (x:number,y:number)=>{
    const sx=x*scaleX,sy=y*scaleY,u=sx-anchorX,v=sy-anchorY;
    if(!Number.isSafeInteger(sx)||!Number.isSafeInteger(sy)||!Number.isSafeInteger(u)||!Number.isSafeInteger(v))return false;
    const p=u*uy,q=v*ux;
    return Number.isSafeInteger(p)&&Number.isSafeInteger(q)&&p===q;
  };
}
function lttb(data:SeriesData,start:number,end:number,budget:number):Uint32Array {
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  let line=lineCertificate(xAt(data,start),yAt(data,start)!,xAt(data,end-1),yAt(data,end-1)!);
  for(let i=start;i<end;i++){
    const x=xAt(data,i),y=yAt(data,i)!;
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    if(line!==undefined&&!line(x,y))line=undefined;
  }
  const buckets=budget-2,inner=end-start-2;
  const boundary=(b:number)=>b>=buckets?end-1:start+1+bucketOffset(b,buckets,inner);
  const result=new Uint32Array(budget);result[0]=start;result[budget-1]=end-1;
  // Every original row on one certified line, including every exact
  // next-bucket mean, gives zero area. Constant axes imply the same
  // result. Preserve the earliest candidate of each existing bucket.
  if(minX===maxX||minY===maxY||line!==undefined){
    for(let b=0;b<buckets;b++)result[b+1]=boundary(b);
    return result;
  }
  const nx=normalizer(minX,maxX),ny=normalizer(minY,maxY);
  let ax=nx(xAt(data,start)),ay=ny(yAt(data,start)!);
  for(let b=0;b<buckets;b++){
    const from=boundary(b),to=boundary(b+1),nextTo=b===buckets-1?end:boundary(b+2);
    if(to-from===1){
      result[b+1]=from;ax=nx(xAt(data,from));ay=ny(yAt(data,from)!);continue;
    }
    const count=nextTo-to;
    let cx=0,cy=0;
    for(let i=to;i<nextTo;i++){cx+=nx(xAt(data,i));cy+=ny(yAt(data,i)!);}
    cx/=count;cy/=count;
    let chosen=from,best=-1,second=-1,bx=0,by=0;
    for(let i=from;i<to;i++){
      const x=nx(xAt(data,i)),y=ny(yAt(data,i)!);
      const area=Math.abs((x-ax)*(cy-ay)-(cx-ax)*(y-ay));
      if(area>best){second=best;chosen=i;best=area;bx=x;by=y;}
      else if(area>second)second=area;
    }
    // Normalized coordinates lie in [0,1]. Allow for rounded
    // normalization, differences/products, naive next-bucket sums,
    // division by count, and the final difference of two areas.
    // The absolute margin is deliberately wider than those error
    // bounds (count <= 2^32-1). Only separated candidates can be
    // rejected; no rounded tie is allowed to decide the true winner.
    const margin=2**-42+count*2**-48;
    if(best-second<=margin){
      const previous=result[b]!;
      function* centroid():IterableIterator<readonly [number,number]> {
        for(let i=to;i<nextTo;i++)yield [xAt(data,i),yAt(data,i)!];
      }
      const rank=createExactTriangleRank(xAt(data,previous),yAt(data,previous)!,centroid());
      for(let i=from;i<to;i++){
        const rawX=xAt(data,i),rawY=yAt(data,i)!,x=nx(rawX),y=ny(rawY);
        const area=Math.abs((x-ax)*(cy-ay)-(cx-ax)*(y-ay));
        if(best-area<=margin&&rank(rawX,rawY)){chosen=i;bx=x;by=y;}
      }
    }
    result[b+1]=chosen;ax=bx;ay=by;
  }
  return result;
}
/** Internal: a validated non-null segment. Undefined means retain every row. */
export function sampleSegment(data:SeriesData,start:number,end:number,options:SamplingOptions|undefined):Uint32Array|undefined {
  if(options===undefined||end-start<=options.maxPointsPerSegment)return undefined;
  return options.algorithm==='min-max'?minMax(data,start,end,options.maxPointsPerSegment):lttb(data,start,end,options.maxPointsPerSegment);
}
/** Original source indices in order, including one null per missing run. */
export function sampleIndices(data:SeriesData,options:SamplingOptions):Uint32Array {
  validateSampling(options);
  if(!(data instanceof ColumnarData)&&!Array.isArray(data))throw new TypeError('Expected point array or ColumnarData');
  if(data.length>0xffffffff)throw new RangeError('Source exceeds index capacity');
  if(!(data instanceof ColumnarData))for(const p of data){if(!p||!Number.isFinite(p.x)||(p.y!==null&&!Number.isFinite(p.y)))throw new RangeError('Invalid sample row');}
  const selected:number[]=[];
  let i=0;
  while(i<data.length){
    const start=i;
    if(yAt(data,i)===null){
      selected.push(i++);while(i<data.length&&yAt(data,i)===null)i++;
    }else{
      while(i<data.length&&yAt(data,i)!==null)i++;
      const indices=sampleSegment(data,start,i,options);
      if(indices)for(const index of indices)selected.push(index);
      else for(let j=start;j<i;j++)selected.push(j);
    }
  }
  return Uint32Array.from(selected);
}
