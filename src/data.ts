import type {DataPoint} from './series.js';
import type {Bounds} from './scales.js';
import {RingSegmentCache,segmentedX,segmentedY,segmentedSize,segmentedPoint,visitSegmentedVisible,visitSegmentedX,visitSegmentedRunRanges,visitSegmentedVisibleIndices,countSegmentedVisibleRange,copySegmentedSuffixInto} from './ring-segments.js';
import type {SegmentedColumns,VisibleRowVisitor} from './ring-segments.js';

// Use the typed-array intrinsic kind rather than a realm-specific
// constructor identity. Genuine numeric views may come from another
// browser document or Node runtime context. These internal guards share
// the same brand check for columns and borrowed extension mark buffers.
const typedArrayKind=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float64Array.prototype),Symbol.toStringTag)!.get!;
export function isFloat64Array(value:unknown):value is Float64Array {
  return typedArrayKind.call(value)==='Float64Array';
}
export function isUint32Array(value:unknown):value is Uint32Array {
  return typedArrayKind.call(value)==='Uint32Array';
}

export interface NumericColumns {
  readonly x:Float64Array;
  /** NaN represents a missing Y (null in row form). */
  readonly y:Float64Array;
  /** NaN represents an absent optional size. */
  readonly size?:Float64Array;
}

// A module-private copy descriptor selects the bounded circular window.
// Only a bound ring-owned storage publisher may certify validated values.
// No internal path adopts or exposes a caller buffer in ColumnarData.
interface CopyWindow {readonly start:number;readonly length:number;readonly validated?:true;readonly segments?:SegmentedColumns}
const EMPTY_COLUMN=new Float64Array(0);
const copyWindows=new WeakMap<NumericColumns,CopyWindow>();
function copyColumn(source:Float64Array,window:CopyWindow|undefined):Float64Array {
  if(window===undefined)return new Float64Array(source);
  const {start,length}=window;
  const out=new Float64Array(length),first=Math.min(length,source.length-start);
  out.set(source.subarray(start,start+first));
  if(first<length)out.set(source.subarray(0,length-first),first);
  return out;
}
function copyWindow(columns:NumericColumns,window:CopyWindow,summary?:ColumnarSummary):ColumnarData {
  const request:NumericColumns={...columns};
  copyWindows.set(request,window);
  try{
    const data=new ColumnarData(request);
    if(summary!==undefined)summaries.set(data,summary);
    return data;
  }finally{copyWindows.delete(request);}
}
/** Internal: arbitrary borrowed windows still validate their copied values,
 * even when a caller supplies a summary. */
export function copyColumnarWindow(columns:NumericColumns,start:number,length:number,summary?:ColumnarSummary):ColumnarData {
  return copyWindow(columns,{start,length},summary);
}

type RingColumns=Required<NumericColumns>;
interface RingColumnStorage extends RingColumns {
  readonly publish:(start:number,length:number,summary:ColumnarSummary)=>ColumnarData;
  readonly invalidate?:(start:number,count:number)=>void;
  readonly clear?:()=>void;
}
/** Internal capability: allocate the three columns exclusively for a
 * RingBuffer. Its private writer must validate every retained write.
 * The bound publisher accepts no replacement columns and cannot certify
 * any arbitrary caller array. Each publication still owns a fresh copy. */
export function createRingColumnStorage(capacity:number,segmented=false):RingColumnStorage {
  const columns:RingColumns={x:new Float64Array(capacity),y:new Float64Array(capacity),size:new Float64Array(capacity)};
  if(!segmented)return {...columns,publish:(start,length,summary)=>copyWindow(columns,{start,length,validated:true},summary)};
  const cache=new RingSegmentCache(capacity);
  return {...columns,
    publish:(start,length,summary)=>copyWindow(columns,{start,length,validated:true,segments:cache.publish(columns,start,length)},summary),
    invalidate:(start,count)=>cache.invalidate(start,count),
    clear:()=>cache.clear()};
}
let copyOwnedSuffix:(source:ColumnarData,target:RingColumns,next:number,count:number)=>boolean;
let segmentsOf:(source:ColumnarData)=>SegmentedColumns|undefined;
/** Internal: transfer a validated owned suffix into the ring's private
 * columns. The friend function never returns or retains a source buffer.
 * Non-branded lookalikes must use the ordinary validated row path. */
export function copyColumnarSuffixInto(source:ColumnarData,target:RingColumns,next:number,count:number):boolean {
  return copyOwnedSuffix(source,target,next,count);
}

/** Internal representation admission; no storage or mutable reference is exposed. */
export function hasSegmentedRows(source:ColumnarData):boolean {return segmentsOf(source)!==undefined;}

/** Internal scalar visitor: false means the caller must use its normal
 * row/contiguous path. No storage reference crosses this boundary. */
export function visitSegmentedRows(source:ColumnarData,start:number,end:number,visit:VisibleRowVisitor):boolean {
  const segments=segmentsOf(source);
  if(segments===undefined)return false;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>segments.length)throw new RangeError('Invalid segmented row interval');
  visitSegmentedVisible(segments,start,end,visit);
  return true;
}
/** Internal all-X scalar traversal. Unlike the visible-row visitor, this
 * includes missing Y rows and preserves their original ordinals. */
export function visitSegmentedXRows(source:ColumnarData,start:number,end:number,visit:(index:number,x:number)=>void|boolean):boolean {
  const segments=segmentsOf(source);
  if(!segments)return false;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>segments.length)throw new RangeError('Invalid segmented X interval');
  visitSegmentedX(segments,start,end,visit);
  return true;
}

/** Internal Y-only membership traversal. No coordinate or size is
 * loaded, and no backing array or row object is exposed. */
export function visitSegmentedRowIndices(source:ColumnarData,start:number,end:number,visit:(index:number)=>void|boolean):boolean {
  const segments=segmentsOf(source);
  if(!segments)return false;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>segments.length)throw new RangeError('Invalid segmented index interval');
  visitSegmentedVisibleIndices(segments,start,end,visit);
  return true;
}

/** Owned, read-only binary64 columns. Does not expose the backing buffers. */
export class ColumnarData implements Iterable<DataPoint> {
  readonly #x:Float64Array;
  readonly #y:Float64Array;
  readonly #size:Float64Array|undefined;
  readonly #segments:SegmentedColumns|undefined;
  static {
    segmentsOf=source=>#x in source?source.#segments:undefined;
    // Capture private storage without adding a public escape hatch or
    // retaining a second ownership table. Only genuine instances qualify.
    copyOwnedSuffix=(source,target,next,count)=>{
      if(!(#x in source)||(source.#segments?.length??source.#x.length)!==count)return false;
      const capacity=target.x.length,kept=Math.min(count,capacity),from=count-kept;
      if(target.y.length!==capacity||target.size.length!==capacity||
        !Number.isInteger(next)||next<0||next>=capacity)return false;
      if(source.#segments!==undefined){copySegmentedSuffixInto(source.#segments,target,next,kept);return true;}
      const first=Math.min(kept,capacity-next);
      // Prepare all bounded views before touching the destination. The
      // source was validated at construction and owns disjoint storage.
      const views=(column:Float64Array)=>[column.subarray(from,from+first),
        first===kept?undefined:column.subarray(from+first,count)] as const;
      const x=views(source.#x),y=views(source.#y),size=source.#size===undefined?undefined:views(source.#size);
      function copy(destination:Float64Array,parts:readonly [Float64Array,Float64Array|undefined]):void {
        destination.set(parts[0],next);
        if(parts[1]!==undefined)destination.set(parts[1],0);
      }
      copy(target.x,x);copy(target.y,y);
      if(size!==undefined)copy(target.size,size);
      else{
        // A missing size column must overwrite any prior size values.
        target.size.fill(NaN,next,next+first);
        if(first<kept)target.size.fill(NaN,0,kept-first);
      }
      return true;
    };
  }
  constructor(columns:NumericColumns){
    if(new.target!==ColumnarData)throw new TypeError('ColumnarData does not support subclassing');
    const {x,y,size}=columns;
    if(!isFloat64Array(x)||!isFloat64Array(y)||(size!==undefined&&!isFloat64Array(size)))throw new TypeError('Expected Float64Array columns');
    if(x.length>0xffffffff)throw new RangeError('Column length exceeds source index capacity');
    if(x.length!==y.length||(size!==undefined&&size.length!==x.length))throw new RangeError('Column lengths must match');
    const window=copyWindows.get(columns);
    if(window!==undefined){
      const {start,length}=window;
      if(!Number.isSafeInteger(start)||start<0||start>=Math.max(1,x.length)||!Number.isSafeInteger(length)||length<0||length>x.length)throw new RangeError('Invalid circular column window');
    }
    this.#segments=window?.segments;
    if(this.#segments!==undefined){
      // The private publisher already owns every immutable block. Keep
      // only that detached directory, not the borrowed ring columns.
      this.#x=EMPTY_COLUMN;this.#y=EMPTY_COLUMN;this.#size=undefined;
      Object.freeze(this);return;
    }
    this.#x=copyColumn(x,window);this.#y=copyColumn(y,window);this.#size=size===undefined?undefined:copyColumn(size,window);
    if(this.#x.length!==this.#y.length||(this.#size!==undefined&&this.#size.length!==this.#x.length))throw new RangeError('Column lengths must match');
    if(!window?.validated)for(let i=0;i<this.#x.length;i++){
      if(!Number.isFinite(this.#x[i]!)||!finiteOrMissing(this.#y[i]!)||(this.#size!==undefined&&!finiteOrMissing(this.#size[i]!)))throw new RangeError('Invalid numeric column value');
    }
    Object.freeze(this);
  }
  get length():number{return this.#segments?.length??this.#x.length;}
  xAt(index:number):number|undefined{
    if(!Number.isInteger(index))return undefined;
    const segments=this.#segments;
    return segments===undefined?this.#x[index]:segmentedX(segments,index);
  }
  yAt(index:number):number|null|undefined{
    if(!Number.isInteger(index))return undefined;
    const segments=this.#segments,value=segments===undefined?this.#y[index]:segmentedY(segments,index);
    return Number.isNaN(value)?null:value;
  }
  sizeAt(index:number):number|undefined{
    if(!Number.isInteger(index))return undefined;
    const segments=this.#segments,value=segments===undefined?this.#size?.[index]:segmentedSize(segments,index);
    return Number.isNaN(value)?undefined:value;
  }
  at(index:number):DataPoint|undefined{
    const segments=this.#segments;
    if(segments!==undefined)return Number.isInteger(index)?segmentedPoint(segments,index):undefined;
    const x=this.xAt(index);if(x===undefined)return undefined;
    const y=this.yAt(index)!,size=this.sizeAt(index);
    return size===undefined?{x,y}:{x,y,size};
  }
  *[Symbol.iterator]():Iterator<DataPoint>{for(let i=0;i<this.length;i++)yield this.at(i)!;}
}
function finiteOrMissing(n:number):boolean{return Number.isFinite(n)||Number.isNaN(n);}
export type SeriesData=readonly DataPoint[]|ColumnarData;
export function pointAt(data:SeriesData,index:number):DataPoint|undefined {
  if(!Number.isInteger(index)||index<0||index>=data.length)return undefined;
  return data instanceof ColumnarData?data.at(index):data[index];
}
/** Internal scalar access for validated, in-bounds rows. */
export function xAt(data:SeriesData,index:number):number{return data instanceof ColumnarData?data.xAt(index)!:data[index]!.x;}
export function yAt(data:SeriesData,index:number):number|null{return data instanceof ColumnarData?data.yAt(index)!:data[index]!.y;}
export function hasY(data:SeriesData):boolean {
  if(data instanceof ColumnarData)return columnarSummary(data).y!==undefined;
  for(let i=0;i<data.length;i++)if(yAt(data,i)!==null)return true;
  return false;
}

export interface AxisSummary {
  readonly bounds:Bounds;
  readonly integral:boolean;
  readonly negativeZero:boolean;
  readonly positiveZero:boolean;
}
export interface DataRun {readonly start:number;readonly end:number;readonly ascending:boolean}
export interface ColumnarSummary {
  readonly x:AxisSummary|undefined;
  readonly y:AxisSummary|undefined;
  readonly runs:readonly DataRun[]|undefined;
  /** Exact non-null Y count, independent of bounded run metadata. */
  readonly visibleCount:number;
}
// Limit retained gap metadata on adversarial alternating-null inputs.
export const RUN_CACHE_LIMIT=16_384;
const summaries=new WeakMap<ColumnarData,ColumnarSummary>();
export function axisAccumulator(){
  let min=Infinity,max=-Infinity,integral=true,negativeZero=false,positiveZero=false;
  return {
    add(v:number){
      // Strict comparisons preserve the first zero's sign, as extent() does.
      if(v<min)min=v;if(v>max)max=v;
      if(!Number.isInteger(v))integral=false;
      if(v===0){if(Object.is(v,-0))negativeZero=true;else positiveZero=true;}
    },
    merge(summary:AxisSummary|undefined){
      if(summary===undefined)return;
      const [lo,hi]=summary.bounds;
      if(lo<min)min=lo;if(hi>max)max=hi;
      integral=integral&&summary.integral;
      negativeZero=negativeZero||summary.negativeZero;positiveZero=positiveZero||summary.positiveZero;
    },
    finish():AxisSummary|undefined{
      return min===Infinity?undefined:Object.freeze({bounds:Object.freeze([min,max] as const),integral,negativeZero,positiveZero});
    },
  };
}
/** Internal: scan a contiguous physical interval, with relative run indices. */
export function scanSummary(startIndex:number,endIndex:number,readX:(i:number)=>number,readY:(i:number)=>number|null,runLimit=RUN_CACHE_LIMIT):ColumnarSummary {
  const x=axisAccumulator(),y=axisAccumulator();
  let runs:DataRun[]|undefined=[],start=-1,previous=0,ascending=true,visibleCount=0;
  function flush(end:number):void {
    if(start<0)return;
    if(runs!==undefined){
      if(runs.length===runLimit)runs=undefined;
      else runs.push(Object.freeze({start:start-startIndex,end:end-startIndex,ascending}));
    }
    start=-1;
  }
  for(let i=startIndex;i<endIndex;i++){
    const xv=readX(i),yv=readY(i);
    x.add(xv);
    if(yv===null){flush(i);continue;}
    y.add(yv);visibleCount++;
    if(start<0){start=i;ascending=true;}
    else if(xv<previous)ascending=false;
    previous=xv;
  }
  flush(endIndex);
  return Object.freeze({x:x.finish(),y:y.finish(),runs:runs===undefined?undefined:Object.freeze(runs),visibleCount});
}
/** Internal, weakly keyed metadata for owned immutable columns only. */
export function columnarSummary(data:ColumnarData):ColumnarSummary {
  const cached=summaries.get(data);if(cached)return cached;
  const summary=scanSummary(0,data.length,i=>data.xAt(i)!,i=>data.yAt(i)!);
  summaries.set(data,summary);return summary;
}
/** Internal: inspect already computed bounded runs without forcing a summary scan. */
export function cachedColumnarRuns(data:ColumnarData):readonly DataRun[]|undefined {
  return summaries.get(data)?.runs;
}
/** Internal count. Immutable summaries retain the exact count even
 * after the bounded run table has been discarded. Mutable rows rescan. */
export function countNonNull(data:SeriesData):number {
  if(data instanceof ColumnarData)return columnarSummary(data).visibleCount;
  let count=0;
  for(const point of data){if(point.y!==null)count++;}
  return count;
}
/** Internal count of an immutable half-open logical interval. */
export function countColumnarVisibleRange(data:ColumnarData,start:number,end:number):number {
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>data.length)throw new RangeError('Invalid visible count interval');
  if(start===end)return 0;
  if(start===0&&end===data.length)return columnarSummary(data).visibleCount;
  const segments=segmentsOf(data);
  if(segments!==undefined)return countSegmentedVisibleRange(segments,start,end);
  let count=0;
  for(let i=start;i<end;i++)if(data.yAt(i)!==null)count++;
  return count;
}
/** Internal run traversal; mutable row arrays deliberately retain scan semantics. */
export function visitRuns(data:SeriesData,requireAscending:boolean,visit:(start:number,end:number,ascending?:boolean)=>void):void {
  const runs=data instanceof ColumnarData?columnarSummary(data).runs:undefined;
  if(runs!==undefined){
    for(const run of runs){
      if(requireAscending&&!run.ascending)throw new RangeError('Area requires nondecreasing X order within a segment');
      visit(run.start,run.end,run.ascending);
    }
    return;
  }
  // A fragmented segmented source still owns its immutable block
  // directory. Do not recover every coordinate through scalar addressing.
  const segments=data instanceof ColumnarData?segmentsOf(data):undefined;
  if(segments!==undefined){visitSegmentedRunRanges(segments,requireAscending,visit);return;}
  let start=0;
  for(let i=0;i<data.length;i++){
    if(yAt(data,i)===null){if(i>start)visit(start,i,requireAscending?true:undefined);start=i+1;}
    else if(requireAscending&&i>start&&xAt(data,i)<xAt(data,i-1))throw new RangeError('Area requires nondecreasing X order within a segment');
  }
  if(start<data.length)visit(start,data.length,requireAscending?true:undefined);
}
