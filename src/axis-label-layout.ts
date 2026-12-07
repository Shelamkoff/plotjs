import type {Insets,Tick,ValueAxis} from './scene.js';

/** Absolute logical-pixel center and clockwise rotation in degrees.
 * Present only for explicitly rotated tick labels. */
export interface AxisLabelPlacement {
  readonly x:number;
  readonly y:number;
  readonly rotation:number;
}
export function resolveLabelRotation(value:number|undefined):number {
  if(value===undefined)return 0;
  if(!Number.isFinite(value)||value< -90||value>90)throw new RangeError('Axis label rotation must be a finite number in [-90,90]');
  return value||0;
}

export function resolveLabelMaxWidth(value:number|undefined):number|undefined {
  if(value!==undefined&&(!Number.isFinite(value)||value<0))throw new RangeError('Axis label maximum width must be finite and nonnegative');
  return value;
}

/** Logical-pixel text bounds, consistent with the actual renderer.
 * They conservatively bound centered intervals and, for auto insets,
 * the outward text extent from its edge-aligned anchor. */
export interface AxisLabelMetrics {readonly width:number;readonly height:number}
/** Internal measured display form; the original tick label stays intact. */
export interface MeasuredAxisLabel extends AxisLabelMetrics {
  readonly displayLabel?:string;
  readonly hidden?:true;
}
export type AxisLabelMeasurer=(label:string,font:string)=>AxisLabelMetrics;
export interface AxisLabelLayoutOptions {
  readonly measure:AxisLabelMeasurer;
  /** Minimum gap between retained label intervals; default 4 CSS pixels. */
  readonly minGap?:number;
  /** Expand configured/default insets to contain all candidate label
   * envelopes; false by default. Reject when the plot cannot fit. */
  readonly autoInsets?:boolean;
  /** Allocate nonoverlapping secondary-axis bands; requires autoInsets. */
  readonly autoAxisSpacing?:boolean;
  /** Hide perpendicular label conflicts in favor of logical X; requires autoInsets. */
  readonly avoidCornerCollisions?:boolean;
}
interface LabelLayout {
  readonly measure:AxisLabelMeasurer;
  readonly minGap:number;
  readonly autoInsets:boolean;
  readonly autoAxisSpacing:boolean;
  readonly avoidCornerCollisions:boolean;
}
export function resolveAxisLabelLayout(options:AxisLabelLayoutOptions|undefined):LabelLayout|undefined {
  if(options===undefined)return undefined;
  if(options===null||typeof options!=='object')throw new TypeError('Invalid axis label layout');
  const {measure,minGap=4,autoInsets=false,autoAxisSpacing=false,avoidCornerCollisions=false}=options;
  if(typeof measure!=='function')throw new TypeError('Invalid axis label measurer');
  if(!Number.isFinite(minGap)||minGap<0)throw new RangeError('Invalid axis label minimum gap');
  if(typeof autoInsets!=='boolean')throw new TypeError('Invalid automatic axis insets option');
  if(typeof autoAxisSpacing!=='boolean'||typeof avoidCornerCollisions!=='boolean')throw new TypeError('Invalid axis spacing or corner collision option');
  if(!autoInsets&&(autoAxisSpacing||avoidCornerCollisions))throw new TypeError('Automatic axis spacing and corner collision avoidance require autoInsets');
  return {measure:Function.prototype.bind.call(measure,options) as AxisLabelMeasurer,minGap,autoInsets,autoAxisSpacing,avoidCornerCollisions};
}
function measureLabel(label:string,font:string,options:LabelLayout):AxisLabelMetrics {
  const metrics=options.measure(label,font);
  if(metrics===null||typeof metrics!=='object')throw new TypeError('Invalid axis label metrics');
  const {width,height}=metrics;
  if(!Number.isFinite(width)||width<0||!Number.isFinite(height)||height<0)throw new RangeError('Invalid axis label metrics');
  // Copy observed scalars; never retain an adapter's mutable metric record.
  return {width,height};
}
let graphemes:Intl.Segmenter|undefined;
const ELLIPSIS='…';
/** Binary search over UTF-16 offsets rounded down to grapheme starts.
 * Every accepted form is measured. A nonmonotone font/measurement
 * function can cause a shorter result, never an over-budget result.
 * No eager array of all grapheme boundaries or quadratic prefix scan. */
function fitLabel(label:string,font:string,options:LabelLayout,maxWidth:number|undefined):MeasuredAxisLabel {
  const full=measureLabel(label,font,options);
  if(maxWidth===undefined||full.width<=maxWidth)return full;
  const marker=measureLabel(ELLIPSIS,font,options);
  if(marker.width>maxWidth)return {width:0,height:0,displayLabel:'',hidden:true};
  let best:MeasuredAxisLabel={...marker,displayLabel:ELLIPSIS};
  if(label.length<2)return best;
  if(typeof Intl.Segmenter!=='function')throw new Error('Axis label truncation requires Intl.Segmenter');
  graphemes??=new Intl.Segmenter(undefined,{granularity:'grapheme'});
  const segments=graphemes.segment(label);
  let lo=1,hi=label.length-1;
  while(lo<=hi){
    const mid=lo+Math.floor((hi-lo)/2),segment=segments.containing(mid)!;
    const cut=segment.index;
    if(cut===0){lo=segment.segment.length;continue;}
    const displayLabel=label.slice(0,cut)+ELLIPSIS,metrics=measureLabel(displayLabel,font,options);
    if(metrics.width<=maxWidth){
      best={...metrics,displayLabel};lo=cut+segment.segment.length;
    }else hi=cut-1;
  }
  return best;
}
export function measureAxisLabels(ticks:readonly Tick[],font:string,options:LabelLayout,rotation=0,maxWidth?:number):readonly MeasuredAxisLabel[] {
  if(rotation===0)return ticks.map(tick=>maxWidth===undefined?measureLabel(tick.label,font,options):fitLabel(tick.label,font,options,maxWidth));
  // Exact cardinal coefficients avoid phantom width/height at 90 degrees.
  const radians=Math.abs(rotation)*Math.PI/180;
  const c=Math.abs(rotation)===90?0:Math.cos(radians),s=Math.abs(rotation)===90?1:Math.sin(radians);
  return ticks.map(tick=>{
    const metric=maxWidth===undefined?measureLabel(tick.label,font,options):fitLabel(tick.label,font,options,maxWidth);
    const {width:w,height:h}=metric;
    const width=w*c+h*s,height=w*s+h*c;
    if(!Number.isFinite(width)||!Number.isFinite(height))throw new RangeError('Unrepresentable rotated axis label metrics');
    return {...metric,width,height};
  });
}
/** Center the rotated text in its measured envelope, placing that
 * envelope outside the axis with the existing tickGap. */
export function placeRotatedLabels(ticks:readonly Tick[],metrics:readonly AxisLabelMetrics[],rotation:number,side:ValueAxis['side'],position:number,gap:number):readonly Tick[] {
  if(rotation===0)return ticks;
  return Object.freeze(ticks.map((tick,index)=>{
    const {width,height}=metrics[index]!;
    const horizontal=side==='bottom'||side==='top',outward=side==='bottom'||side==='right'?1:-1;
    const center=position+outward*(gap+(horizontal?height:width)/2);
    const x=horizontal?tick.position:center,y=horizontal?center:tick.position;
    if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Unrepresentable rotated axis label position');
    const labelPlacement:AxisLabelPlacement=Object.freeze({x,y,rotation});
    return Object.freeze({...tick,labelPlacement});
  }));
}
/** Conservative one-pass reservation. All candidate labels contribute
 * before thinning, eliminating iterative layout and density feedback. */
export function reserveAxisInsets(insets:Insets,side:ValueAxis['side'],offset:number,gap:number,metrics:readonly MeasuredAxisLabel[]):Insets {
  let width=0,height=0,any=false;
  for(const metric of metrics){
    if(metric.hidden)continue;
    any=true;width=Math.max(width,metric.width);height=Math.max(height,metric.height);
  }
  if(!any)return insets;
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
/** Extent beyond a secondary axis center, including its half stroke. */
export function secondaryAxisBand(metrics:readonly MeasuredAxisLabel[],horizontal:boolean,gap:number,stroke:number):number {
  let extent=0,any=false;
  for(const metric of metrics){if(metric.hidden)continue;any=true;extent=Math.max(extent,horizontal?metric.height:metric.width);}
  const band=Math.max(stroke/2,any?gap+extent:0);
  if(!Number.isFinite(band))throw new RangeError('Unrepresentable automatic axis band');
  return band;
}
type Side=ValueAxis['side'];
interface LabelBox {readonly left:number;readonly right:number;readonly top:number;readonly bottom:number}
function labelBox(tick:Tick,metric:AxisLabelMetrics,side:Side,position:number,gap:number):LabelBox {
  const {width:w,height:h}=metric,p=tick.position;
  let left:number,right:number,top:number,bottom:number;
  if(side==='top'||side==='bottom'){
    left=p-w/2;right=p+w/2;
    if(side==='top'){bottom=position-gap;top=bottom-h;}else{top=position+gap;bottom=top+h;}
  }else{
    top=p-h/2;bottom=p+h/2;
    if(side==='left'){right=position-gap;left=right-w;}else{left=position+gap;right=left+w;}
  }
  if(![left,right,top,bottom].every(Number.isFinite))throw new RangeError('Unrepresentable axis label box');
  return {left,right,top,bottom};
}
function separated(end:number,start:number,gap:number):boolean {return start>=end&&start-end>=gap;}
type CornerFilter=(tick:Tick,metric:AxisLabelMetrics,side:Side,position:number)=>boolean;
/** X has already been thinned. Its label intervals are ordered and
 * disjoint along X's physical direction, so a binary search skips
 * nonintersecting prefixes before exact rectangular conflict checks. */
export function createCornerFilter(ticks:readonly Tick[],metrics:readonly AxisLabelMetrics[],side:Side,position:number,gap:number,minGap:number):CornerFilter {
  const horizontal=side==='bottom'||side==='top';
  const start=(box:LabelBox)=>horizontal?box.left:box.top,end=(box:LabelBox)=>horizontal?box.right:box.bottom;
  const boxes:LabelBox[]=[];
  for(let i=0;i<ticks.length;i++)if(ticks[i]!.labelVisible!==false)boxes.push(labelBox(ticks[i]!,metrics[i]!,side,position,gap));
  boxes.sort((a,b)=>start(a)-start(b)||end(a)-end(b));
  return (tick,metric,valueSide,valuePosition)=>{
    if(!boxes.length)return false;
    const candidate=labelBox(tick,metric,valueSide,valuePosition,gap);
    let lo=0,hi=boxes.length;
    while(lo<hi){
      const mid=lo+Math.floor((hi-lo)/2);
      if(separated(end(boxes[mid]!),start(candidate),minGap))lo=mid+1;else hi=mid;
    }
    for(let i=lo;i<boxes.length;i++){
      const box=boxes[i]!;
      if(separated(end(candidate),start(box),minGap))break;
      if(!(separated(box.right,candidate.left,minGap)||separated(candidate.right,box.left,minGap)||
        separated(box.bottom,candidate.top,minGap)||separated(candidate.bottom,box.top,minGap)))return true;
    }
    return false;
  };
}
interface Interval {readonly index:number;readonly start:number;readonly end:number}
/** Select a maximum-cardinality nonoverlapping subset of one axis's
 * measured label intervals. Preserve tick order and grid geometry. */
export function arrangeAxisLabels(ticks:readonly Tick[],horizontal:boolean,font:string,options:LabelLayout|undefined,measured?:readonly MeasuredAxisLabel[],blocked?:(tick:Tick,metric:AxisLabelMetrics)=>boolean):readonly Tick[] {
  if(options===undefined||!ticks.length)return ticks;
  const {minGap}=options;
  const intervals:Interval[]=[];
  let changed=false;
  for(let index=0;index<ticks.length;index++){
    const tick=ticks[index]!,metric:MeasuredAxisLabel=measured===undefined?measureLabel(tick.label,font,options):measured[index]!;
    if(metric.displayLabel!==undefined)changed=true;
    if(metric.hidden||blocked?.(tick,metric))continue;
    const {width,height}=metric;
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
  if(selected===ticks.length&&!changed)return ticks;
  return Object.freeze(ticks.map((tick,index)=>{
    const displayLabel=measured?.[index]?.displayLabel;
    return keep[index]&&displayLabel===undefined?tick:Object.freeze({
      ...tick,...(displayLabel===undefined?{}:{displayLabel}),...(keep[index]?{}:{labelVisible:false})
    });
  }));
}
