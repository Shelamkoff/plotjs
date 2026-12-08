import type {ColumnarData} from './data.js';
import {hasSegmentedRows,visitSegmentedRowIndices,visitRuns} from './data.js';
import type {HitGeometry,HitTarget} from './hit.js';
import type {Mark} from './series.js';
import {NO_POINT} from './series.js';
import type {Circles,Dots,Rects} from './series.js';
import {compactRowSelection,RowMask,collectRowSelection} from './row-mask.js';
import {snapshotOverlap} from './ring-buffer.js';
import type {RowSelection} from './row-mask.js';

/** Internal indexed hit view. Only at() needs to construct public records. */
export interface HitRange {
  readonly length:number;
  at(index:number):HitTarget;
  geometryAt(index:number):HitGeometry;
  rowAt(index:number):number;
  /** Optional direct rank for a proven ordered native source range. */
  rowRank?(row:number):number;
}
export function arrayHits(targets:readonly HitTarget[]):HitRange {
  return {length:targets.length,at:i=>targets[i]!,geometryAt:i=>targets[i]!.geometry,rowAt(i){
    const source=targets[i]!.source;
    if(source.kind!=='cartesian')throw new Error('Invalid native stream hit');
    return source.pointIndex;
  }};
}
function upperBound(ends:ArrayLike<number>,index:number):number {
  let lo=0,hi=ends.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(ends[mid]!<=index)lo=mid+1;else hi=mid;}
  return lo;
}
/** Internal: number of ordered hits strictly before a logical source row.
 * Native masks and run ranges provide rank without repeated select. */
export function rankHitRows(targets:HitRange,row:number):number {
  if(targets.rowRank!==undefined)return targets.rowRank(row);
  let lo=0,hi=targets.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(targets.rowAt(mid)<row)lo=mid+1;else hi=mid;}
  return lo;
}
function runRank(runs:readonly {readonly start:number;readonly end:number}[],ends:readonly number[],row:number):number {
  let lo=0,hi=runs.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(runs[mid]!.end<=row)lo=mid+1;else hi=mid;}
  const run=runs[lo];
  return (ends[lo-1]??0)+(run?Math.max(0,row-run.start):0);
}
/** Validated built-in pick mappings over owned columns and committed marks.
 * Store one row index per target and a vertex index only for sparse mappings. */
export function mappedHits(data:ColumnarData,seriesId:string,mark:Mark,mapping:Uint32Array|undefined):HitRange|undefined {
  return mapHitRange(data,seriesId,mark,mapping,false);
}
/** Internal ownership transfer for genuine native definitions only. */
export function ownedMappedHits(data:ColumnarData,seriesId:string,mark:Mark,mapping:Uint32Array|undefined):HitRange|undefined {
  return mapHitRange(data,seriesId,mark,mapping,true);
}
function mapHitRange(data:ColumnarData,seriesId:string,mark:Mark,mapping:Uint32Array|undefined,owned:boolean):HitRange|undefined {
  if(mapping===undefined)return undefined;
  if(mark.type==='polygon'||mark.type==='sector')throw new TypeError('Unsupported pick mapping');
  const stride=mark.type==='rects'?4:mark.type==='circles'?3:2,c=mark.coordinates;
  if(!(mapping instanceof Uint32Array)||mapping.length!==c.length/stride)throw new TypeError('Invalid pointIndices');
  // A sampled view may retain unused capacity: compact partial views even
  // when their backing store is owned. Otherwise adopt the exact-size mapping.
  const indices=owned&&mapping.byteOffset===0&&mapping.byteLength===mapping.buffer.byteLength?mapping:new Uint32Array(mapping);
  let length=0;
  for(const index of indices){
    if(index===NO_POINT)continue;
    const y=data.yAt(index);
    if(y===null||y===undefined)throw new RangeError('Pick mapping must reference a non-null point');
    length++;
  }
  if(length===0)return undefined;
  let rows=indices,vertices:Uint32Array|Float64Array|undefined;
  if(length!==indices.length){
    rows=new Uint32Array(length);
    vertices=indices.length<=0xffffffff?new Uint32Array(length):new Float64Array(length);
    for(let i=0,j=0;i<indices.length;i++){
      const index=indices[i]!;
      if(index===NO_POINT)continue;
      rows[j]=index;vertices[j++]=i;
    }
  }
  function geometryAt(i:number):HitGeometry {
    const j=(vertices?vertices[i]!:i)*stride,x=c[j]!,y=c[j+1]!;
    return mark.type==='rects'?{kind:'rect',x,y,width:c[j+2]!,height:c[j+3]!}:
      mark.type==='circles'?{kind:'circle',x,y,radius:c[j+2]!}:
      mark.type==='dots'?{kind:'circle',x,y,radius:mark.radius}:{kind:'point',x,y};
  }
  return {length,rowAt:i=>rows[i]!,geometryAt,at(i){
    const pointIndex=rows[i]!;
    return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId,pointIndex,point:Object.freeze(data.at(pointIndex)!)}),geometry:Object.freeze(geometryAt(i))});
  }};
}
/** Native Bubble has one dense circle per selected source row. The row
 * mask uses bounded rank/select metadata and holds no previous frame. */
export class BubbleHitRange implements HitRange {
  readonly length:number;
  readonly #coordinates:Float64Array;
  constructor(private readonly data:ColumnarData,private readonly seriesId:string,mark:Circles,readonly mask:RowSelection){
    if(mask.sourceLength!==data.length||mark.coordinates.length!==mask.count*3)throw new Error('Invalid native bubble mask');
    this.length=mask.count;this.#coordinates=mark.coordinates;
  }
  rowAt(i:number):number{return this.mask.rowAt(i);}
  rowRank(row:number):number{return this.mask.rank(row);}
  geometryAt(i:number):HitGeometry {
    const c=this.#coordinates,j=i*3;
    return {kind:'circle',x:c[j]!,y:c[j+1]!,radius:c[j+2]!};
  }
  at(i:number):HitTarget {
    const pointIndex=this.rowAt(i);
    return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId:this.seriesId,pointIndex,point:Object.freeze(this.data.at(pointIndex)!)}),geometry:Object.freeze(this.geometryAt(i))});
  }
}
export function bubbleHits(data:ColumnarData,seriesId:string,mark:Mark,mapping:Uint32Array|undefined):HitRange|undefined {
  if(mapping===undefined)return undefined;
  if(mark.type!=='circles'||!(mapping instanceof Uint32Array)||mapping.length!==mark.coordinates.length/3)throw new TypeError('Invalid pointIndices');
  const mask=RowMask.fromRows(data.length,mapping,index=>{
    const y=data.yAt(index);
    if(y===null||y===undefined)throw new RangeError('Pick mapping must reference a non-null point');
  });
  return mask.count?new BubbleHitRange(data,seriesId,mark,compactRowSelection(mask)):undefined;
}
/** Fragmented native bars have one rectangle per nonmissing row.
 * Keep membership independent of geometry and never retain the old range. */
export class MaskedBarHitRange implements HitRange {
  readonly length:number;
  readonly #coordinates:Float64Array;
  constructor(private readonly data:ColumnarData,private readonly seriesId:string,mark:Rects,readonly mask:RowSelection){
    if(mask.sourceLength!==data.length||mark.coordinates.length!==mask.count*4)throw new Error('Invalid native bar mask');
    this.length=mask.count;this.#coordinates=mark.coordinates;
  }
  rowAt(i:number):number{return this.mask.rowAt(i);}
  rowRank(row:number):number{return this.mask.rank(row);}
  geometryAt(i:number):HitGeometry {
    const c=this.#coordinates,j=i*4;
    return {kind:'rect',x:c[j]!,y:c[j+1]!,width:c[j+2]!,height:c[j+3]!};
  }
  at(i:number):HitTarget {
    const pointIndex=this.rowAt(i);
    return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId:this.seriesId,pointIndex,point:Object.freeze(this.data.at(pointIndex)!)}),geometry:Object.freeze(this.geometryAt(i))});
  }
}
/** One invariant disk per selected scatter row, with the original
 * logical row ordinal retained independently of the physical geometry. */
export class MaskedScatterHitRange implements HitRange {
  readonly length:number;
  readonly #coordinates:Float64Array;
  readonly #radius:number;
  constructor(private readonly data:ColumnarData,private readonly seriesId:string,mark:Dots,readonly mask:RowSelection){
    if(mask.sourceLength!==data.length||mark.coordinates.length!==mask.count*2)throw new Error('Invalid native scatter mask');
    this.length=mask.count;this.#coordinates=mark.coordinates;this.#radius=mark.radius;
  }
  rowAt(i:number):number{return this.mask.rowAt(i);}
  rowRank(row:number):number{return this.mask.rank(row);}
  geometryAt(i:number):HitGeometry {
    const c=this.#coordinates,j=i*2;
    return {kind:'circle',x:c[j]!,y:c[j+1]!,radius:this.#radius};
  }
  at(i:number):HitTarget {
    const pointIndex=this.rowAt(i);
    return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId:this.seriesId,pointIndex,point:Object.freeze(this.data.at(pointIndex)!)}),geometry:Object.freeze(this.geometryAt(i))});
  }
}
/** Shared nonmissing-row membership transition after dense native extension.
 * Run ranges convert once; existing masks shift without a retained row scan. */
function advanceDenseSelection(source:ColumnarData,data:ColumnarData,count:number,prior:HitRange):RowSelection {
  const overlap=snapshotOverlap(source,data);
  if(!overlap)throw new Error('Invalid dense hit overlap');
  if(prior instanceof MaskedBarHitRange||prior instanceof MaskedScatterHitRange){
    if(hasSegmentedRows(data)){
      return compactRowSelection(prior.mask.advanceSelected(overlap.offset,overlap.count,data.length,add=>{
        if(!visitSegmentedRowIndices(data,overlap.count,data.length,add))throw new Error('Expected segmented dense hit source');
      }));
    }
    return compactRowSelection(prior.mask.advance(overlap.offset,overlap.count,data.length,i=>data.yAt(i)!==null));
  }
  const lo=rankHitRows(prior,overlap.offset);
  return collectRowSelection(data.length,count,add=>{
    for(let i=lo;i<prior.length;i++)add(prior.rowAt(i)-overlap.offset);
    if(!visitSegmentedRowIndices(data,overlap.count,data.length,add)){
      for(let i=overlap.count;i<data.length;i++)if(data.yAt(i)!==null)add(i);
    }
  });
}
export function advanceBarHits(source:ColumnarData,data:ColumnarData,seriesId:string,mark:Rects,prior:HitRange):MaskedBarHitRange {
  return new MaskedBarHitRange(data,seriesId,mark,advanceDenseSelection(source,data,mark.coordinates.length/4,prior));
}
export function advanceScatterHits(source:ColumnarData,data:ColumnarData,seriesId:string,mark:Dots,prior:HitRange):MaskedScatterHitRange {
  return new MaskedScatterHitRange(data,seriesId,mark,advanceDenseSelection(source,data,mark.coordinates.length/2,prior));
}
/** Packed unsampled native line/step-line/area hits: one record per run.
 * Intermediate step vertices and area polygons never enter the hit range. */
export function lineHits(data:ColumnarData,seriesId:string,runs:readonly {readonly start:number;readonly end:number}[],marks:readonly Mark[],verticesPerStep:1|2|3=1,area=false):HitRange {
  const ends:number[]=[],segments:{start:number;mark:Extract<Mark,{type:'polyline'|'dots'}>}[]=[];
  let length=0,markIndex=0;
  if(!area&&runs.length!==marks.length)throw new Error('Invalid native line run count');
  for(const run of runs){
    const count=run.end-run.start;
    if(area&&count>1){
      const polygon=marks[markIndex++];
      if(polygon?.type!=='polygon'||polygon.coordinates.length!==count*2+4)throw new Error('Invalid native area polygon');
    }
    const mark=marks[markIndex++];
    if((mark?.type!=='dots'&&mark?.type!=='polyline')||count<=0||mark.coordinates.length!==2*(1+(count-1)*verticesPerStep)||((count===1)!==(mark.type==='dots')))throw new Error('Invalid native line run');
    segments.push({start:run.start,mark});length+=count;ends.push(length);
  }
  if(markIndex!==marks.length)throw new Error('Invalid native line run count');
  let last=0;
  function locate(i:number):number {
    if(i>=(ends[last-1]??0)&&i<ends[last]!)return last;
    last=upperBound(ends,i);return last;
  }
  function rowAt(i:number):number {const j=locate(i);return segments[j]!.start+i-(ends[j-1]??0);}
  function geometryAt(i:number):HitGeometry {
    const j=locate(i),mark=segments[j]!.mark,k=(i-(ends[j-1]??0))*2*verticesPerStep,x=mark.coordinates[k]!,y=mark.coordinates[k+1]!;
    return mark.type==='dots'?{kind:'circle',x,y,radius:mark.radius}:{kind:'point',x,y};
  }
  return {length,rowAt,rowRank:row=>runRank(runs,ends,row),geometryAt,at(i){const pointIndex=rowAt(i);return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId,pointIndex,point:Object.freeze(data.at(pointIndex)!)}),geometry:Object.freeze(geometryAt(i))});}};
}
type ContourMark=Extract<Mark,{type:'polyline'|'dots'}>;
/** Packed fragmented native contour provenance. Two uint32 values and
 * one committed contour reference per run, without per-hit records,
 * synthetic step mappings, borrowed descriptors or predecessor links. */
export class FragmentedContourHitRange implements HitRange {
  readonly length:number;
  readonly #starts:Uint32Array;
  readonly #ends:Uint32Array;
  readonly #contours:readonly ContourMark[];
  #last=0;
  constructor(private readonly data:ColumnarData,private readonly seriesId:string,marks:readonly Mark[],private readonly verticesPerStep:1|2|3=1,area=false){
    const count=area?marks.reduce((n,mark)=>n+(mark.type==='polygon'?0:1),0):marks.length;
    const starts=new Uint32Array(count),ends=new Uint32Array(count),contours:ContourMark[]=new Array(count);
    let markIndex=0,runIndex=0,length=0;
    visitRuns(data,false,(start,end)=>{
      const count=end-start;
      if(area&&count>1){
        const polygon=marks[markIndex++];
        if(polygon?.type!=='polygon'||polygon.coordinates.length!==count*2+4)throw new Error('Invalid fragmented area polygon');
      }
      const mark=marks[markIndex++];
      if((mark?.type!=='dots'&&mark?.type!=='polyline')||mark.coordinates.length!==2*(1+(count-1)*verticesPerStep)||
         ((count===1)!==(mark.type==='dots'))||runIndex>=starts.length)throw new Error('Invalid fragmented contour mark');
      starts[runIndex]=start;length+=count;ends[runIndex]=length;contours[runIndex++]=mark;
    });
    if(markIndex!==marks.length||runIndex!==starts.length)throw new Error('Invalid fragmented contour count');
    this.length=length;this.#starts=starts;this.#ends=ends;this.#contours=contours;
  }
  /** Numeric descriptor bytes only; mark references and geometry excluded. */
  get descriptorBytes():number{return this.#starts.byteLength+this.#ends.byteLength;}
  #locate(i:number):number {
    if(!Number.isSafeInteger(i)||i<0||i>=this.length)throw new RangeError('Invalid contour hit ordinal');
    const ends=this.#ends,last=this.#last,end=ends[last]!;
    if(i>=(ends[last-1]??0)&&i<end)return last;
    // Sequential grid measurement/materialization often crosses short
    // runs. Advance or retreat the locality hint without binary search.
    if(i>=end&&i<ends[last+1]!)return this.#last=last+1;
    if(last>0&&i>=(ends[last-2]??0)&&i<ends[last-1]!)return this.#last=last-1;
    return this.#last=upperBound(ends,i);
  }
  rowAt(i:number):number {
    const run=this.#locate(i);
    return this.#starts[run]!+i-(this.#ends[run-1]??0);
  }
  rowRank(row:number):number {
    if(!Number.isSafeInteger(row)||row<0||row>this.data.length)throw new RangeError('Invalid contour row rank');
    const starts=this.#starts,ends=this.#ends;
    let lo=0,hi=ends.length;
    while(lo<hi){
      const mid=lo+Math.floor((hi-lo)/2),end=starts[mid]!+ends[mid]!-(ends[mid-1]??0);
      if(end<=row)lo=mid+1;else hi=mid;
    }
    const prefix=ends[lo-1]??0;
    return prefix+(lo<starts.length?Math.max(0,row-starts[lo]!):0);
  }
  #geometry(i:number,run:number):HitGeometry {
    const mark=this.#contours[run]!,k=(i-(this.#ends[run-1]??0))*2*this.verticesPerStep;
    const x=mark.coordinates[k]!,y=mark.coordinates[k+1]!;
    return mark.type==='dots'?{kind:'circle',x,y,radius:mark.radius}:{kind:'point',x,y};
  }
  geometryAt(i:number):HitGeometry{return this.#geometry(i,this.#locate(i));}
  at(i:number):HitTarget {
    const run=this.#locate(i),pointIndex=this.#starts[run]!+i-(this.#ends[run-1]??0);
    return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId:this.seriesId,pointIndex,point:Object.freeze(this.data.at(pointIndex)!)}),geometry:Object.freeze(this.#geometry(i,run))});
  }
}
export function fragmentedLineHits(data:ColumnarData,seriesId:string,marks:readonly Mark[],verticesPerStep:1|2|3=1,area=false):HitRange {
  return new FragmentedContourHitRange(data,seriesId,marks,verticesPerStep,area);
}
/** Scatter packs all nonmissing rows into one mark. Row spans rebase source
 * indices without allocating or rewriting a per-point mapping on each frame. */
export function scatterHits(data:ColumnarData,seriesId:string,runs:readonly {readonly start:number;readonly end:number}[],marks:readonly Mark[]):HitRange {
  return denseRunHits(data,seriesId,runs,marks,'dots','scatter');
}
/** Native bars have exactly one rectangle per nonmissing source row,
 * including zero-height/width bars. No per-primitive pick mapping needed. */
export function barHits(data:ColumnarData,seriesId:string,runs:readonly {readonly start:number;readonly end:number}[],marks:readonly Mark[]):HitRange {
  return denseRunHits(data,seriesId,runs,marks,'rects','bar');
}
function denseRunHits(data:ColumnarData,seriesId:string,runs:readonly {readonly start:number;readonly end:number}[],marks:readonly Mark[],kind:'dots'|'rects',name:string):HitRange {
  let length=0;
  const ends=runs.map(run=>length+=run.end-run.start);
  if(length===0){
    if(marks.length!==0)throw new Error('Invalid native '+name+' run count');
    return arrayHits([]);
  }
  const mark=marks[0],stride=kind==='dots'?2:4;
  if(marks.length!==1||mark?.type!==kind||mark.coordinates.length!==length*stride)throw new Error('Invalid native '+name+' geometry');
  const coordinates=mark.coordinates;
  let last=0;
  function rowAt(i:number):number {
    if(!(i>=(ends[last-1]??0)&&i<ends[last]!))last=upperBound(ends,i);
    return runs[last]!.start+i-(ends[last-1]??0);
  }
  // Geometry lookup does not need to locate the source run.
  const geometryAt=mark.type==='dots'
    ?(i:number):HitGeometry=>({kind:'circle',x:coordinates[i*2]!,y:coordinates[i*2+1]!,radius:mark.radius})
    :(i:number):HitGeometry=>({kind:'rect',x:coordinates[i*4]!,y:coordinates[i*4+1]!,width:coordinates[i*4+2]!,height:coordinates[i*4+3]!});
  return {length,rowAt,rowRank:row=>runRank(runs,ends,row),geometryAt,at(i){
    const pointIndex=rowAt(i);
    return Object.freeze({source:Object.freeze({kind:'cartesian',seriesId,pointIndex,point:Object.freeze(data.at(pointIndex)!)}),geometry:Object.freeze(geometryAt(i))});
  }};
}
function windowHits(range:HitRange,start:number,end:number):HitRange {
  if(start===0&&end===range.length)return range;
  return {length:end-start,at:i=>range.at(start+i),geometryAt:i=>range.geometryAt(start+i),rowAt:i=>range.rowAt(start+i),
    ...(range.rowRank!==undefined?{rowRank:(row:number)=>Math.max(0,Math.min(end-start,range.rowRank!(row)-start))}:{})};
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
