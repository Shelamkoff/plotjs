import type { NumericScale } from './scales.js';
import type { ResolvedStyle, SeriesStyle } from './theme.js';
import { nonempty, positive } from './theme.js';
import {ColumnarData,isFloat64Array,pointAt,xAt,yAt,hasY,countNonNull,visitRuns,visitSegmentedRows} from './data.js';
import type {SeriesData} from './data.js';
import {sampleSegment} from './sampling.js';
import {trimSegment} from './culling.js';
import {columnarBubbleSizes,validBubbleSize,columnarBubbleVisibility,bubbleRadius} from './bubble-size.js';
import type {BubbleVisibility} from './bubble-size.js';
export {bubbleRadius} from './bubble-size.js';
import {collectRowSelection} from './row-mask.js';
import type {RowSelection} from './row-mask.js';
import type {SamplingOptions} from './sampling.js';

export interface DataPoint { readonly x: number; readonly y: number | null; readonly size?: number }
export interface SeriesSpec { readonly id: string; readonly label?:string; readonly kind: string; readonly yAxis?: string; readonly data: SeriesData; readonly style?: SeriesStyle; readonly baseline?: number; readonly stack?: string; readonly step?: StepMode; readonly sizeDomainMax?: number; readonly sampling?: SamplingOptions; readonly viewportCulling?: boolean }
// Internal canonical ID for the primary logical value axis.
export const valueAxisId = (series: SeriesSpec): string => series.yAxis === undefined ? 'primary' : nonempty(series.yAxis);
export type StepMode = 'before' | 'after' | 'middle';
export const NO_POINT = 0xffffffff;
interface PickMapping { readonly pointIndices?: Uint32Array }
export interface Polyline extends PickMapping { readonly type: 'polyline'; readonly coordinates: Float64Array; readonly color: string; readonly lineWidth: number }
export interface Dots extends PickMapping { readonly type: 'dots'; readonly coordinates: Float64Array; readonly color: string; readonly radius: number }
export interface Polygon { readonly type: 'polygon'; readonly coordinates: Float64Array; readonly color: string }
export interface Rects extends PickMapping { readonly type: 'rects'; readonly coordinates: Float64Array; readonly color: string }
/** Each circle is [x, y, radius] in logical pixels. */
export interface Circles extends PickMapping { readonly type: 'circles'; readonly coordinates: Float64Array; readonly color: string }
/** One sector: [cx, cy, innerRadius, outerRadius, startAngle, sweep]. */
export interface Sector { readonly type: 'sector'; readonly coordinates: Float64Array; readonly color: string }
export type CartesianMark = Polyline | Dots | Polygon | Rects | Circles;
export type Mark = CartesianMark | Sector;
/** Builder projections map the full data domain, including offscreen values.
 * domain, ticks and invert describe only the visible interval; map may
 * extrapolate to finite screen coordinates when a viewport is active.
 * Public scene scales remain strict. */
export type SeriesScale = Pick<NumericScale, 'domain'|'range'|'ticks'|'invert'> & {map(value:number):number};
export interface SeriesContext { readonly x: SeriesScale; readonly y: SeriesScale; readonly style: ResolvedStyle; readonly hitTesting?: boolean }
export interface SeriesMeasurement { readonly yValues?: readonly number[]; readonly xPadding?: number; readonly yPadding?: number }
export interface SeriesDefinition {
  measure?(series: SeriesSpec, style: ResolvedStyle): SeriesMeasurement;
  build(series: SeriesSpec, context: SeriesContext): readonly CartesianMark[];
}
export class SeriesRegistry {
  readonly #definitions = new Map<string, SeriesDefinition>();
  readonly #registering = new Set<string>();
  register(kind: string, definition: SeriesDefinition): this {
    nonempty(kind);
    if (this.#definitions.has(kind)||this.#registering.has(kind)) throw new Error(`Duplicate series kind: ${kind}`);
    // User-defined getters or callable proxies can reenter registration.
    // Reserve only this key, then capture each callback once and publish
    // the complete frozen definition only after successful validation.
    this.#registering.add(kind);
    try {
      const buildCallback=definition?.build;
      if(typeof buildCallback!=='function')throw new TypeError('Invalid series definition');
      const measureCallback=definition.measure;
      if(measureCallback!==undefined&&typeof measureCallback!=='function')throw new TypeError('Invalid series measurement');
      // Bind via the intrinsic, not an arbitrary callback.bind property.
      const build=Reflect.apply(Function.prototype.bind,buildCallback,[definition]) as SeriesDefinition['build'];
      const measure=measureCallback===undefined?undefined:Reflect.apply(Function.prototype.bind,measureCallback,[definition]) as NonNullable<SeriesDefinition['measure']>;
      this.#definitions.set(kind,Object.freeze(measure ? {build,measure} : {build}));
      return this;
    }finally{this.#registering.delete(kind);}
  }
  get(kind: string): SeriesDefinition {
    const definition = this.#definitions.get(kind);
    if (!definition) throw new Error(`Unknown series kind: ${kind}`);
    return definition;
  }
}

function rangeIndices(start:number,end:number):Uint32Array {
  const indices=new Uint32Array(end-start);
  for(let i=0;i<indices.length;i++)indices[i]=start+i;
  return indices;
}
function pickIndices(context:SeriesContext,start:number,end:number,indices?:Uint32Array):PickMapping {
  return context.hitTesting?{pointIndices:indices??rangeIndices(start,end)}:{};
}
export function nonNullIndices(series:SeriesSpec,context:SeriesContext,count?:number):PickMapping {
  if(!context.hitTesting)return {};
  const data=series.data;
  if(data instanceof ColumnarData){
    const indices=new Uint32Array(count??countNonNull(data));
    let out=0;
    if(!visitSegmentedRows(data,0,data.length,row=>{indices[out++]=row;}))
      for(let i=0;i<data.length;i++)if(data.yAt(i)!==null)indices[out++]=i;
    return {pointIndices:indices};
  }
  const indices:number[]=[];
  for(let i=0;i<data.length;i++)if(yAt(data,i)!==null)indices.push(i);
  return {pointIndices:Uint32Array.from(indices)};
}
function project(data: SeriesData, start: number, end: number, context: SeriesContext, indices?:Uint32Array): Float64Array {
  const count=indices?.length??end-start;
  const coordinates = new Float64Array(count*2);
  if(indices===undefined&&count>=64&&data instanceof ColumnarData){
    let out=0;
    if(visitSegmentedRows(data,start,end,(_row,x,y)=>{
      coordinates[out++]=context.x.map(x);coordinates[out++]=context.y.map(y);
    })){
      if(out!==coordinates.length)throw new Error('Invalid segmented contour run');
      return coordinates;
    }
  }
  for (let j=0;j<count;j++) {
    const i=indices?indices[j]!:start+j;
    coordinates[j*2] = context.x.map(xAt(data,i));
    coordinates[j*2+1] = context.y.map(yAt(data,i)!);
  }
  return coordinates;
}
const line: SeriesDefinition = {
  build(series,context) {
    const marks: CartesianMark[] = [];
    const flush = (start:number,runEnd: number,ascending?:boolean): void => {
      const [from,end]=series.viewportCulling?trimSegment(series.data,start,runEnd,context,ascending):[start,runEnd];
      if (end === from) return;
      const indices=sampleSegment(series.data,from,end,series.sampling);
      const coordinates = project(series.data,from,end,context,indices);
      if (end-from === 1) marks.push({type:'dots',coordinates,color:context.style.fill,radius:context.style.radius,...pickIndices(context,from,end,indices)});
      else marks.push({type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth,...pickIndices(context,from,end,indices)});
    };
    visitRuns(series.data,false,flush);
    return marks;
  }
};
/** Internal shared logical step projection. Append corners and the real
 * endpoint using exactly the same binary64 arithmetic in fresh and FIFO builds. */
export function writeStep(coordinates:Float64Array,out:number,mode:StepMode,x0:number,y0:number,x:number,y:number):number {
  if(mode==='middle'){
    const delta=x-x0;
    // For opposite-sign finite endpoints, their difference can overflow
    // although the midpoint is finite. Preserve the usual rounding path
    // and halve the operands only in this exceptional case.
    const mid=Number.isFinite(delta)?x0+delta/2:x0/2+x/2;
    coordinates[out++]=mid;coordinates[out++]=y0;
    coordinates[out++]=mid;coordinates[out++]=y;
  }else{
    coordinates[out++]=mode==='after'?x:x0;
    coordinates[out++]=mode==='after'?y0:y;
  }
  coordinates[out++]=x;coordinates[out++]=y;
  return out;
}
const stepLine: SeriesDefinition = {
  build(series,context) {
    const mode=series.step??'after';
    if(mode!=='before'&&mode!=='after'&&mode!=='middle')throw new TypeError('Unknown step mode');
    const marks: CartesianMark[]=[];
    const flush=(start:number,runEnd:number,ascending?:boolean):void=>{
      const [from,end]=series.viewportCulling?trimSegment(series.data,start,runEnd,context,ascending):[start,runEnd];
      const count=end-from;
      if(count===0)return;
      let x0=context.x.map(xAt(series.data,from)),y0=context.y.map(yAt(series.data,from)!);
      if(count===1){marks.push({type:'dots',coordinates:new Float64Array([x0,y0]),color:context.style.fill,radius:context.style.radius,...pickIndices(context,from,end)});return;}
      const coordinates=new Float64Array(2+(count-1)*(mode==='middle'?6:4));
      coordinates[0]=x0;coordinates[1]=y0;
      const pointIndices=context.hitTesting?new Uint32Array(coordinates.length/2).fill(NO_POINT):undefined;
      if(pointIndices)pointIndices[0]=from;
      let out=2;
      const data=series.data;
      if(!(count>=64&&data instanceof ColumnarData&&visitSegmentedRows(data,from+1,end,(i,rawX,rawY)=>{
        const x=context.x.map(rawX),y=context.y.map(rawY);
        out=writeStep(coordinates,out,mode,x0,y0,x,y);
        if(pointIndices)pointIndices[out/2-1]=i;
        x0=x;y0=y;
      })))for(let i=from+1;i<end;i++){
        const x=context.x.map(xAt(data,i)),y=context.y.map(yAt(data,i)!);
        out=writeStep(coordinates,out,mode,x0,y0,x,y);
        if(pointIndices)pointIndices[out/2-1]=i;
        x0=x;y0=y;
      }
      if(out!==coordinates.length)throw new Error('Invalid step contour run');
      marks.push({type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth,...(pointIndices?{pointIndices}:{})});
    };
    visitRuns(series.data,false,flush);return marks;
  }
};
/** Internal: validated size domain, shared with the streaming builder. */
export function bubbleExtent(series:SeriesSpec,previous?:ColumnarData):{max:number;domain:number;count:number} {
  const explicit=series.sizeDomainMax;
  if(explicit!==undefined)positive(explicit);
  const data=series.data;
  if(data instanceof ColumnarData){
    const {max,count,invalid}=columnarBubbleSizes(data,previous);
    if(explicit!==undefined&&max>explicit)throw new RangeError('Bubble size exceeds sizeDomainMax');
    if(invalid)throw new RangeError('Bubble size must be finite and nonnegative');
    return {max,domain:explicit??max,count};
  }
  // Mutable row arrays must be read and validated on every use, even if the
  // outer array is frozen. Keep the existing per-observation error order.
  let max=0,count=0;
  for(const p of data){
    if(p.y===null)continue;
    const size=p.size;
    if(!validBubbleSize(size))throw new RangeError('Bubble size must be finite and nonnegative');
    if(explicit!==undefined&&size>explicit)throw new RangeError('Bubble size exceeds sizeDomainMax');
    if(size>0){max=Math.max(max,size);count++;}
  }
  return {max,domain:explicit??max,count};
}
/** Immutable sources know the exact drawable count before allocating.
 * Mutable rows keep the established per-observation upper-bound path. */
function drawableBubblePlan(series:SeriesSpec,domain:number,count:number,radius:number):BubbleVisibility {
  return count&&series.data instanceof ColumnarData?columnarBubbleVisibility(series.data,Math.sqrt(domain),radius):{count,skipThrough:0};
}
/** Shared native projection; an internal row sink replaces the explicit
 * pick mapping only when the cached scene requests compact provenance. */
function buildBubbleMark(series:SeriesSpec,context:SeriesContext,domain:number,count:number,select?:(row:number)=>void,skipThrough=0):Circles|undefined {
  if(!count)return undefined;
  const coordinates=new Float64Array(count*3);
  let i=0;
  const pointIndices=context.hitTesting&&!select?new Uint32Array(count):undefined;
  const rootDomain=Math.sqrt(domain),maxRadius=context.style.radius;
  function append(index:number,x:number,y:number,size:number):void {
    const radius=bubbleRadius(size,rootDomain,maxRadius);
    if(radius===0)return;
    if(pointIndices)pointIndices[i/3]=index;
    select?.(index);
    coordinates[i++]=context.x.map(x);coordinates[i++]=context.y.map(y);coordinates[i++]=radius;
  }
  const data=series.data;
  if(data instanceof ColumnarData){
    if(!visitSegmentedRows(data,0,data.length,(index,x,y,size)=>{
      if(size>skipThrough)append(index,x,y,size);
    }))for(let index=0;index<data.length;index++){
      const y=data.yAt(index)!;
      if(y===null)continue;
      const size=data.sizeAt(index)!;
      // A proven invisible size bound avoids computing radii or mapping X
      // for underflowed rows. Visible radii still use the original formula.
      if(size>skipThrough)append(index,data.xAt(index)!,y,size);
    }
  }else for(let index=0;index<data.length;index++){
    const p=pointAt(data,index)!;
    if(p.y!==null&&p.size!==0)append(index,p.x,p.y,p.size!);
  }
  if(data instanceof ColumnarData&&i!==coordinates.length)throw new Error('Invalid immutable Bubble drawable count');
  return i?{type:'circles',coordinates:i===coordinates.length?coordinates:coordinates.slice(0,i),color:context.style.fill,...(pointIndices?{pointIndices:i/3===pointIndices.length?pointIndices:pointIndices.slice(0,i/3)}:{})}:undefined;
}
/** Internal cached Bubble path, selected only for genuine native definitions
 * and immutable columns. Never changes the public registry builder contract. */
export function buildMaskedBubble(series:SeriesSpec,context:SeriesContext):{mark:Circles;selection:RowSelection}|undefined {
  if(!(series.data instanceof ColumnarData))throw new TypeError('Expected immutable bubble source');
  const extent=bubbleExtent(series),domain=extent.domain,{count,skipThrough}=drawableBubblePlan(series,domain,extent.count,context.style.radius);
  if(!count)return undefined;
  let mark:Circles|undefined;
  const selection=collectRowSelection(series.data.length,count,add=>{mark=buildBubbleMark(series,context,domain,count,add,skipThrough);});
  return mark?{mark,selection}:undefined;
}
const bubble:SeriesDefinition={
  measure(series,style){
    const {max,domain,count}=bubbleExtent(series);
    const padding=count?bubbleRadius(max,Math.sqrt(domain),style.radius):0;
    return {xPadding:padding,yPadding:padding};
  },
  build(series,context){
    const extent=bubbleExtent(series),{domain}=extent,{count,skipThrough}=drawableBubblePlan(series,domain,extent.count,context.style.radius);
    const mark=buildBubbleMark(series,context,domain,count,undefined,skipThrough);
    return mark?[mark]:[];
  }
};
function buildScatterMark(series:SeriesSpec,context:SeriesContext,count:number,select?:(row:number)=>void):Dots|undefined {
  const data=series.data;
  if(count===0)return undefined;
  const coordinates=new Float64Array(count*2);
  const indices=data instanceof ColumnarData&&context.hitTesting&&!select?new Uint32Array(count):undefined;
  let index=0;
  if(data instanceof ColumnarData){
    if(!visitSegmentedRows(data,0,data.length,(row,x,y)=>{
      if(indices)indices[index/2]=row;
      select?.(row);
      coordinates[index++]=context.x.map(x);coordinates[index++]=context.y.map(y);
    }))for(let row=0;row<data.length;row++){
      const y=data.yAt(row)!;
      if(y===null)continue;
      if(indices)indices[index/2]=row;
      select?.(row);
      coordinates[index++]=context.x.map(data.xAt(row)!);coordinates[index++]=context.y.map(y);
    }
  }else for(const p of data)if(p.y!==null){coordinates[index++]=context.x.map(p.x);coordinates[index++]=context.y.map(p.y);}
  return {type:'dots',coordinates,color:context.style.fill,radius:context.style.radius,...(indices?{pointIndices:indices}:select?{}:nonNullIndices(series,context))};
}
/** Native fragmented scatter records ordered membership during projection,
 * without allocating an explicit per-point index array. */
export function buildMaskedScatter(series:SeriesSpec,context:SeriesContext):{mark:Dots;selection:RowSelection}|undefined {
  if(!(series.data instanceof ColumnarData))throw new Error('Invalid native scatter source');
  const count=countNonNull(series.data);
  if(!count)return undefined;
  let mark:Dots|undefined;
  const selection=collectRowSelection(series.data.length,count,add=>{mark=buildScatterMark(series,context,count,add);});
  if(!mark||selection.count!==count)throw new Error('Invalid scatter row selection');
  return {mark,selection};
}
const scatter: SeriesDefinition = {
  build(series,context){
    const mark=buildScatterMark(series,context,countNonNull(series.data));
    return mark?[mark]:[];
  }
};
export function baseline(series: SeriesSpec): number {
  const value = series.baseline ?? 0;
  if (!Number.isFinite(value)) throw new RangeError('Baseline must be finite');
  return value;
}
function baselineMeasure(series: SeriesSpec): SeriesMeasurement {
  const base = baseline(series);
  return { yValues: hasY(series.data) ? [base] : [] };
}
/** Internal: close an owned area contour against the projected baseline.
 * Works in logical (fresh builder) or already transposed physical coordinates. */
export function areaPolygon(coordinates:Float64Array,base:number,horizontal=false):Float64Array {
  const polygon=new Float64Array(coordinates.length+4);
  const domain=horizontal?1:0,value=horizontal?0:1;
  polygon[domain]=coordinates[domain]!;polygon[value]=base;
  polygon.set(coordinates,2);
  polygon[polygon.length-2+domain]=coordinates[coordinates.length-2+domain]!;
  polygon[polygon.length-2+value]=base;
  return polygon;
}
const area: SeriesDefinition = {
  measure: baselineMeasure,
  build(series, context) {
    const marks: CartesianMark[] = [];
    const base = hasY(series.data) ? context.y.map(baseline(series)) : 0;
    const flush = (start:number,runEnd: number,ascending?:boolean): void => {
      const [from,end]=series.viewportCulling?trimSegment(series.data,start,runEnd,context,ascending):[start,runEnd];
      if (end === from) return;
      const indices=sampleSegment(series.data,from,end,series.sampling);
      const coordinates = project(series.data,from,end,context,indices);
      if (end-from === 1) {
        marks.push({type:'dots',coordinates,color:context.style.fill,radius:context.style.radius,...pickIndices(context,from,end,indices)});
        return;
      }
      const polygon=areaPolygon(coordinates,base);
      marks.push({type:'polygon',coordinates:polygon,color:context.style.fill});
      marks.push({type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth,...pickIndices(context,from,end,indices)});
    };
    visitRuns(series.data,true,flush);
    return marks;
  }
};
/** Internal: the exact logical rectangle arithmetic shared by fresh and FIFO
 * overlay bars. Keep zero-height bars and preserve the original operation order. */
export function writeBarRect(coordinates:Float64Array,out:number,x:number,y:number,base:number,width:number):void {
  coordinates[out]=x-width/2;
  coordinates[out+1]=Math.min(y,base);
  coordinates[out+2]=width;
  coordinates[out+3]=Math.abs(y-base);
}
function buildBarMark(series:SeriesSpec,context:SeriesContext,count:number,select?:(row:number)=>void):Rects|undefined {
  const data=series.data;
  if(!count)return undefined;
  const base=context.y.map(baseline(series)),width=context.style.barWidth;
  const coordinates=new Float64Array(count*4);
  const indices=data instanceof ColumnarData&&context.hitTesting&&!select?new Uint32Array(count):undefined;
  let i=0;
  function append(x:number,value:number):void {
    const y=context.y.map(value);
    writeBarRect(coordinates,i,context.x.map(x),y,base,width);
    i+=4;
  }
  if(data instanceof ColumnarData){
    if(!visitSegmentedRows(data,0,data.length,(row,x,y)=>{
      if(indices)indices[i/4]=row;
      select?.(row);
      append(x,y);
    }))for(let row=0;row<data.length;row++){
      const y=data.yAt(row)!;
      if(y===null)continue;
      if(indices)indices[i/4]=row;
      select?.(row);
      append(data.xAt(row)!,y);
    }
  }else for(const p of data)if(p.y!==null)append(p.x,p.y);
  return {type:'rects',coordinates,color:context.style.fill,...(indices?{pointIndices:indices}:select?{}:nonNullIndices(series,context))};
}
/** Native fragmented overlay bars: one rectangle per nonmissing row. */
export function buildMaskedBar(series:SeriesSpec,context:SeriesContext):{mark:Rects;selection:RowSelection}|undefined {
  if(!(series.data instanceof ColumnarData))throw new Error('Invalid native bar source');
  const count=countNonNull(series.data);
  if(!count)return undefined;
  let mark:Rects|undefined;
  const selection=collectRowSelection(series.data.length,count,add=>{mark=buildBarMark(series,context,count,add);});
  if(!mark||selection.count!==count)throw new Error('Invalid bar row selection');
  return {mark,selection};
}
const bar: SeriesDefinition = {
  measure(series,style) {
    const m=baselineMeasure(series);
    return {...m,xPadding: m.yValues!.length ? style.barWidth/2 : 0};
  },
  build(series,context){
    const mark=buildBarMark(series,context,countNonNull(series.data));
    return mark?[mark]:[];
  }
};
// Composition of built-in bars is a chart-level concern. Do not silently
// replace an independently registered extension's build implementation.
const builtInBars = new WeakSet<SeriesDefinition>();
const builtInDefinitions = new WeakSet<SeriesDefinition>();
export function isBuiltInSeries(definition:SeriesDefinition):boolean{return builtInDefinitions.has(definition);}
const builtInSampling = new WeakSet<SeriesDefinition>();
export function supportsSampling(definition:SeriesDefinition):boolean{return builtInSampling.has(definition);}
const builtInCulling=new WeakSet<SeriesDefinition>();
export function supportsCulling(definition:SeriesDefinition):boolean{return builtInCulling.has(definition);}
export function isBuiltInBar(definition: SeriesDefinition): boolean {
  return builtInBars.has(definition);
}
export function createRegistry(): SeriesRegistry {
  const registry = new SeriesRegistry().register('line',line).register('scatter',scatter).register('area',area).register('bar',bar).register('step-line',stepLine).register('bubble',bubble);
  for(const kind of ['line','scatter','area','bar','step-line','bubble'])builtInDefinitions.add(registry.get(kind));
  builtInBars.add(registry.get('bar'));
  builtInSampling.add(registry.get('line'));builtInSampling.add(registry.get('area'));
  for(const kind of ['line','area','step-line'])builtInCulling.add(registry.get(kind));
  return registry;
}
export function validateMark(mark: Mark): void {
  if (!(mark.coordinates instanceof Float64Array) || mark.coordinates.length%(mark.type==='circles'?3:2)!==0) throw new TypeError('Invalid coordinate buffer');
  nonempty(mark.color);
  for(const n of mark.coordinates) if(!Number.isFinite(n)) throw new RangeError('Nonfinite coordinate');
  if(mark.type==='polyline') {positive(mark.lineWidth);if(mark.coordinates.length<4) throw new RangeError('Polyline needs two points');}
  else if(mark.type==='dots') {positive(mark.radius);if(mark.coordinates.length<2) throw new RangeError('Dots need a point');}
  else if(mark.type==='polygon') {if(mark.coordinates.length<6) throw new RangeError('Polygon needs three points');}
  else if(mark.type==='circles') {
    if(mark.coordinates.length<3)throw new RangeError('Circles need a point');
    for(let i=0;i<mark.coordinates.length;i+=3){
      const x=mark.coordinates[i]!,y=mark.coordinates[i+1]!,r=positive(mark.coordinates[i+2]!);
      if(!Number.isFinite(x-r)||!Number.isFinite(x+r)||!Number.isFinite(y-r)||!Number.isFinite(y+r))throw new RangeError('Invalid circle extent');
    }
  }
  else if(mark.type==='sector') {
    if(mark.coordinates.length!==6)throw new RangeError('Invalid sector buffer');
    const c=mark.coordinates,x=c[0]!,y=c[1]!,inner=c[2]!,outer=c[3]!,start=c[4]!,sweep=c[5]!;
    if(inner<0||!(inner<outer)||start<0||start>=4*Math.PI||sweep<=0||sweep>2*Math.PI||!(start+sweep>start)||!Number.isFinite(x-outer)||!Number.isFinite(x+outer)||!Number.isFinite(y-outer)||!Number.isFinite(y+outer))throw new RangeError('Invalid sector geometry');
  }
  else if(mark.type==='rects') {
    if(mark.coordinates.length<4||mark.coordinates.length%4!==0) throw new RangeError('Invalid rectangle buffer');
    for(let i=0;i<mark.coordinates.length;i+=4) {
      const x=mark.coordinates[i]!,y=mark.coordinates[i+1]!,w=mark.coordinates[i+2]!,h=mark.coordinates[i+3]!;
      if(w<0||h<0||(w===0&&h===0)||!Number.isFinite(x+w)||!Number.isFinite(y+h)) throw new RangeError('Invalid rectangle extent');
    }
  }
  else throw new TypeError('Unsupported mark');
}

/** Wrap a coordinate buffer in the public, frozen mark shape. Pick mappings
 * are internal build metadata and must never escape through the scene. */
function sealMark(mark:Mark,coordinates:Float64Array):Mark {
  const color=mark.color;
  switch(mark.type) {
    case 'polyline':return Object.freeze({type:mark.type,coordinates,color,lineWidth:mark.lineWidth});
    case 'dots':return Object.freeze({type:mark.type,coordinates,color,radius:mark.radius});
    case 'polygon':return Object.freeze({type:mark.type,coordinates,color});
    case 'rects':case 'circles':case 'sector':return Object.freeze({type:mark.type,coordinates,color});
    default:throw new TypeError('Unsupported mark');
  }
}

/** Copies mutable coordinate storage; the returned mark belongs to the caller. */
export function copyMark(mark:Mark):Mark {
  // Allocate ordinary, independent storage even if the source is a shared view.
  const source=mark.coordinates;
  if(!isFloat64Array(source))throw new TypeError('Invalid coordinate buffer');
  return sealMark(mark,new Float64Array(source));
}
/** Internal ownership transfer. Only freshly returned native builder marks
 * (including composed bars) may be adopted, never extension results. */
export function adoptNativeMark(mark:Mark):Mark {
  const coordinates=mark.coordinates;
  if(!(coordinates instanceof Float64Array))throw new TypeError('Invalid coordinate buffer');
  return sealMark(mark,coordinates);
}
