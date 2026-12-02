import { extent, LinearScale, LogScale, TimeScale, validateEpoch, validateTickCount } from './scales.js';
import type { Bounds, NumericScale } from './scales.js';
import type { Theme } from './theme.js';
import { nonempty, positive, resolveStyle, resolveTheme } from './theme.js';
import type { Mark, SeriesSpec } from './series.js';
import { createRegistry, SeriesRegistry, validateMark, copyMark } from './series.js';
import { prepareBars, buildComposedBar } from './bar-layout.js';
import type { BarLayout } from './bar-layout.js';

export interface Insets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
export interface PlotRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
interface AxisLabels { readonly ticks?: number; readonly format?: (value: number) => string }
export interface AxisSpec extends AxisLabels { readonly scale?: 'linear'|'log'|'time'; readonly domain?: Bounds }
export interface CategoryAxisSpec extends AxisLabels { readonly scale: 'category'; readonly categories: readonly string[]; readonly domain?: never }
export type XAxisSpec = AxisSpec | CategoryAxisSpec;
export type Orientation = 'vertical' | 'horizontal';
export interface ChartSpec { readonly orientation?: Orientation; readonly barLayout?: BarLayout; readonly width: number; readonly height: number; readonly series: readonly SeriesSpec[]; readonly theme?: Partial<Theme>; readonly insets?: Partial<Insets>; readonly xAxis?: XAxisSpec; readonly yAxis?: AxisSpec }
export interface Tick { readonly value: number; readonly position: number; readonly label: string }
export interface SceneBase { readonly width: number; readonly height: number; readonly plot: PlotRect; readonly marks: readonly Mark[]; readonly theme: Theme }
export interface Scene extends SceneBase { readonly coordinateSystem: 'cartesian'; readonly orientation: Orientation; readonly xScale: NumericScale; readonly yScale: NumericScale; readonly xTicks: readonly Tick[]; readonly yTicks: readonly Tick[] }

export function layout(spec: Pick<ChartSpec,'width'|'height'|'insets'>, radial=false): PlotRect {
  positive(spec.width);positive(spec.height);
  const {top=16,right=radial?16:24,bottom=radial?16:32,left=radial?16:64}=spec.insets??{};
  for(const v of [top,right,bottom,left]) if(!Number.isFinite(v)||v<0) throw new RangeError('Invalid inset');
  const width=spec.width-left-right,height=spec.height-top-bottom;
  positive(width);positive(height);
  if(!(left+width>left) || !(top+height>top)) throw new RangeError('Unrepresentable plot rectangle');
  return Object.freeze({x:left,y:top,width,height});
}
function* values(series: readonly SeriesSpec[],axis:'x'|'y'): Iterable<number> {
  for(const s of series) for(const p of s.data) {const v=p[axis];if(v!==null) yield v;}
}
function validateSeries(series: readonly SeriesSpec[],registry:SeriesRegistry): void {
  if(!Array.isArray(series)) throw new TypeError('Expected series array');
  const ids = new Set<string>();
  for(const s of series) {
    nonempty(s.id);nonempty(s.kind);registry.get(s.kind);
    if(ids.has(s.id)) throw new Error(`Duplicate series ID: ${s.id}`);
    ids.add(s.id);
    if(!Array.isArray(s.data)) throw new TypeError('Expected point array');
    for(const p of s.data) {
      if(p===null || typeof p!=='object' || !Number.isFinite(p.x) || (p.y!==null && !Number.isFinite(p.y))) throw new TypeError(`Invalid point in series ${s.id}`);
    }
  }
}
function defaultFormat(n:number):string {
  const rounded=Number(n.toPrecision(12));
  return String(Number.isFinite(rounded) ? rounded : n);
}
function axisTicks(scale:NumericScale,spec:AxisLabels,values:readonly number[],defaultFormatter:(value:number)=>string):readonly Tick[] {
  const formatter=spec.format??defaultFormatter;
  let labels=values.map(value=>formatter(value));
  if(!spec.format && new Set(labels).size!==labels.length) labels=values.map(String);
  for(const label of labels) if(typeof label!=='string') throw new TypeError('Axis formatter must return a string');
  return Object.freeze(values.map((value,i)=>Object.freeze({value,position:scale.map(value),label:labels[i]!})));
}
function continuousAxis(spec:AxisSpec,source:Iterable<number>,range:Bounds):{scale:NumericScale; ticks:readonly Tick[]} {
  const kind=spec.scale??'linear';
  if(kind!=='linear'&&kind!=='log'&&kind!=='time')throw new TypeError('Unknown numeric scale');
  let domain=spec.domain;
  if(domain!==undefined&&(!Array.isArray(domain)||domain.length!==2))throw new TypeError('Domain must be a pair');
  if(domain===undefined&&kind==='linear')domain=extent(source);
  else {
    let min=Infinity,max=-Infinity;
    for(const value of source) {
      if(!Number.isFinite(value))throw new RangeError('Expected finite axis value');
      if(kind==='log'&&value<=0)throw new RangeError('Log axis values must be positive');
      if(kind==='time')validateEpoch(value);
      if(domain!==undefined&&(value<domain[0]||value>domain[1]))throw new RangeError('Value outside fixed domain');
      min=Math.min(min,value);max=Math.max(max,value);
    }
    if(domain===undefined) {
      if(min===Infinity)domain=kind==='log'?[1,10]:[0,1000];
      else if(min!==max)domain=[min,max];
      else if(kind==='log')domain=[Math.max(Number.MIN_VALUE,min/10),Math.min(Number.MAX_VALUE,min*10)];
      else domain=[Math.max(-8_640_000_000_000_000,min-1),Math.min(8_640_000_000_000_000,min+1)];
    }
  }
  const scale=kind==='log'?new LogScale(domain,range):kind==='time'?new TimeScale(domain,range):new LinearScale(domain,range);
  const ticks=axisTicks(scale,spec,scale.ticks(spec.ticks??5),kind==='time'?v=>new Date(v).toISOString():defaultFormat);
  return {scale,ticks};
}
function categoryAxis(spec:CategoryAxisSpec,source:Iterable<number>,range:Bounds):{scale:NumericScale; ticks:readonly Tick[]} {
  if(spec.domain!==undefined)throw new TypeError('Category axes do not support explicit domains');
  if(!Array.isArray(spec.categories)||spec.categories.length===0)throw new TypeError('Categories must be a nonempty array');
  const labels=Array.from(spec.categories,nonempty);
  if(new Set(labels).size!==labels.length)throw new TypeError('Duplicate category label');
  for(const value of source)if(!Number.isInteger(value)||value<0||value>=labels.length)throw new RangeError('Unknown category index');
  const count=spec.ticks??5;validateTickCount(count);
  const n=Math.min(count,labels.length),indices:number[]=[];
  for(let i=0;i<n;i++)indices.push(n===1?0:Math.round(i*(labels.length-1)/(n-1)));
  const scale=new LinearScale([-0.5,labels.length-0.5],range);
  return {scale,ticks:axisTicks(scale,spec,indices,v=>labels[v]!)};
}
/** Transpose owned logical geometry into physical screen coordinates. */
function transpose(mark: Mark): void {
  const c=mark.coordinates;
  for(let i=0;i<c.length;i+=mark.type==='circles'?3:2) {
    const first=c[i]!;c[i]=c[i+1]!;c[i+1]=first;
  }
}
export function buildScene(spec:ChartSpec,registry:SeriesRegistry=createRegistry()): Scene {
  const orientation=spec.orientation??'vertical';
  if(orientation!=='vertical'&&orientation!=='horizontal')throw new TypeError('Unknown chart orientation');
  const horizontal=orientation==='horizontal';
  const plot=layout(spec);validateSeries(spec.series,registry);
  const theme=resolveTheme(spec.theme);
  if(!Number.isFinite(plot.y+plot.height+theme.tickGap))throw new RangeError('Unrepresentable axis label position');
  const definitions=spec.series.map((series,index)=>({series,definition:registry.get(series.kind),style:resolveStyle(theme,index,series.style)}));
  const barPlan=prepareBars(definitions,spec.barLayout??'overlay',theme.barGap,spec.yAxis?.scale??'linear');
  const extraY:number[]=[...(barPlan?.yValues??[])];
  let xPadding=barPlan?.xPadding??0,yPadding=0;
  for(const {series,definition,style} of definitions) {
    if(barPlan?.bars.has(series.id))continue;
    const m=definition.measure?.(series,style);
    if(!m) continue;
    const padding=m.xPadding??0;
    if(!Number.isFinite(padding)||padding<0) throw new RangeError('Invalid X padding');
    xPadding=Math.max(xPadding,padding);
    const yp=m.yPadding??0;
    if(!Number.isFinite(yp)||yp<0)throw new RangeError('Invalid Y padding');
    yPadding=Math.max(yPadding,yp);
    for(const v of m.yValues??[]) extraY.push(v);
  }
  const start=(horizontal?plot.y:plot.x)+xPadding;
  const end=(horizontal?plot.y+plot.height:plot.x+plot.width)-xPadding;
  if(!(start<end)) throw new RangeError('X padding exhausts plot width');
  function* yValues():Iterable<number> {yield* values(spec.series,'y');yield* extraY;}
  const xAxis=spec.xAxis??{},yAxis=spec.yAxis??{};
  const {scale:xScale,ticks:xTicks}=xAxis.scale==='category'?categoryAxis(xAxis,values(spec.series,'x'),[start,end]):continuousAxis(xAxis,values(spec.series,'x'),[start,end]);
  const yStart=(horizontal?plot.x:plot.y)+yPadding,yEnd=(horizontal?plot.x+plot.width:plot.y+plot.height)-yPadding;
  if(!(yStart<yEnd))throw new RangeError('Y padding exhausts plot height');
  const {scale:yScale,ticks:yTicks}=continuousAxis(yAxis,yValues(),horizontal?[yStart,yEnd]:[yEnd,yStart]);
  const marks:Mark[]=[];
  for(const {series,definition,style} of definitions) {
    const context=Object.freeze({x:xScale,y:yScale,style});
    const prepared=barPlan?.bars.get(series.id);
    for(const mark of prepared?buildComposedBar(prepared,context):definition.build(series,context)) {
      // Validate the detached buffer rather than a potentially shared input view.
      const copy=copyMark(mark);validateMark(copy);if(copy.type==='sector')throw new TypeError('Sector requires a radial chart');if(horizontal)transpose(copy);marks.push(copy);
    }
  }
  return Object.freeze({coordinateSystem:'cartesian',orientation,width:spec.width,height:spec.height,plot,xScale:horizontal?yScale:xScale,yScale:horizontal?xScale:yScale,xTicks:horizontal?yTicks:xTicks,yTicks:horizontal?xTicks:yTicks,marks:Object.freeze(marks),theme});
}
