import type {ColumnarData} from './data.js';
import type {StackFifoOverlap} from './stack-alignment.js';
import type {StackTotals} from './stack-totals.js';

export interface StackEndpoints {
  readonly data:ColumnarData;
  readonly endpoints:Float64Array;
  readonly extent:readonly [number,number]|undefined;
}
/** Reuse the exact cumulative endpoints of the retained source suffix.
 * Every old/new stack member has the same proven aligned overlap, so a
 * newly appended X is independent of every retained category after the
 * ordinary uniqueness checks succeed. Accumulate only the tail, in the
 * original series order, with fresh ordinal scratch state. */
export function extendStackEndpoints(old:StackEndpoints,data:ColumnarData,count:number,overlap:StackFifoOverlap,totals:StackTotals):Omit<StackEndpoints,'data'> {
  let expired=0;
  for(let i=0;i<overlap.offset;i++)if(old.data.yAt(i)!==null)expired++;
  const retained=old.endpoints.length/2-expired;
  if(retained<0||retained>count||retained>overlap.count)throw new Error('Invalid stacked FIFO endpoint overlap');
  if(expired===0&&retained===count)return {endpoints:old.endpoints,extent:old.extent};
  const endpoints=new Float64Array(count*2),end=retained*2;
  endpoints.set(old.endpoints.subarray(expired*2));
  let min=Infinity,max=-Infinity;
  if(expired===0&&old.extent){
    [min,max]=old.extent;
  }else{
    // Do not keep an expired extreme. Scan only copied numerical endpoints,
    // with the exact signed-zero behavior of the original extent reduction.
    for(let i=0;i<end;i+=2){
      min=Math.min(min,endpoints[i]!,endpoints[i+1]!);
      max=Math.max(max,endpoints[i]!,endpoints[i+1]!);
    }
  }
  let out=end;
  for(let i=overlap.count;i<data.length;i++){
    const y=data.yAt(i)!;
    if(y===null)continue;
    totals.append(undefined,y,endpoints,out,i-overlap.count);
    min=Math.min(min,endpoints[out]!,endpoints[out+1]!);
    max=Math.max(max,endpoints[out]!,endpoints[out+1]!);
    out+=2;
  }
  if(out!==endpoints.length)throw new Error('Invalid stacked FIFO endpoint count');
  return {endpoints,extent:count?Object.freeze([min,max] as const):undefined};
}
