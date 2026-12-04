import {ColumnarData} from './data.js';
import type {SeriesSpec} from './series.js';
import {snapshotOverlap} from './ring-buffer.js';

// A conservative scratch-storage limit: at most 32 MiB of direct lanes
// per stack, excluding page objects. No direct storage is kept in the cache.
const MAX_ALIGNED_ROWS=1024*1024;
const proofs=new WeakMap<ColumnarData,WeakMap<ColumnarData,boolean>>();
/** Exact SameValueZero comparison over immutable X columns. Store both
 * positive and negative proofs weakly; neither side owns the other. */
function sameX(a:ColumnarData,b:ColumnarData):boolean {
  if(a===b)return true;
  if(a.length!==b.length)return false;
  const cached=proofs.get(a)?.get(b);
  if(cached!==undefined)return cached;
  const n=a.length;
  let equal=true;
  // Cheap rejection for disjoint and shifted windows.
  if(n&&(a.xAt(0)!==b.xAt(0)||a.xAt(n-1)!==b.xAt(n-1)))equal=false;
  else for(let i=1;i<n-1;i++){
    if(a.xAt(i)!==b.xAt(i)){equal=false;break;}
  }
  remember(a,b,equal);
  return equal;
}
function remember(a:ColumnarData,b:ColumnarData,equal:boolean):void {
  let pairs=proofs.get(a);
  if(!pairs){pairs=new WeakMap();proofs.set(a,pairs);}
  pairs.set(b,equal);
}
/** Select ordinal storage only after the current member's uniqueness
 * check. Other members still undergo their original per-series validation.
 * Equality alone does not establish uniqueness or validate their options.
 * Empty members are allowed; they never contribute an ordinal. */
export function alignedStack(group:readonly SeriesSpec[]|undefined,current:ColumnarData,count:number):boolean {
  if(!group||!current.length||current.length>MAX_ALIGNED_ROWS||count*4<current.length)return false;
  for(const s of group){
    const data=s.data;
    if(!(data instanceof ColumnarData))return false;
    if(data.length!==0&&data.length!==current.length)return false;
  }
  for(const s of group){
    const data=s.data as ColumnarData;
    if(data.length&&!sameX(current,data))return false;
  }
  return true;
}

/** A synchronized, low-churn advance of every member of an already
 * validated stack. No source identity or coordinate equality is inferred
 * from equal lengths, domains, timestamps or hashes. */
export interface StackFifoOverlap {readonly offset:number;readonly count:number}
export function alignedStackOverlap(previous:readonly ColumnarData[],next:readonly ColumnarData[]):StackFifoOverlap|undefined {
  if(previous.length!==next.length||!next.length)return undefined;
  const first=next[0]!,old=previous[0]!,overlap=snapshotOverlap(old,first);
  if(!overlap||first.length>MAX_ALIGNED_ROWS||
    overlap.offset+first.length-overlap.count>=Math.max(old.length,first.length)/2)return undefined;
  // Establish all provenance and sizes before comparing any X columns.
  for(let i=1;i<next.length;i++){
    const a=previous[i]!,b=next[i]!;
    if(a.length!==old.length||b.length!==first.length)return undefined;
    const o=snapshotOverlap(a,b);
    if(!o||o.offset!==overlap.offset||o.count!==overlap.count)return undefined;
  }
  for(let i=1;i<next.length;i++){
    const a=previous[i]!,b=next[i]!;
    if(b===first)continue;
    if(!sameX(old,a))return undefined;
    // The aligned old windows and identical overlap prove every retained X.
    for(let j=overlap.count;j<first.length;j++)if(first.xAt(j)!==b.xAt(j))return undefined;
  }
  // Alignment is a property of immutable columns, independent of successful
  // rendering or later duplicate/width/baseline validation.
  for(let i=1;i<next.length;i++)remember(first,next[i]!,true);
  return overlap;
}
