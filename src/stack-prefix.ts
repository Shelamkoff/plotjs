import type {ColumnarData} from './data.js';
import {composedSummary} from './composed-summary.js';
import type {StackTotals} from './stack-totals.js';

interface OrderedSource {
  readonly data:ColumnarData;
  readonly descending:boolean;
}
/** X uniqueness has already been validated for every prefix member.
 * Binary search uses the same finite-number/SameValueZero equality as the map. */
function findValue(source:OrderedSource,x:number):number|null {
  const {data,descending}=source;
  let lo=0,hi=data.length;
  while(lo<hi){
    const mid=lo+Math.floor((hi-lo)/2),value=data.xAt(mid)!;
    if(descending?value>x:value<x)lo=mid+1;else hi=mid;
  }
  return lo<data.length&&data.xAt(lo)===x?data.yAt(lo)!:null;
}
/** Restore the exact Kahan state of a validated immutable prefix.
 *
 * The cached endpoints alone do not contain the compensation terms. Never
 * subtract old sums or treat a rounded endpoint as an exact accumulator.
 * Either replay the prefix in member order, or, for a small suffix and
 * strictly ordered X sources, replay only a requested category. Every
 * category receives exactly the same ordered sequence of nonmissing values.
 * All lookup metadata and totals are candidate-local scratch storage. */
export function restoreStackPrefix(totals:StackTotals,prefix:readonly ColumnarData[],suffixRows:number):((x:number)=>void)|undefined {
  if(suffixRows===0)return undefined;
  // All nonempty members have proven identical ordered X columns.
  // Restore their exact state by ordinal; no X lookups are needed.
  if(totals.aligned){
    const scratch=new Float64Array(2);
    for(const data of prefix)for(let i=0;i<data.length;i++){
      const y=data.yAt(i)!;
      if(y!==null)totals.append(undefined,y,scratch,0,i);
    }
    return undefined;
  }
  let rows=0,searchCost=0,ordered=true;
  const sources:OrderedSource[]=[];
  for(const data of prefix){
    if(!data.length)continue;
    const {order}=composedSummary(data);
    rows+=data.length;
    if(order==='unordered'||order==='duplicate')ordered=false;
    searchCost+=Math.ceil(Math.log2(data.length+1))+1;
    sources.push({data,descending:order==='descending'});
  }
  const scratch=new Float64Array(2);
  // Conservative crossover: avoid a lookup strategy on large suffixes,
  // even when a particular input happens to contain many missing rows.
  if(ordered&&sources.length&&suffixRows*searchCost<rows/2){
    const restored=new Set<number>();
    return x=>{
      if(restored.has(x))return;
      for(const source of sources){
        const value=findValue(source,x);
        if(value!==null)totals.append(x,value,scratch,0);
      }
      restored.add(x);
    };
  }
  for(const data of prefix)for(let i=0;i<data.length;i++){
    const y=data.yAt(i)!;
    if(y!==null)totals.append(data.xAt(i)!,y,scratch,0);
  }
  return undefined;
}
