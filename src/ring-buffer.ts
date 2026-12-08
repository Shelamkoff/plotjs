import {ColumnarData,createRingColumnStorage,copyColumnarSuffixInto} from './data.js';
import type {SeriesData} from './data.js';
import type {DataPoint} from './series.js';
import {RingSummaryCache} from './ring-summary.js';

// Provenance is weakly keyed and never retains the mutable ring or old snapshots.
export interface SnapshotPosition {readonly epoch:object;readonly end:number;readonly length:number}
const positions=new WeakMap<ColumnarData,SnapshotPosition>();
/** Internal: only actual ring snapshots have trusted FIFO provenance. */
export function isRingSnapshot(data:ColumnarData):boolean{return positions.has(data);}
/** An immutable position token has no reference to a source or ring. */
export function snapshotPosition(data:ColumnarData):SnapshotPosition|undefined{return positions.get(data);}
/** Internal: logical suffix of an earlier position that survives in the later snapshot. */
export function positionOverlap(a:SnapshotPosition|undefined,next:ColumnarData):{offset:number;count:number}|undefined {
  const b=positions.get(next);
  if(!a||!b||a.epoch!==b.epoch||b.end<=a.end)return undefined;
  const start=b.end-b.length,oldStart=a.end-a.length;
  if(start<oldStart||start>=a.end)return undefined;
  return {offset:start-oldStart,count:a.end-start};
}
export function snapshotOverlap(previous:ColumnarData,next:ColumnarData):{offset:number;count:number}|undefined {
  return positionOverlap(positions.get(previous),next);
}

type EncodedPoint=readonly [x:number,y:number,size:number];
function encode(point:DataPoint|undefined):EncodedPoint {
  if(point===null||typeof point!=='object')throw new TypeError('Expected a point record');
  // Read each property exactly once, including caller-defined accessors.
  const {x,y,size}=point;
  if(!Number.isFinite(x)||(y!==null&&!Number.isFinite(y))||(size!==undefined&&!Number.isFinite(size)))throw new RangeError('Invalid point value');
  return [x,y===null?NaN:y,size??NaN];
}

export interface RingBufferOptions {
  /** Contiguous by default; segmented shares immutable physical blocks across snapshots. */
  readonly snapshotStorage?:'contiguous'|'segmented';
}

/** Fixed-capacity mutable ingestion; publish immutable snapshots to charts. */
export class RingBuffer {
  readonly #x:Float64Array;
  readonly #y:Float64Array;
  readonly #size:Float64Array;
  readonly #publish:ReturnType<typeof createRingColumnStorage>['publish'];
  readonly #invalidateSegments:ReturnType<typeof createRingColumnStorage>['invalidate'];
  readonly #clearSegments:ReturnType<typeof createRingColumnStorage>['clear'];
  #next=0;
  #length=0;
  #busy=false;
  #snapshot:ColumnarData|undefined;
  #summaries:RingSummaryCache|undefined;
  #epoch:object={};
  #end=0;

  constructor(capacity:number,options:RingBufferOptions={}){
    if(new.target!==RingBuffer)throw new TypeError('RingBuffer does not support subclassing');
    if(!Number.isSafeInteger(capacity)||capacity<=0||capacity>0xffffffff)throw new RangeError('Invalid ring capacity');
    const mode=options.snapshotStorage;
    if(mode!==undefined&&mode!=='contiguous'&&mode!=='segmented')throw new TypeError('Invalid snapshotStorage');
    const storage=createRingColumnStorage(capacity,mode==='segmented');
    this.#x=storage.x;this.#y=storage.y;this.#size=storage.size;this.#publish=storage.publish;
    this.#invalidateSegments=storage.invalidate;this.#clearSegments=storage.clear;
    Object.freeze(this);
  }
  get capacity():number{return this.#x.length;}
  get length():number{return this.#length;}
  #physical(index:number):number{return (this.#next-this.#length+index+this.capacity)%this.capacity;}
  at(index:number):DataPoint|undefined {
    if(!Number.isInteger(index)||index<0||index>=this.#length)return undefined;
    const i=this.#physical(index),x=this.#x[i]!,rawY=this.#y[i]!,size=this.#size[i]!;
    const y=Number.isNaN(rawY)?null:rawY;
    return Number.isNaN(size)?{x,y}:{x,y,size};
  }
  #assertIdle():void {if(this.#busy)throw new Error('Ring buffer is busy');}
  #write(x:number,y:number,size:number):void {
    const i=this.#next;
    this.#x[i]=x;this.#y[i]=y;this.#size[i]=size;
    this.#next=i+1===this.capacity?0:i+1;
    if(this.#length<this.capacity)this.#length++;
  }
  #advance(count:number):void {
    // Reset the epoch before losing integer precision, without retaining old snapshots.
    if(count>Number.MAX_SAFE_INTEGER-this.#end){this.#epoch={};this.#end=this.#length;}
    else this.#end+=count;
    this.#snapshot=undefined;
  }
  append(point:DataPoint):void {
    this.#assertIdle();this.#busy=true;
    try{
      const [x,y,size]=encode(point);
      const next=this.#next;
      this.#write(x,y,size);this.#summaries?.invalidate(next,1);this.#invalidateSegments?.(next,1);this.#advance(1);
    }finally{this.#busy=false;}
  }
  /** Append a validated owned columnar suffix, or validate every row before committing. */
  appendMany(data:SeriesData):void {
    this.#assertIdle();this.#busy=true;
    try{
      if(!(data instanceof ColumnarData)&&!Array.isArray(data))throw new TypeError('Expected point array or ColumnarData');
      const count=data.length;
      if(!Number.isSafeInteger(count)||count<0||count>0xffffffff)throw new RangeError('Invalid batch length');
      const kept=Math.min(count,this.capacity),from=count-kept;
      if(count===0)return;
      const next=this.#next;
      if(!(data instanceof ColumnarData&&copyColumnarSuffixInto(data,{x:this.#x,y:this.#y,size:this.#size},next,count))){
        const x=new Float64Array(kept),y=new Float64Array(kept),size=new Float64Array(kept);
        for(let i=0;i<count;i++){
          const [px,py,ps]=encode(data instanceof ColumnarData?data.at(i):data[i]);
          if(i>=from){const j=i-from;x[j]=px;y[j]=py;size[j]=ps;}
        }
        // Mutable rows and untrusted lookalikes retain exactly the
        // existing validate-before-commit semantics.
        const first=Math.min(kept,this.capacity-next);
        function copy(target:Float64Array,source:Float64Array):void {
          target.set(source.subarray(0,first),next);
          if(first<kept)target.set(source.subarray(first),0);
        }
        copy(this.#x,x);copy(this.#y,y);copy(this.#size,size);
      }
      this.#next=(next+kept)%this.capacity;
      this.#length=Math.min(this.capacity,this.#length+kept);
      this.#summaries?.invalidate(next,kept);this.#invalidateSegments?.(next,kept);this.#advance(count);
    }finally{this.#busy=false;}
  }
  clear():void {
    this.#assertIdle();if(this.#length===0)return;
    this.#length=0;this.#next=0;this.#epoch={};this.#end=0;this.#snapshot=undefined;this.#summaries=undefined;this.#clearSegments?.();
  }
  /** Contiguous O(length), or segmented O(blocks + changed block rows); O(1) while unchanged. */
  snapshot():ColumnarData {
    if(this.#snapshot!==undefined)return this.#snapshot;
    const start=this.#physical(0);
    this.#summaries??=new RingSummaryCache(this.capacity);
    const summary=this.#summaries.summarize(this.#x,this.#y,start,this.#length);
    this.#snapshot=this.#publish(start,this.#length,summary);
    positions.set(this.#snapshot,Object.freeze({epoch:this.#epoch,end:this.#end,length:this.#length}));
    return this.#snapshot;
  }
}
