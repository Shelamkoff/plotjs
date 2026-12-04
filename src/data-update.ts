import type {ChartSpec} from './scene.js';
import type {DataPoint,SeriesSpec} from './series.js';
import {ColumnarData,pointAt} from './data.js';
import type {SeriesData} from './data.js';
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
  if(!(series.data instanceof ColumnarData)&&!Array.isArray(series.data))throw new TypeError('Expected point array');
  return {index,series};
}
function replace(spec:ChartSpec,index:number,series:SeriesSpec,data:SeriesData):ChartSpec {
  const next=spec.series.slice();
  next[index]={...series,data:data instanceof ColumnarData?data:Object.freeze(data)};
  return {...spec,series:Object.freeze(next)};
}
/** Copy the new row array, share row records and untouched series. Validation happens at build/update. */
export function replaceSeriesData(spec:ChartSpec,id:string,data:SeriesData):ChartSpec {
  const {index,series}=locate(spec,id);
  if(!(data instanceof ColumnarData)&&!Array.isArray(data))throw new TypeError('Expected point array');
  return replace(spec,index,series,data instanceof ColumnarData?data:data.slice());
}
/** Append in source order. Copy only the retained suffix, not discarded history. */
export function appendSeriesData(spec:ChartSpec,id:string,data:SeriesData,options:AppendSeriesOptions={}):ChartSpec {
  const {index,series}=locate(spec,id);
  if(!(data instanceof ColumnarData)&&!Array.isArray(data))throw new TypeError('Expected point array');
  const limit=options.maxPoints;
  if(limit!==undefined&&(!Number.isSafeInteger(limit)||limit<0||limit>0xffffffff))throw new RangeError('Invalid maxPoints');
  const old=series.data,total=old.length+data.length,length=limit===undefined?total:Math.min(total,limit);
  if(length>0xffffffff)throw new RangeError('Series length exceeds array capacity');
  if(data.length===0&&length===old.length)return spec;
  const from=total-length;
  if(old instanceof ColumnarData||data instanceof ColumnarData){
    const x=new Float64Array(length),y=new Float64Array(length),size=new Float64Array(length);
    let hasSize=false;
    for(let i=0;i<length;i++){
      const j=from+i,p=(j<old.length?pointAt(old,j):pointAt(data,j-old.length));
      if(p===null||typeof p!=='object')throw new RangeError('Invalid retained row');
      // A caller-owned row may expose getters. Validate and encode the
      // same observation; never reread a validated property during copying.
      const {x:px,y:py,size:ps}=p;
      if(!Number.isFinite(px)||(py!==null&&!Number.isFinite(py))||(ps!==undefined&&!Number.isFinite(ps)))throw new RangeError('Invalid retained row');
      x[i]=px;y[i]=py===null?NaN:py;size[i]=ps??NaN;
      if(ps!==undefined)hasSize=true;
    }
    return replace(spec,index,series,new ColumnarData(hasSize?{x,y,size}:{x,y}));
  }
  const kept=new Array<DataPoint>(length);
  // Copy only the retained suffix. Never visit discarded rows or use a huge spread.
  for(let i=0;i<length;i++){
    const sourceIndex=from+i;
    kept[i]=sourceIndex<old.length?old[sourceIndex]!:data[sourceIndex-old.length]!;
  }
  return replace(spec,index,series,kept);
}
