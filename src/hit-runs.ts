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
/** Resume from the immutable retained suffix. A changed singleton at either
 * boundary must not be grouped with its previous geometry, even when its
 * bucket coverage did not change. Only the final run can grow into new rows. */
export function resumeDuplicateRuns(old:DuplicateRuns,base:number,retained:number,firstChanged:boolean,lastChanged:boolean,last:HitGeometry):DuplicateRunBuilder {
  const end=base+retained,lo=base+(firstChanged?1:0);
  const start=lastChanged||(firstChanged&&retained===1)?end-1:Math.max(lo,old.tailStart);
  const ranges:number[]=[];
  for(let i=0;i<old.ranges.length;i+=2){
    const from=Math.max(lo,old.ranges[i]!),to=Math.min(start,old.ranges[i+1]!);
    if(to-from>=MIN_DUPLICATE_RUN)ranges.push(from,to);
  }
  return new DuplicateRunBuilder(ranges,start,last);
}
/** Each member of a run has exactly the same clipped coverage and distance.
 * In a sorted membership bucket the preceding equal IDs are contiguous.
 * Visiting the latest member is sufficient, for every tolerance and tie. */
export function duplicateSkip(ranges:readonly number[],ordinal:number):number {
  let lo=0,hi=ranges.length/2;
  while(lo<hi){
    const mid=lo+Math.floor((hi-lo)/2);
    if(ranges[mid*2+1]!<=ordinal)lo=mid+1;else hi=mid;
  }
  const start=ranges[lo*2];
  return start!==undefined&&start<=ordinal?ordinal-start:0;
}
