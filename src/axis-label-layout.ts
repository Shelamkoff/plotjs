import type {Tick} from './scene.js';

/** Centered logical-pixel bounds along the physical axis. The caller
 * supplies metrics consistent with its actual font and text renderer. */
export interface AxisLabelMetrics {readonly width:number;readonly height:number}
export type AxisLabelMeasurer=(label:string,font:string)=>AxisLabelMetrics;
export interface AxisLabelLayoutOptions {
  readonly measure:AxisLabelMeasurer;
  /** Minimum gap between retained label intervals; default 4 CSS pixels. */
  readonly minGap?:number;
}
interface LabelLayout {
  readonly measure:AxisLabelMeasurer;
  readonly minGap:number;
}
export function resolveAxisLabelLayout(options:AxisLabelLayoutOptions|undefined):LabelLayout|undefined {
  if(options===undefined)return undefined;
  if(options===null||typeof options!=='object')throw new TypeError('Invalid axis label layout');
  const {measure,minGap=4}=options;
  if(typeof measure!=='function')throw new TypeError('Invalid axis label measurer');
  if(!Number.isFinite(minGap)||minGap<0)throw new RangeError('Invalid axis label minimum gap');
  return {measure:Function.prototype.bind.call(measure,options) as AxisLabelMeasurer,minGap};
}
interface Interval {readonly index:number;readonly start:number;readonly end:number}
/** Select a maximum-cardinality nonoverlapping subset of one axis's
 * measured label intervals. Preserve tick order and grid geometry. */
export function arrangeAxisLabels(ticks:readonly Tick[],horizontal:boolean,font:string,options:LabelLayout|undefined):readonly Tick[] {
  if(options===undefined||!ticks.length)return ticks;
  const {measure,minGap}=options;
  const intervals:Interval[]=[];
  for(let index=0;index<ticks.length;index++){
    const tick=ticks[index]!,metrics=measure(tick.label,font);
    if(metrics===null||typeof metrics!=='object')throw new TypeError('Invalid axis label metrics');
    const {width,height}=metrics;
    if(!Number.isFinite(width)||width<0||!Number.isFinite(height)||height<0)throw new RangeError('Invalid axis label metrics');
    const half=(horizontal?width:height)/2,start=tick.position-half,end=tick.position+half;
    if(!Number.isFinite(start)||!Number.isFinite(end))throw new RangeError('Unrepresentable axis label interval');
    intervals.push({index,start,end});
  }
  // Sorting by earliest finishing interval is optimal for the unweighted
  // cardinality problem, including unequal label widths and reversed axes.
  intervals.sort((a,b)=>a.end-b.end||a.start-b.start||a.index-b.index);
  let lastEnd=-Infinity,selected=0;
  const keep=new Uint8Array(ticks.length);
  for(const interval of intervals){
    if(interval.start>=lastEnd&&interval.start-lastEnd>=minGap){
      keep[interval.index]=1;lastEnd=interval.end;selected++;
    }
  }
  if(selected===ticks.length)return ticks;
  return Object.freeze(ticks.map((tick,index)=>keep[index]?tick:Object.freeze({...tick,labelVisible:false})));
}
