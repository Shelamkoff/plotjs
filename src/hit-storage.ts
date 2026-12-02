import type {ColumnarData} from './data.js';
import type {HitGeometry,HitTarget} from './hit.js';
import type {Mark} from './series.js';

/** Internal indexed hit view. Only at() needs to construct public records. */
export interface HitRange {
  readonly length:number;
  at(index:number):HitTarget;
  geometryAt(index:number):HitGeometry;
  rowAt(index:number):number;
}
export function arrayHits(targets:readonly HitTarget[]):HitRange {
  return {length:targets.length,at:i=>targets[i]!,geometryAt:i=>targets[i]!.geometry,rowAt(i){
    const source=targets[i]!.source;
    if(source.kind!=='cartesian')throw new Error('Invalid native stream hit');
    return source.pointIndex;
  }};
}
function upperBound(ends:readonly number[],index:number):number {
  let lo=0,hi=ends.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(ends[mid]!<=index)lo=mid+1;else hi=mid;}
  return lo;
}
/** Packed unsampled native line hits: one record per run, not per vertex. */
export function lineHits(data:ColumnarData,seriesId:string,runs:readonly {readonly start:number;readonly end:number}[],marks:readonly Mark[]):HitRange {
  const ends:number[]=[],segments:{start:number;mark:Extract<Mark,{type:'polyline'|'dots'}>}[]=[];
  let length=0;
  if(runs.length!==marks.length)throw new Error('Invalid native line run count');
  for(let i=0;i<runs.length;i++){
    const run=runs[i]!,mark=marks[i]!,count=run.end-run.start;
    if((mark.type!=='dots'&&mark.type!=='polyline')||count<=0||mark.coordinates.length!==count*2||((count===1)!==(mark.type==='dots')))throw new Error('Invalid native line run');
    segments.push({start:run.start,mark});length+=count;ends.push(length);
  }
  let last=0;
  function locate(i:number):number {
    if(i>=(ends[last-1]??0)&&i<ends[last]!)return last;
    last=upperBound(ends,i);return last;
  }
  function rowAt(i:number):number {const j=locate(i);return segments[j]!.start+i-(ends[j-1]??0);}
  function geometryAt(i:number):HitGeometry {
    const j=locate(i),mark=segments[j]!.mark,k=(i-(ends[j-1]??0))*2,x=mark.coordinates[k]!,y=mark.coordinates[k+1]!;
    return mark.type==='dots'?{kind:'circle',x,y,radius:mark.radius}:{kind:'point',x,y};
  }
  return {length,rowAt,geometryAt,at(i){const pointIndex=rowAt(i);return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId,pointIndex,point:Object.freeze(data.at(pointIndex)!)}),geometry:Object.freeze(geometryAt(i))});}};
}
function windowHits(range:HitRange,start:number,end:number):HitRange {
  if(start===0&&end===range.length)return range;
  return {length:end-start,at:i=>range.at(start+i),geometryAt:i=>range.geometryAt(start+i),rowAt:i=>range.rowAt(start+i)};
}
/** Ordered series ranges. A slice contains only the requested ranges, not a parent list. */
export class HitList implements HitRange {
  readonly #ranges:readonly HitRange[];
  readonly #ends:readonly number[];
  readonly length:number;
  #last=0;
  #materialized:readonly HitTarget[]|undefined;
  constructor(ranges:readonly HitRange[]){
    this.#ranges=ranges.filter(r=>r.length>0);
    let total=0;this.#ends=this.#ranges.map(r=>total+=r.length);this.length=total;
  }
  #locate(i:number):number {
    if(i>=(this.#ends[this.#last-1]??0)&&i<this.#ends[this.#last]!)return this.#last;
    return this.#last=upperBound(this.#ends,i);
  }
  at(i:number):HitTarget {const j=this.#locate(i);return this.#ranges[j]!.at(i-(this.#ends[j-1]??0));}
  geometryAt(i:number):HitGeometry {const j=this.#locate(i);return this.#ranges[j]!.geometryAt(i-(this.#ends[j-1]??0));}
  rowAt(i:number):number {const j=this.#locate(i);return this.#ranges[j]!.rowAt(i-(this.#ends[j-1]??0));}
  slice(start:number,end:number):HitRange {
    if(start===end)return arrayHits([]);
    const ranges:HitRange[]=[];
    for(let i=upperBound(this.#ends,start);i<this.#ranges.length;i++){
      const first=this.#ends[i-1]??0,last=this.#ends[i]!;
      if(first>=end)break;
      ranges.push(windowHits(this.#ranges[i]!,Math.max(0,start-first),Math.min(last,end)-first));
    }
    return ranges.length===1?ranges[0]!:new HitList(ranges);
  }
  materialize():readonly HitTarget[] {
    if(this.#materialized)return this.#materialized;
    const hits:HitTarget[]=[];
    for(const range of this.#ranges)for(let i=0;i<range.length;i++)hits.push(range.at(i));
    return this.#materialized=Object.freeze(hits);
  }
}
