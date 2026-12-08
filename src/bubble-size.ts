import type {ColumnarData} from './data.js';
import {visitSegmentedRows} from './data.js';
import {isRingSnapshot,snapshotOverlap} from './ring-buffer.js';

export interface BubbleSizeSummary {
  readonly max:number;
  /** Infinity denotes an empty positive-size prefix. */
  readonly minPositive:number;
  readonly count:number;
  readonly invalid:boolean;
}
interface BlockMetadata {
  readonly size:number;
  // Logical row zero lies phase rows into the first aligned block.
  readonly phase:number;
  readonly blocks:readonly BubbleSizeSummary[];
}
interface SizeMetadata {
  readonly summary:BubbleSizeSummary;
  readonly layout?:BlockMetadata;
}
const summaries=new WeakMap<ColumnarData,SizeMetadata>();
const MIN_BLOCK_SIZE=1024,MAX_BLOCKS=4096;
export function validBubbleSize(size:number|undefined):size is number {
  return typeof size==='number'&&Number.isFinite(size)&&size>=0;
}
function scan(data:ColumnarData,start:number,end:number):BubbleSizeSummary {
  let max=0,minPositive=Infinity,count=0,invalid=false;
  // Preserve the maximum of the valid prefix before the first invalid row.
  if(visitSegmentedRows(data,start,end,(_row,_x,_y,size)=>{
    if(!validBubbleSize(size)){invalid=true;return false;}
    if(size>0){if(size>max)max=size;if(size<minPositive)minPositive=size;count++;}
    return true;
  }))return Object.freeze({max,minPositive,count,invalid});
  for(let i=start;i<end;i++){
    if(data.yAt(i)===null)continue;
    const size=data.sizeAt(i);
    if(!validBubbleSize(size)){invalid=true;break;}
    if(size>0){if(size>max)max=size;if(size<minPositive)minPositive=size;count++;}
  }
  return Object.freeze({max,minPositive,count,invalid});
}
/** Lazily summarize immutable Bubble sources. Only real ring snapshots store
 * bounded block metadata. The previous source is used solely as overlap proof;
 * a cached result never retains it or any borrowed ring buffer. */
export function columnarBubbleSizes(data:ColumnarData,previous?:ColumnarData):BubbleSizeSummary {
  const cached=summaries.get(data);
  if(cached!==undefined)return cached.summary;
  if(!isRingSnapshot(data)){
    const summary=scan(data,0,data.length);
    summaries.set(data,{summary});
    return summary;
  }
  const minimum=Math.max(MIN_BLOCK_SIZE,Math.ceil(data.length/MAX_BLOCKS));
  const before=previous===undefined?undefined:summaries.get(previous);
  const old=before?.layout;
  const overlap=previous!==undefined&&old!==undefined&&!before!.summary.invalid&&old.size>=minimum?snapshotOverlap(previous,data):undefined;
  const size=overlap?old!.size:minimum,phase=overlap?(old!.phase+overlap.offset)%size:0;
  let max=0,minPositive=Infinity,count=0,invalid=false;
  const blocks:BubbleSizeSummary[]=[];
  for(let start=0;start<data.length;){
    const end=Math.min(data.length,start+size-(phase+start)%size);
    let summary:BubbleSizeSummary|undefined;
    if(overlap&&end<=overlap.count){
      const original=start+overlap.offset,block=Math.floor((old!.phase+original)/size);
      const oldStart=Math.max(0,block*size-old!.phase),oldEnd=Math.min(previous!.length,(block+1)*size-old!.phase);
      // A partial boundary may include expired rows or newly appended rows.
      // Reuse only a block whose complete logical interval survived unchanged.
      if(oldStart===original&&oldEnd===end+overlap.offset)summary=old!.blocks[block];
    }
    summary??=scan(data,start,end);
    blocks.push(summary);
    if(summary.max>max)max=summary.max;
    if(summary.minPositive<minPositive)minPositive=summary.minPositive;
    count+=summary.count;
    if(summary.invalid){invalid=true;break;}
    start=end;
  }
  const summary=Object.freeze({max,minPositive,count,invalid});
  summaries.set(data,{summary,layout:Object.freeze({size,phase,blocks:Object.freeze(blocks)})});
  return summary;
}


/** Keep the exact existing binary64 operation order for all callers. */
export function bubbleRadius(size:number,rootDomain:number,radius:number):number {
  return radius*(Math.sqrt(size)/rootDomain);
}
export interface BubbleVisibility {readonly count:number;readonly skipThrough:number}
interface VisibilityCount extends BubbleVisibility {readonly rootDomain:number;readonly radius:number}
// One scalar result per immutable source. Do not retain parameter histories,
// per-row radii, selections or previous-source references.
const visibilityCounts=new WeakMap<ColumnarData,VisibilityCount>();
/** Count representable positive radii before allocating coordinate storage.
 * Valid positive operands make the existing radius function nondecreasing;
 * endpoint classification is exact, including subnormal rounding to zero.
 * The caller has already validated sizes and the effective size domain.
 * A mixed scan tightens proven invisible/visible size bounds, evaluating
 * sqrt only for as-yet unclassified sizes. */
export function columnarBubbleVisibility(data:ColumnarData,rootDomain:number,radius:number):BubbleVisibility {
  const summary=columnarBubbleSizes(data);
  if(summary.invalid)throw new RangeError('Bubble size must be finite and nonnegative');
  if(!summary.count||bubbleRadius(summary.max,rootDomain,radius)===0)return {count:0,skipThrough:summary.max};
  if(bubbleRadius(summary.minPositive,rootDomain,radius)>0)return {count:summary.count,skipThrough:0};
  const cached=visibilityCounts.get(data);
  if(cached?.rootDomain===rootDomain&&cached.radius===radius)return cached;
  // The full-summary endpoint tests proved these two initial bounds.
  let invisibleMax=summary.minPositive,visibleMin=summary.max;
  function classifyBlock(s:BubbleSizeSummary):number|undefined {
    if(!s.count||s.max<=invisibleMax)return 0;
    if(s.minPositive>=visibleMin)return s.count;
    if(bubbleRadius(s.max,rootDomain,radius)===0){
      invisibleMax=Math.max(invisibleMax,s.max);return 0;
    }
    if(bubbleRadius(s.minPositive,rootDomain,radius)>0){
      visibleMin=Math.min(visibleMin,s.minPositive);return s.count;
    }
    return undefined;
  }
  function scanVisible(start:number,end:number):number {
    let count=0;
    if(visitSegmentedRows(data,start,end,(_row,_x,_y,size)=>{
      if(size<=invisibleMax)return;
      if(size>=visibleMin){count++;return;}
      if(bubbleRadius(size,rootDomain,radius)>0){visibleMin=size;count++;}
      else invisibleMax=size;
    }))return count;
    for(let i=start;i<end;i++){
      if(data.yAt(i)===null)continue;
      const size=data.sizeAt(i)!;
      if(size<=invisibleMax)continue;
      if(size>=visibleMin){count++;continue;}
      if(bubbleRadius(size,rootDomain,radius)>0){visibleMin=size;count++;}
      else invisibleMax=size;
    }
    return count;
  }
  const layout=summaries.get(data)!.layout;
  let count=0;
  if(layout){
    let start=0;
    for(const block of layout.blocks){
      const end=Math.min(data.length,start+layout.size-(layout.phase+start)%layout.size);
      count+=classifyBlock(block)??scanVisible(start,end);
      start=end;
    }
  }else count=scanVisible(0,data.length);
  const result=Object.freeze({rootDomain,radius,count,skipThrough:invisibleMax});
  visibilityCounts.set(data,result);
  return result;
}
export function columnarVisibleBubbleCount(data:ColumnarData,rootDomain:number,radius:number):number {
  return columnarBubbleVisibility(data,rootDomain,radius).count;
}
