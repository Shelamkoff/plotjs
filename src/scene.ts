import { extent, LinearScale } from './scales.js';
import type { Theme } from './theme.js';
import { nonempty, positive, resolveStyle, resolveTheme } from './theme.js';
import type { Mark, SeriesSpec } from './series.js';
import { createRegistry, SeriesRegistry, validateMark, copyMark } from './series.js';

export interface Insets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
export interface PlotRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface AxisSpec { readonly ticks?: number; readonly format?: (value: number) => string }
export interface ChartSpec { readonly width: number; readonly height: number; readonly series: readonly SeriesSpec[]; readonly theme?: Partial<Theme>; readonly insets?: Partial<Insets>; readonly xAxis?: AxisSpec; readonly yAxis?: AxisSpec }
export interface Tick { readonly value: number; readonly position: number; readonly label: string }
export interface Scene { readonly width: number; readonly height: number; readonly plot: PlotRect; readonly xScale: LinearScale; readonly yScale: LinearScale; readonly xTicks: readonly Tick[]; readonly yTicks: readonly Tick[]; readonly marks: readonly Mark[]; readonly theme: Theme }

function layout(spec: ChartSpec): PlotRect {
  positive(spec.width);positive(spec.height);
  const {top=16,right=24,bottom=32,left=64}=spec.insets??{};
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
function axisTicks(scale:LinearScale,spec:AxisSpec={}): readonly Tick[] {
  const values=scale.ticks(spec.ticks??5);
  const formatter=spec.format??defaultFormat;
  let labels=values.map(value=>formatter(value));
  if(!spec.format && new Set(labels).size!==labels.length) labels=values.map(String);
  for(const label of labels) if(typeof label!=='string') throw new TypeError('Axis formatter must return a string');
  return Object.freeze(values.map((value,i)=>Object.freeze({value,position:scale.map(value),label:labels[i]!})));
}
export function buildScene(spec:ChartSpec,registry:SeriesRegistry=createRegistry()): Scene {
  const plot=layout(spec);validateSeries(spec.series,registry);
  const theme=resolveTheme(spec.theme);
  const definitions=spec.series.map((series,index)=>({series,definition:registry.get(series.kind),style:resolveStyle(theme,index,series.style)}));
  const extraY:number[]=[];
  let xPadding=0;
  for(const {series,definition,style} of definitions) {
    const m=definition.measure?.(series,style);
    if(!m) continue;
    const padding=m.xPadding??0;
    if(!Number.isFinite(padding)||padding<0) throw new RangeError('Invalid X padding');
    xPadding=Math.max(xPadding,padding);
    for(const v of m.yValues??[]) extraY.push(v);
  }
  const left=plot.x+xPadding,right=plot.x+plot.width-xPadding;
  if(!(left<right)) throw new RangeError('X padding exhausts plot width');
  function* yValues():Iterable<number> {yield* values(spec.series,'y');yield* extraY;}
  const xScale=new LinearScale(extent(values(spec.series,'x')),[left,right]);
  const yScale=new LinearScale(extent(yValues()),[plot.y+plot.height,plot.y]);
  const xTicks=axisTicks(xScale,spec.xAxis),yTicks=axisTicks(yScale,spec.yAxis);
  const marks:Mark[]=[];
  for(const {series,definition,style} of definitions) {
    for(const mark of definition.build(series,Object.freeze({x:xScale,y:yScale,style}))) {
      // Validate the detached buffer rather than a potentially shared input view.
      const copy=copyMark(mark);validateMark(copy);marks.push(copy);
    }
  }
  return Object.freeze({width:spec.width,height:spec.height,plot,xScale,yScale,xTicks,yTicks,marks:Object.freeze(marks),theme});
}
