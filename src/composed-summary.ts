import {columnarSummary,countNonNull,visitSegmentedXRows} from './data.js';
import type {ColumnarData} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';

type Order='ascending'|'descending'|'trivial'|'unordered'|'duplicate';
interface ComposedSummary {
  readonly order:Order;
  readonly duplicate:boolean;
  readonly count:number;
}
// Immutable scalar metadata only; no source, Set or previous-summary link.
const summaries=new WeakMap<ColumnarData,ComposedSummary>();
/** Scan adjacent X pairs, including rows with missing Y. SameValueZero
 * equality is exact for finite coordinates, including both signs of zero. */
function scanOrder(data:ColumnarData,start=0,order:Order='trivial'):Order {
  if(start>=data.length-1)return order;
  let previous=data.xAt(start)!;
  if(data.length-start>=64&&visitSegmentedXRows(data,start+1,data.length,(_i,x)=>{
    if(x===previous){order='duplicate';return false;}
    const direction=x>previous?'ascending':'descending';
    if(order!=='trivial'&&order!==direction){order='unordered';return false;}
    order=direction;previous=x;return true;
  }))return order;
  for(let i=start+1;i<data.length;i++){
    const x=data.xAt(i)!;
    if(x===previous)return 'duplicate';
    const direction=x>previous?'ascending':'descending';
    if(order!=='trivial'&&order!==direction)return 'unordered';
    order=direction;previous=x;
  }
  return order;
}
function fullOrder(data:ColumnarData):Order {
  const order=scanOrder(data);
  if(order!=='unordered')return order;
  const seen=new Set<number>();
  let duplicate=false;
  if(visitSegmentedXRows(data,0,data.length,(_i,x)=>{
    if(seen.has(x)){duplicate=true;return false;}
    seen.add(x);return true;
  }))return duplicate?'duplicate':'unordered';
  for(let i=0;i<data.length;i++){
    const x=data.xAt(i)!;
    if(seen.has(x))return 'duplicate';
    seen.add(x);
  }
  return 'unordered';
}
/** Count from existing bounded runs; for fragmented overlapping snapshots,
 * reuse the old exact count if reading changed rows is cheaper than a scan. */
function visibleCount(data:ColumnarData,previous:ColumnarData|undefined,old:ComposedSummary|undefined,overlap:{offset:number;count:number}|undefined):number {
  const runs=columnarSummary(data).runs;
  let count=0;
  if(runs!==undefined){
    for(const run of runs)count+=run.end-run.start;
  }else if(previous&&old&&!old.duplicate&&overlap&&overlap.offset+data.length-overlap.count<data.length){
    count=old.count;
    for(let i=0;i<overlap.offset;i++)if(previous.yAt(i)!==null)count--;
    for(let i=overlap.count;i<data.length;i++)if(data.yAt(i)!==null)count++;
  }else count=countNonNull(data);
  return count;
}
/** Prove uniqueness only from actual immutable snapshots. A retained
 * strictly monotone suffix is unique; validate every appended edge.
 * If direction changes, full validation is required (not rejection).
 * A formerly invalid or nonmonotone source never proves uniqueness. */
export function composedSummary(data:ColumnarData,previous?:ColumnarData):ComposedSummary {
  const cached=summaries.get(data);if(cached)return cached;
  const old=previous===undefined?undefined:summaries.get(previous);
  const overlap=previous!==undefined&&old!==undefined&&!old.duplicate?snapshotOverlap(previous,data):undefined;
  let order:Order;
  if(overlap&&old&&old.order!=='unordered'){
    order=scanOrder(data,overlap.count-1,overlap.count===1?'trivial':old.order);
    if(order==='unordered')order=fullOrder(data);
  }else order=fullOrder(data);
  const duplicate=order==='duplicate';
  const summary=Object.freeze({order,duplicate,count:duplicate?0:visibleCount(data,previous,old,overlap)});
  summaries.set(data,summary);return summary;
}
