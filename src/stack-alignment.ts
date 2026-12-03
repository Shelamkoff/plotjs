import {ColumnarData} from './data.js';
import type {SeriesSpec} from './series.js';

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
  let pairs=proofs.get(a);
  if(!pairs){pairs=new WeakMap();proofs.set(a,pairs);}
  pairs.set(b,equal);
  return equal;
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
