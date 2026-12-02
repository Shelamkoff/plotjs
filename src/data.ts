import type {DataPoint} from './series.js';
import type {Bounds} from './scales.js';

export interface NumericColumns {
  readonly x:Float64Array;
  /** NaN represents a missing Y (null in row form). */
  readonly y:Float64Array;
  /** NaN represents an absent optional size. */
  readonly size?:Float64Array;
}

// A module-private copy descriptor is used only for the ring's borrowed
// circular storage. No internal path adopts or exposes a caller buffer.
interface CopyWindow {readonly start:number;readonly length:number}
const copyWindows=new WeakMap<NumericColumns,CopyWindow>();
function copyColumn(source:Float64Array,window:CopyWindow|undefined):Float64Array {
  if(window===undefined)return new Float64Array(source);
  const {start,length}=window;
  const out=new Float64Array(length),first=Math.min(length,source.length-start);
  out.set(source.subarray(start,start+first));
  if(first<length)out.set(source.subarray(0,length-first),first);
  return out;
}
/** Internal: copy a logical circular window directly into its owned snapshot. */
export function copyColumnarWindow(columns:NumericColumns,start:number,length:number):ColumnarData {
  const request:NumericColumns={...columns};
  copyWindows.set(request,{start,length});
  try{return new ColumnarData(request);}finally{copyWindows.delete(request);}
}

/** Owned, read-only binary64 columns. Does not expose the backing buffers. */
export class ColumnarData implements Iterable<DataPoint> {
  readonly #x:Float64Array;
  readonly #y:Float64Array;
  readonly #size:Float64Array|undefined;
  constructor(columns:NumericColumns){
    if(new.target!==ColumnarData)throw new TypeError('ColumnarData does not support subclassing');
    const {x,y,size}=columns;
    if(!(x instanceof Float64Array)||!(y instanceof Float64Array)||(size!==undefined&&!(size instanceof Float64Array)))throw new TypeError('Expected Float64Array columns');
    if(x.length>0xffffffff)throw new RangeError('Column length exceeds source index capacity');
    if(x.length!==y.length||(size!==undefined&&size.length!==x.length))throw new RangeError('Column lengths must match');
    const window=copyWindows.get(columns);
    if(window!==undefined){
      const {start,length}=window;
      if(!Number.isSafeInteger(start)||start<0||start>=Math.max(1,x.length)||!Number.isSafeInteger(length)||length<0||length>x.length)throw new RangeError('Invalid circular column window');
    }
    this.#x=copyColumn(x,window);this.#y=copyColumn(y,window);this.#size=size===undefined?undefined:copyColumn(size,window);
    if(this.#x.length!==this.#y.length||(this.#size!==undefined&&this.#size.length!==this.#x.length))throw new RangeError('Column lengths must match');
    for(let i=0;i<this.#x.length;i++){
      if(!Number.isFinite(this.#x[i]!)||!finiteOrMissing(this.#y[i]!)||(this.#size!==undefined&&!finiteOrMissing(this.#size[i]!)))throw new RangeError('Invalid numeric column value');
    }
    Object.freeze(this);
  }
  get length():number{return this.#x.length;}
  xAt(index:number):number|undefined{return Number.isInteger(index)?this.#x[index]:undefined;}
  yAt(index:number):number|null|undefined{
    const value=Number.isInteger(index)?this.#y[index]:undefined;return Number.isNaN(value)?null:value;
  }
  sizeAt(index:number):number|undefined{
    const value=Number.isInteger(index)?this.#size?.[index]:undefined;return Number.isNaN(value)?undefined:value;
  }
  at(index:number):DataPoint|undefined{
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

interface AxisSummary {
  readonly bounds:Bounds;
  readonly integral:boolean;
  readonly negativeZero:boolean;
  readonly positiveZero:boolean;
}
interface DataRun {readonly start:number;readonly end:number;readonly ascending:boolean}
interface ColumnarSummary {
  readonly x:AxisSummary|undefined;
  readonly y:AxisSummary|undefined;
  readonly runs:readonly DataRun[]|undefined;
}
// Limit retained gap metadata on adversarial alternating-null inputs.
const RUN_CACHE_LIMIT=16_384;
const summaries=new WeakMap<ColumnarData,ColumnarSummary>();
function axisAccumulator(){
  let min=Infinity,max=-Infinity,integral=true,negativeZero=false,positiveZero=false;
  return {
    add(v:number){
      // Strict comparisons preserve the first zero's sign, as extent() does.
      if(v<min)min=v;if(v>max)max=v;
      if(!Number.isInteger(v))integral=false;
      if(v===0){if(Object.is(v,-0))negativeZero=true;else positiveZero=true;}
    },
    finish():AxisSummary|undefined{
      return min===Infinity?undefined:Object.freeze({bounds:Object.freeze([min,max] as const),integral,negativeZero,positiveZero});
    },
  };
}
/** Internal, weakly keyed metadata for owned immutable columns only. */
export function columnarSummary(data:ColumnarData):ColumnarSummary {
  const cached=summaries.get(data);if(cached)return cached;
  const x=axisAccumulator(),y=axisAccumulator();
  let runs:DataRun[]|undefined=[],start=-1,previous=0,ascending=true;
  function flush(end:number):void {
    if(start<0)return;
    if(runs!==undefined){
      if(runs.length===RUN_CACHE_LIMIT)runs=undefined;
      else runs.push(Object.freeze({start,end,ascending}));
    }
    start=-1;
  }
  for(let i=0;i<data.length;i++){
    const xv=data.xAt(i)!,yv=data.yAt(i)!;
    x.add(xv);
    if(yv===null){flush(i);continue;}
    y.add(yv);
    if(start<0){start=i;ascending=true;}
    else if(xv<previous)ascending=false;
    previous=xv;
  }
  flush(data.length);
  const summary=Object.freeze({x:x.finish(),y:y.finish(),runs:runs===undefined?undefined:Object.freeze(runs)});
  summaries.set(data,summary);return summary;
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
  let start=0;
  for(let i=0;i<data.length;i++){
    if(yAt(data,i)===null){if(i>start)visit(start,i,requireAscending?true:undefined);start=i+1;}
    else if(requireAscending&&i>start&&xAt(data,i)<xAt(data,i-1))throw new RangeError('Area requires nondecreasing X order within a segment');
  }
  if(start<data.length)visit(start,data.length,requireAscending?true:undefined);
}
