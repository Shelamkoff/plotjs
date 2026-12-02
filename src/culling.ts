import {xAt} from './data.js';
import type {SeriesData} from './data.js';
import type {SeriesContext} from './series.js';
import {UnrepresentableProjectionError} from './viewport.js';

type Segment = readonly [start:number,end:number];

// Find the first index satisfying a monotone predicate. All indexes are
// ordinary numbers: bitwise midpoint arithmetic truncates large arrays.
function lowerBound(start:number,end:number,test:(i:number)=>boolean):number {
  while(start<end){
    const mid=start+Math.floor((end-start)/2);
    if(test(mid))end=mid;else start=mid+1;
  }
  return start;
}

/** A conservative X window for an original non-null run. Retains the
 * vertices in a stroke/radius guard band and one neighbor on each side.
 * Nonmonotone runs cannot safely use a contiguous window. */
export function trimSegment(data:SeriesData,start:number,end:number,context:SeriesContext,ascending?:boolean):Segment {
  if(start===end)return [start,end];
  const [lo,hi]=context.x.domain,[left,right]=context.x.range;
  const first=xAt(data,start),last=xAt(data,end-1);
  // No optimization needed if both endpoints are visible; this also
  // conservatively retains nonmonotone runs with visible endpoints.
  if(first>=lo&&first<=hi&&last>=lo&&last<=hi)return [start,end];
  if(ascending===false)return [start,end];
  if(ascending===undefined)for(let i=start+1;i<end;i++)if(xAt(data,i)<xAt(data,i-1))return [start,end];
  // The two native renderers use round joins and butt caps. One logical
  // pixel of additional guard is reserved for ordinary edge antialiasing.
  const margin=(end-start===1?context.style.radius:context.style.lineWidth/2)+1;
  const leftGuard=left-margin,rightGuard=right+margin;
  // Probes may be arbitrarily far outside a tiny viewport. Only guard
  // classification may use a signed infinity; actual retained vertices
  // still require a finite projection.
  function probe(x:number):number {
    try{return context.x.map(x);}catch(error){
      // If the guard is wider than the plot, an overflowing unit fraction
      // does not prove that the point is beyond it (tiny pixel ranges).
      if(error instanceof UnrepresentableProjectionError&&margin<=right-left&&Number.isFinite(leftGuard)&&Number.isFinite(rightGuard))return x<lo?-Infinity:Infinity;
      throw error;
    }
  }
  const a=lowerBound(start,end,i=>{
    const x=xAt(data,i);return x>=lo||probe(x)>=leftGuard;
  });
  const b=lowerBound(a,end,i=>{
    const x=xAt(data,i);return x>hi&&probe(x)>rightGuard;
  });
  // All points on a single side, outside the stroke/marker guard band.
  if(a===b&&(a===start||a===end))return [start,start];
  // Even a segment with no visible sample can cross the entire plot.
  // Retain original neighboring vertices, never manufacture a dot from
  // a multi-point run or join two distinct runs.
  return [Math.max(start,a-1),Math.min(end,b+1)];
}
