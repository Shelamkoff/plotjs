import type {HitGeometry} from './hit.js';

// Only long contiguous equal-geometry runs are indexed. Isolated duplicates
// and short runs need no extra metadata. Intervals use exact integer ordinals.
export const MIN_DUPLICATE_RUN=32;
export interface DuplicateRuns {
  /** Alternating inclusive start and exclusive end, in ascending draw order. */
  readonly ranges:readonly number[];
  /** Start of the final run, even if too short to appear in ranges. */
  readonly tailStart:number;
}
function sameGeometry(a:HitGeometry,b:HitGeometry):boolean {
  if(a.kind!==b.kind||!Object.is(a.x,b.x)||!Object.is(a.y,b.y))return false;
  switch(a.kind){
    case 'point':return true;
    case 'circle':return b.kind==='circle'&&Object.is(a.radius,b.radius);
    case 'rect':return b.kind==='rect'&&Object.is(a.width,b.width)&&Object.is(a.height,b.height);
    case 'sector':return b.kind==='sector'&&Object.is(a.innerRadius,b.innerRadius)&&Object.is(a.outerRadius,b.outerRadius)&&Object.is(a.startAngle,b.startAngle)&&Object.is(a.sweep,b.sweep);
  }
}
/** Internal, one-use builder. No geometry reference survives publication. */
export class DuplicateRunBuilder {
  constructor(private readonly ranges:number[]=[],private start=0,private last?:HitGeometry){}
  add(ordinal:number,geometry:HitGeometry):void {
    if(this.last!==undefined&&sameGeometry(this.last,geometry))return;
    if(this.last!==undefined&&ordinal-this.start>=MIN_DUPLICATE_RUN)this.ranges.push(this.start,ordinal);
    this.start=ordinal;this.last=geometry;
  }
  finish(end:number):DuplicateRuns {
    if(this.last!==undefined&&end-this.start>=MIN_DUPLICATE_RUN)this.ranges.push(this.start,end);
    return Object.freeze({ranges:Object.freeze(this.ranges),tailStart:this.last===undefined?end:this.start});
  }
}
/** Copy only qualifying intersections with [lo,hi). The old intervals
 * are sorted, disjoint and already satisfy the minimum length, so only
 * the first and last intersecting interval can become too short. */
function retainedDuplicateRanges(ranges:readonly number[],lo:number,hi:number):number[] {
  // Avoid binary-search overhead for the common short metadata list.
  if(ranges.length<=32){
    const result:number[]=[];
    for(let i=0;i<ranges.length;i+=2){
      const from=Math.max(lo,ranges[i]!),to=Math.min(hi,ranges[i+1]!);
      if(to-from>=MIN_DUPLICATE_RUN)result.push(from,to);
    }
    return result;
  }
  if(hi-lo<MIN_DUPLICATE_RUN)return [];
  let first=firstRunEndingAfter(ranges,lo),last=ranges.length/2;
  // Locate the first interval starting at or beyond the resumed tail.
  let left=first;
  while(left<last){
    const mid=left+Math.floor((last-left)/2);
    if(ranges[mid*2]!<hi)left=mid+1;else last=mid;
  }
  if(first===last)return [];
  if(Math.min(hi,ranges[first*2+1]!)-Math.max(lo,ranges[first*2]!)<MIN_DUPLICATE_RUN)first++;
  if(first<last&&Math.min(hi,ranges[last*2-1]!)-Math.max(lo,ranges[last*2-2]!)<MIN_DUPLICATE_RUN)last--;
  // Array.slice on frozen arrays can be slower than indexed copying.
  const result:number[]=[];
  for(let i=first*2;i<last*2;i+=2)result.push(ranges[i]!,ranges[i+1]!);
  if(result.length){
    result[0]=Math.max(lo,result[0]!);
    result[result.length-1]=Math.min(hi,result[result.length-1]!);
  }
  return result;
}
function firstRunEndingAfter(ranges:readonly number[],ordinal:number):number {
  let lo=0,hi=ranges.length/2;
  while(lo<hi){
    const mid=lo+Math.floor((hi-lo)/2);
    if(ranges[mid*2+1]!<=ordinal)lo=mid+1;else hi=mid;
  }
  return lo;
}
/** Resume from the immutable retained suffix. A changed singleton at either
 * boundary must not be grouped with its previous geometry, even when its
 * bucket coverage did not change. Only the final run can grow into new rows. */
export function resumeDuplicateRuns(old:DuplicateRuns,base:number,retained:number,firstChanged:boolean,lastChanged:boolean,last:HitGeometry):DuplicateRunBuilder {
  const end=base+retained,lo=base+(firstChanged?1:0);
  const start=lastChanged||(firstChanged&&retained===1)?end-1:Math.max(lo,old.tailStart);
  return new DuplicateRunBuilder(retainedDuplicateRanges(old.ranges,lo,start),start,last);
}
/** Each member of a run has exactly the same clipped coverage and distance.
 * In a sorted membership bucket the preceding equal IDs are contiguous.
 * Visiting the latest member is sufficient, for every tolerance and tie. */
export function duplicateSkip(ranges:readonly number[],ordinal:number):number {
  const start=ranges[firstRunEndingAfter(ranges,ordinal)*2];
  return start!==undefined&&start<=ordinal?ordinal-start:0;
}

/** Query-local cursor, cached interval or its complementary gap. */
export function createDuplicateSkipper(ranges:readonly number[]):(ordinal:number)=>number {
  if(ranges.length===2){
    const start=ranges[0]!,end=ranges[1]!;
    return ordinal=>ordinal>=start&&ordinal<end?ordinal-start:0;
  }
  let lo=Infinity,hi=-Infinity,from=-1;
  return ordinal=>{
    if(ordinal<lo||ordinal>=hi){
      const j=firstRunEndingAfter(ranges,ordinal)*2,start=ranges[j];
      if(start!==undefined&&start<=ordinal){
        lo=start;hi=ranges[j+1]!;from=start;
      }else{
        lo=j===0?-Infinity:ranges[j-1]!;
        hi=start??Infinity;from=-1;
      }
    }
    return from<0?0:ordinal-from;
  };
}
