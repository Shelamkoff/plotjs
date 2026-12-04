import {ColumnarData} from './data.js';
import {composedSummary} from './composed-summary.js';
import type {SeriesSpec} from './series.js';

// These are conservative candidate-local bounds, not public settings.
// Shared categories use the same <=32 MiB of numeric lanes as aligned stacks.
const MAX_SHARED=1024*1024,MAX_ROWS=4*1024*1024,MAX_MEMBERS=8,MIN_ROWS=32768;
export const INDEPENDENT_X=0xffffffff;
interface Cursor {
  readonly data:ColumnarData;
  readonly step:1|-1;
  row:number;
  x:number;
  readonly ids:Uint32Array;
}
export interface OrderedStackPlan {
  /** Missing mapping means every category in that source is independent. */
  readonly rows:ReadonlyMap<ColumnarData,Uint32Array>;
  readonly shared:number;
}
/** Candidate-local ordinal plan for a completely recomputed, strictly
 * ordered immutable stack. Never sum Y here or reject an invalid member
 * ahead of the normal validation loop. Each member still validates its
 * own configuration and uniqueness in original order.
 *
 * Only X shared by multiple members needs cumulative state. A category
 * occurring once has a zero baseline and its own exact normalized value.
 * The merge is over all X, including missing Y and signed-zero keys. */
export function orderedStack(group:readonly SeriesSpec[]|undefined,previousSources?:ReadonlyMap<string,ColumnarData>):OrderedStackPlan|undefined {
  if(!group||group.length<2||group.length>MAX_MEMBERS)return undefined;
  let length=0;
  for(const s of group){
    if(!(s.data instanceof ColumnarData))return undefined;
    length+=s.data.length;if(length>MAX_ROWS)return undefined;
  }
  if(length<MIN_ROWS)return undefined;
  const ordered:{data:ColumnarData;descending:boolean;min:number;max:number}[]=[];
  for(const s of group){
    const data=s.data as ColumnarData;
    if(!data.length)continue;
    const {duplicate,order,count}=composedSummary(data,previousSources?.get(s.id));
    if(duplicate||order==='unordered'||count*4<data.length)return undefined;
    const descending=order==='descending';
    ordered.push({data,descending,min:data.xAt(descending?data.length-1:0)!,max:data.xAt(descending?0:data.length-1)!});
  }
  if(ordered.length<2)return undefined;
  // Strictly disjoint intervals need no maps, ordinals or scratch lanes.
  const ranges=[...ordered].sort((a,b)=>a.min-b.min);
  if(ranges.every((range,i)=>i===0||ranges[i-1]!.max<range.min))return {rows:new Map(),shared:0};
  const rows=new Map<ColumnarData,Uint32Array>(),cursors:Cursor[]=[];
  for(const {data,descending,min} of ordered){
    let ids=rows.get(data);
    if(!ids){ids=new Uint32Array(data.length);rows.set(data,ids);}
    cursors.push({data,step:descending?-1:1,row:descending?data.length-1:0,x:min,ids});
  }
  let shared=0;
  // Small bounded fan-in: a linear minimum selection avoids heap nodes,
  // sorting, numeric-key maps and per-category objects.
  while(true){
    let x=Infinity,matches=0;
    for(const c of cursors){
      if(c.x<x){x=c.x;matches=1;}else if(c.x===x)matches++;
    }
    if(x===Infinity)break;
    if(matches>1&&shared===MAX_SHARED)return undefined;
    const ordinal=matches>1?shared++:INDEPENDENT_X;
    for(const c of cursors)if(c.x===x){
      c.ids[c.row]=ordinal;c.row+=c.step;
      c.x=c.row>=0&&c.row<c.data.length?c.data.xAt(c.row)!:Infinity;
    }
  }
  return {rows,shared};
}
/** A single occurrence has no other contributors, and Kahan with an
 * initially zero state produces exactly the normalized input endpoint. */
export function writeIndependent(value:number,out:Float64Array,offset:number):void {
  out[offset]=0;out[offset+1]=value===0?0:value;
}
