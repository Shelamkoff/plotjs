import type {Insets,Tick,ValueAxis} from './scene.js';

/** Logical-pixel text bounds, consistent with the actual renderer.
 * They conservatively bound centered intervals and, for auto insets,
 * the outward text extent from its edge-aligned anchor. */
export interface AxisLabelMetrics {readonly width:number;readonly height:number}
export type AxisLabelMeasurer=(label:string,font:string)=>AxisLabelMetrics;
export interface AxisLabelLayoutOptions {
  readonly measure:AxisLabelMeasurer;
  /** Minimum gap between retained label intervals; default 4 CSS pixels. */
  readonly minGap?:number;
  /** Expand configured/default insets to contain all candidate label
   * envelopes; false by default. Reject when the plot cannot fit. */
  readonly autoInsets?:boolean;
}
interface LabelLayout {
  readonly measure:AxisLabelMeasurer;
  readonly minGap:number;
  readonly autoInsets:boolean;
}
export function resolveAxisLabelLayout(options:AxisLabelLayoutOptions|undefined):LabelLayout|undefined {
  if(options===undefined)return undefined;
  if(options===null||typeof options!=='object')throw new TypeError('Invalid axis label layout');
  const {measure,minGap=4,autoInsets=false}=options;
  if(typeof measure!=='function')throw new TypeError('Invalid axis label measurer');
  if(!Number.isFinite(minGap)||minGap<0)throw new RangeError('Invalid axis label minimum gap');
  if(typeof autoInsets!=='boolean')throw new TypeError('Invalid automatic axis insets option');
  return {measure:Function.prototype.bind.call(measure,options) as AxisLabelMeasurer,minGap,autoInsets};
}
function measureLabel(label:string,font:string,options:LabelLayout):AxisLabelMetrics {
  const metrics=options.measure(label,font);
  if(metrics===null||typeof metrics!=='object')throw new TypeError('Invalid axis label metrics');
  const {width,height}=metrics;
  if(!Number.isFinite(width)||width<0||!Number.isFinite(height)||height<0)throw new RangeError('Invalid axis label metrics');
  // Copy observed scalars; never retain an adapter's mutable metric record.
  return {width,height};
}
export function measureAxisLabels(ticks:readonly Tick[],font:string,options:LabelLayout):readonly AxisLabelMetrics[] {
  return ticks.map(tick=>measureLabel(tick.label,font,options));
}
/** Conservative one-pass reservation. All candidate labels contribute
 * before thinning, eliminating iterative layout and density feedback. */
export function reserveAxisInsets(insets:Insets,side:ValueAxis['side'],offset:number,gap:number,metrics:readonly AxisLabelMetrics[]):Insets {
  if(!metrics.length)return insets;
  let width=0,height=0;
  for(const metric of metrics){width=Math.max(width,metric.width);height=Math.max(height,metric.height);}
  const horizontal=side==='top'||side==='bottom';
  const outward=offset+gap+(horizontal?height:width);
  if(!Number.isFinite(outward))throw new RangeError('Unrepresentable automatic axis inset');
  return horizontal
    ?{left:Math.max(insets.left,width/2),right:Math.max(insets.right,width/2),
       top:side==='top'?Math.max(insets.top,outward):insets.top,
       bottom:side==='bottom'?Math.max(insets.bottom,outward):insets.bottom}
    :{top:Math.max(insets.top,height/2),bottom:Math.max(insets.bottom,height/2),
       left:side==='left'?Math.max(insets.left,outward):insets.left,
       right:side==='right'?Math.max(insets.right,outward):insets.right};
}
interface Interval {readonly index:number;readonly start:number;readonly end:number}
/** Select a maximum-cardinality nonoverlapping subset of one axis's
 * measured label intervals. Preserve tick order and grid geometry. */
export function arrangeAxisLabels(ticks:readonly Tick[],horizontal:boolean,font:string,options:LabelLayout|undefined,measured?:readonly AxisLabelMetrics[]):readonly Tick[] {
  if(options===undefined||!ticks.length)return ticks;
  const {minGap}=options;
  const intervals:Interval[]=[];
  for(let index=0;index<ticks.length;index++){
    const tick=ticks[index]!,{width,height}=measured===undefined?measureLabel(tick.label,font,options):measured[index]!;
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
