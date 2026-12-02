import type {ChartSpec} from './scene.js';
import type {DataPoint,SeriesSpec} from './series.js';
import {nonempty} from './theme.js';

export interface AppendSeriesOptions {
  /** Keep at most this many newest rows, including missing values. Zero clears the series. */
  readonly maxPoints?:number;
}
function locate(spec:ChartSpec,id:string):{index:number;series:SeriesSpec} {
  nonempty(id);
  if(!Array.isArray(spec.series))throw new TypeError('Expected series array');
  let index=-1;
  for(let i=0;i<spec.series.length;i++)if(spec.series[i]!.id===id){
    if(index!==-1)throw new TypeError('Duplicate series ID: '+id);
    index=i;
  }
  if(index===-1)throw new RangeError('Unknown series: '+id);
  const series=spec.series[index]!;
  if(!Array.isArray(series.data))throw new TypeError('Expected point array');
  return {index,series};
}
function replace(spec:ChartSpec,index:number,series:SeriesSpec,data:DataPoint[]):ChartSpec {
  const next=spec.series.slice();
  next[index]={...series,data:Object.freeze(data)};
  return {...spec,series:Object.freeze(next)};
}
/** Copy the new row array, share row records and untouched series. Validation happens at build/update. */
export function replaceSeriesData(spec:ChartSpec,id:string,data:readonly DataPoint[]):ChartSpec {
  const {index,series}=locate(spec,id);
  if(!Array.isArray(data))throw new TypeError('Expected point array');
  return replace(spec,index,series,data.slice());
}
/** Append in source order. Copy only the retained suffix, not discarded history. */
export function appendSeriesData(spec:ChartSpec,id:string,data:readonly DataPoint[],options:AppendSeriesOptions={}):ChartSpec {
  const {index,series}=locate(spec,id);
  if(!Array.isArray(data))throw new TypeError('Expected point array');
  const limit=options.maxPoints;
  if(limit!==undefined&&(!Number.isSafeInteger(limit)||limit<0||limit>0xffffffff))throw new RangeError('Invalid maxPoints');
  const old=series.data,total=old.length+data.length,length=limit===undefined?total:Math.min(total,limit);
  if(length>0xffffffff)throw new RangeError('Series length exceeds array capacity');
  if(data.length===0&&length===old.length)return spec;
  const kept=new Array<DataPoint>(length),from=total-length;
  // Copy only the retained suffix. Never visit discarded rows or use a huge spread.
  for(let i=0;i<length;i++){
    const sourceIndex=from+i;
    kept[i]=sourceIndex<old.length?old[sourceIndex]!:data[sourceIndex-old.length]!;
  }
  return replace(spec,index,series,kept);
}
