import {ColumnarData,xAt,yAt} from './data.js';
import type {SeriesData} from './data.js';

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
function lttb(data:SeriesData,start:number,end:number,budget:number):Uint32Array {
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(let i=start;i<end;i++){
    const x=xAt(data,i),y=yAt(data,i)!;
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  const nx=normalizer(minX,maxX),ny=normalizer(minY,maxY);
  const buckets=budget-2,inner=end-start-2;
  const boundary=(b:number)=>b>=buckets?end-1:start+1+bucketOffset(b,buckets,inner);
  const result=new Uint32Array(budget);result[0]=start;
  let ax=nx(xAt(data,start)),ay=ny(yAt(data,start)!);
  for(let b=0;b<buckets;b++){
    const from=boundary(b),to=boundary(b+1),nextTo=b===buckets-1?end:boundary(b+2);
    let cx=0,cy=0;
    for(let i=to;i<nextTo;i++){cx+=nx(xAt(data,i));cy+=ny(yAt(data,i)!);}
    cx/=nextTo-to;cy/=nextTo-to;
    let chosen=from,best=-1,bx=0,by=0;
    for(let i=from;i<to;i++){
      const x=nx(xAt(data,i)),y=ny(yAt(data,i)!);
      const area=Math.abs((x-ax)*(cy-ay)-(cx-ax)*(y-ay));
      if(area>best){chosen=i;best=area;bx=x;by=y;}
    }
    result[b+1]=chosen;ax=bx;ay=by;
  }
  result[budget-1]=end-1;return result;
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
