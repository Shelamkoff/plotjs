import {validateSampling} from './sampling.js';
import {ColumnarData,columnarSummary} from './data.js';
import { extent, niceLinearTicks, calendarTimeTicks, validateEpoch, validateTickCount } from './scales.js';
import type { Bounds, NumericScale } from './scales.js';
import type { Theme } from './theme.js';
import { nonempty, positive, resolveStyle, resolveTheme } from './theme.js';
import type { Mark, SeriesSpec } from './series.js';
import { createRegistry, SeriesRegistry, validateMark, copyMark, adoptNativeMark, baseline, bubbleExtent, buildMaskedBubble, buildMaskedScatter, buildMaskedBar, valueAxisId, supportsSampling, supportsCulling, isBuiltInSeries } from './series.js';
import { prepareBars, buildComposedBar,buildMaskedStackedBar,buildMaskedGroupedBar } from './bar-layout.js';
import type { BarLayout } from './bar-layout.js';
import { collectCartesianHits } from './hit.js';
import type { HitTarget } from './hit.js';
import {HitList,arrayHits,lineHits,fragmentedLineHits,scatterHits,barHits,BubbleHitRange,MaskedBarHitRange,MaskedScatterHitRange,advanceBarHits,advanceScatterHits,ownedMappedHits} from './hit-storage.js';
import type {HitRange} from './hit-storage.js';
import { resolveAxisView, projectionScale, numericScale } from './viewport.js';
import type { AxisKind, AxisView, CartesianNavigation } from './viewport.js';
import {resolveHiddenIds} from './visibility.js';
import {tryExtendLine,tryExtendScatter,tryExtendStepLine,tryExtendArea,tryExtendBubble,tryExtendBar,tryExtendStackedBar} from './stream-geometry.js';
import {isRingSnapshot} from './ring-buffer.js';
import {geometryKey,sameGeometryKey,recordRasterSceneReuse} from './geometry-cache.js';
import {recordPathReuse} from './path-transition.js';
import type {CartesianBuild,GeometryEntry} from './geometry-cache.js';
import {adaptiveLabelCandidates,adaptiveLabelSlots,arrangeAxisLabels,createCornerFilter,measureAxisLabels,placeRotatedLabels,reserveAxisInsets,resolveAxisLabelLayout,resolveLabelMaxWidth,resolveLabelRotation,secondaryAxisBand} from './axis-label-layout.js';
import type {AxisLabelLayoutOptions,AxisLabelMetrics,AxisLabelPlacement,MeasuredAxisLabel} from './axis-label-layout.js';

export interface Insets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
export interface PlotRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
interface AxisLabels { /** Numeric candidate count or adaptive pixel density. */ readonly ticks?: number|'auto'; /** Minimum center spacing in logical pixels; only with ticks: 'auto', default 64. */ readonly tickSpacing?:number; readonly tickMode?: 'even'|'nice'|'calendar'; readonly format?: (value: number) => string; /** Clockwise screen degrees in [-90,90] or adaptive selection; nonzero/auto requires axisLabelLayout. */ readonly labelRotation?:number|'auto'; /** Numeric unrotated width cap or adaptive reference slot. Requires axisLabelLayout. */ readonly labelMaxWidth?:number|'auto' }
export interface AxisSpec extends AxisLabels { readonly scale?: 'linear'|'log'|'time'; readonly domain?: Bounds; readonly viewport?: Bounds }
export interface CategoryAxisSpec extends AxisLabels { readonly scale: 'category'; readonly categories: readonly string[]; readonly domain?: never; readonly viewport?: Bounds }
export type XAxisSpec = AxisSpec | CategoryAxisSpec;
/** Additional logical value axis; primary is reserved for ChartSpec.yAxis. */
export interface NamedValueAxisSpec extends AxisSpec { readonly id: string; readonly offset?: number }
export interface ValueAxis {
  readonly id: string;
  readonly side: 'left' | 'right' | 'bottom' | 'top';
  /** Physical orthogonal position of the axis line, in logical pixels. */
  readonly position: number;
  readonly scale: NumericScale;
  readonly ticks: readonly Tick[];
}
export type Orientation = 'vertical' | 'horizontal';
export interface ChartSpec { readonly hiddenIds?: readonly string[]; readonly hitTesting?: boolean; readonly orientation?: Orientation; readonly barLayout?: BarLayout; readonly width: number; readonly height: number; readonly series: readonly SeriesSpec[]; readonly theme?: Partial<Theme>; readonly insets?: Partial<Insets>; readonly xAxis?: XAxisSpec; readonly yAxis?: AxisSpec; readonly yAxes?: readonly NamedValueAxisSpec[]; readonly axisLabelLayout?:AxisLabelLayoutOptions }
export interface Tick { readonly value: number; readonly position: number; readonly label: string; /** False suppresses text only, not the tick/grid line. */ readonly labelVisible?:boolean; /** Absolute center and rotation, when nonzero rotation was requested. */ readonly labelPlacement?:AxisLabelPlacement; /** Shortened display text; label retains the full formatted value. */ readonly displayLabel?:string }
export interface LegendItem {readonly id:string;readonly label:string;readonly kind:string;readonly color:string;readonly visible:boolean}
export interface SceneBase { readonly legend:readonly LegendItem[]; readonly hitTargets?: readonly HitTarget[]; readonly width: number; readonly height: number; readonly plot: PlotRect; readonly marks: readonly Mark[]; readonly theme: Theme }
export interface Scene extends SceneBase { readonly coordinateSystem: 'cartesian'; readonly navigation:CartesianNavigation; readonly orientation: Orientation; readonly xScale: NumericScale; readonly yScale: NumericScale; readonly xTicks: readonly Tick[]; readonly yTicks: readonly Tick[]; readonly valueAxes: readonly ValueAxis[] }

export function layout(spec: Pick<ChartSpec,'width'|'height'|'insets'>, radial=false): PlotRect {
  positive(spec.width);positive(spec.height);
  const {top=16,right=radial?16:24,bottom=radial?16:32,left=radial?16:64}=spec.insets??{};
  for(const v of [top,right,bottom,left]) if(!Number.isFinite(v)||v<0) throw new RangeError('Invalid inset');
  const width=spec.width-left-right,height=spec.height-top-bottom;
  positive(width);positive(height);
  if(!(left+width>left) || !(top+height>top)) throw new RangeError('Unrepresentable plot rectangle');
  return Object.freeze({x:left,y:top,width,height});
}
function* values(series: readonly SeriesSpec[],axis:'x'|'y',kind:AxisKind): Iterable<number> {
  for(const s of series) {
    const data=s.data;
    if(data instanceof ColumnarData){
      const summary=columnarSummary(data)[axis];if(!summary)continue;
      if(!summary.integral){
        if(kind==='time')throw new RangeError('Expected integral UTC epoch milliseconds in Date range');
        if(kind==='category')throw new RangeError('Unknown category index');
      }
      const [min,max]=summary.bounds;
      // Auto-linear extent uses strict comparisons; time uses Math.min/max.
      yield kind==='time'&&min===0&&summary.negativeZero?-0:min;
      yield kind==='time'&&max===0&&summary.positiveZero?0:max;
    }else for(const p of data){const v=p[axis];if(v!==null)yield v;}
  }
}
function validateSeries(series: readonly SeriesSpec[],registry:SeriesRegistry): void {
  if(!Array.isArray(series)) throw new TypeError('Expected series array');
  const ids = new Set<string>();
  for(const s of series) {
    nonempty(s.id);nonempty(s.kind);const definition=registry.get(s.kind);
    if(s.viewportCulling!==undefined&&(typeof s.viewportCulling!=='boolean'||(s.viewportCulling&&!supportsCulling(definition))))throw new TypeError('Viewport culling requires a built-in line, area or step-line and a boolean option');
    if(s.sampling!==undefined){if(!supportsSampling(definition))throw new TypeError('Sampling requires a built-in line or area');validateSampling(s.sampling);}
    if(s.label!==undefined&&typeof s.label!=='string')throw new TypeError('Series label must be a string');
    if(ids.has(s.id)) throw new Error(`Duplicate series ID: ${s.id}`);
    ids.add(s.id);
    if(s.data instanceof ColumnarData)continue;
    if(!Array.isArray(s.data)) throw new TypeError('Expected point array');
    for(const p of s.data) {
      if(p===null || typeof p!=='object' || !Number.isFinite(p.x) || (p.y!==null && !Number.isFinite(p.y)) || (p.size!==undefined && !Number.isFinite(p.size))) throw new TypeError(`Invalid point in series ${s.id}`);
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
function tickMode(spec:AxisLabels,kind:AxisKind):'even'|'nice'|'calendar' {
  const {tickMode:mode='even'}=spec;
  if(mode!=='even'&&mode!=='nice'&&mode!=='calendar')throw new TypeError('Unknown tick mode');
  if(mode==='nice'&&kind!=='linear')throw new TypeError('Nice ticks require a linear axis');
  if(mode==='calendar'&&kind!=='time')throw new TypeError('Calendar ticks require a time axis');
  return mode;
}
interface TickDensity {
  readonly count:number;
  readonly spacing:number|undefined;
}
/** Use a fixed reference span before automatic label reservations.
 * A final physical pass enforces the requested spacing. */
function resolveTickDensity(spec:AxisLabels,range:Bounds):TickDensity {
  const {ticks,tickSpacing}=spec;
  if(ticks!=='auto'){
    if(tickSpacing!==undefined)throw new TypeError('Axis tickSpacing requires ticks: auto');
    const count=ticks??5;
    validateTickCount(count);
    return {count,spacing:undefined};
  }
  const spacing=tickSpacing===undefined?64:tickSpacing;
  if(!Number.isFinite(spacing)||spacing<=0)throw new RangeError('Axis tick spacing must be finite and positive');
  const span=Math.abs(range[1]-range[0]);
  if(!Number.isFinite(span)||span<=0)throw new RangeError('Unrepresentable reference tick range');
  return {count:Math.max(2,Math.min(1000,Math.floor(span/spacing)+1)),spacing};
}
interface AxisDraft {readonly scale:NumericScale;readonly ticks:readonly Tick[];readonly view:AxisView;readonly rotation:number|'auto';readonly maxLabelWidth:number|'auto'|undefined;readonly tickSpacing:number|undefined}
function continuousAxis(spec:AxisSpec,source:Iterable<number>,range:Bounds,referenceRange=range):AxisDraft {
  const kind=spec.scale??'linear';
  if(kind!=='linear'&&kind!=='log'&&kind!=='time')throw new TypeError('Unknown numeric scale');
  const mode=tickMode(spec,kind),rotation=resolveLabelRotation(spec.labelRotation),maxLabelWidth=resolveLabelMaxWidth(spec.labelMaxWidth);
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
  const {scale,view}=resolveAxisView(kind,domain,range,spec.viewport);
  const {count,spacing:tickSpacing}=resolveTickDensity(spec,referenceRange);
  const tickValues=mode==='nice'?niceLinearTicks(scale.domain,count):mode==='calendar'?calendarTimeTicks(scale.domain,count):scale.ticks(count);
  const ticks=axisTicks(scale,spec,tickValues,kind==='time'?v=>new Date(v).toISOString():defaultFormat);
  return {scale,ticks,view,rotation,maxLabelWidth,tickSpacing};
}
interface CategoryDraft extends AxisDraft {readonly categories:readonly string[]}
function categoryAxis(spec:CategoryAxisSpec,source:Iterable<number>,range:Bounds,referenceRange=range):CategoryDraft {
  tickMode(spec,'category');
  if(spec.domain!==undefined)throw new TypeError('Category axes do not support explicit domains');
  if(!Array.isArray(spec.categories)||spec.categories.length===0)throw new TypeError('Categories must be a nonempty array');
  const labels=Array.from(spec.categories,nonempty);
  if(new Set(labels).size!==labels.length)throw new TypeError('Duplicate category label');
  for(const value of source)if(!Number.isInteger(value)||value<0||value>=labels.length)throw new RangeError('Unknown category index');
  return {...categoryDraft(spec,labels,range,spec.viewport,referenceRange),categories:labels};
}
function categoryDraft(spec:AxisLabels,labels:readonly string[],range:Bounds,viewport:Bounds|undefined,referenceRange=range):AxisDraft {
  const {count,spacing:tickSpacing}=resolveTickDensity(spec,referenceRange),rotation=resolveLabelRotation(spec.labelRotation),maxLabelWidth=resolveLabelMaxWidth(spec.labelMaxWidth);
  const {scale,view}=resolveAxisView('category',[-0.5,labels.length-0.5],range,viewport);
  const first=Math.max(0,Math.ceil(scale.domain[0])),last=Math.min(labels.length-1,Math.floor(scale.domain[1]));
  const n=Math.min(count,Math.max(0,last-first+1)),indices:number[]=[];
  for(let i=0;i<n;i++)indices.push(n===1?first:first+Math.round(i*(last-first)/(n-1)));
  return {scale,view,ticks:axisTicks(scale,spec,indices,v=>labels[v]!),rotation,maxLabelWidth,tickSpacing};
}
/** Transpose owned logical geometry into physical screen coordinates. */
function transpose(mark: Mark): void {
  const c=mark.coordinates;
  for(let i=0;i<c.length;i+=mark.type==='circles'?3:2) {
    const first=c[i]!;c[i]=c[i+1]!;c[i+1]=first;
  }
}
interface ValueAxisPlan {
  readonly id: string;
  readonly spec: AxisSpec;
  offset: number;
  readonly series: SeriesSpec[];
  readonly extraValues: number[];
  padding: number;
}
function planValueAxes(spec: ChartSpec,autoSpacing:boolean): Map<string, ValueAxisPlan> {
  const plans = new Map<string, ValueAxisPlan>();
  plans.set('primary', {id:'primary', spec:spec.yAxis??{}, offset:0, series:[], extraValues:[], padding:0});
  const additional = spec.yAxes === undefined ? [] : spec.yAxes;
  if (!Array.isArray(additional)) throw new TypeError('Expected additional value axes array');
  const offsets = new Set<number>();
  for (const [index, axis] of additional.entries()) {
    const id = nonempty(axis.id);
    if (plans.has(id)) throw new TypeError('Duplicate value axis ID: '+id);
    const requested=axis.offset;
    const offset = requested === undefined ? (autoSpacing?0:index*64) : requested;
    if (!Number.isFinite(offset) || offset<0 || (!autoSpacing&&offsets.has(offset))) throw new RangeError('Invalid or duplicate value axis offset');
    offsets.add(offset);
    plans.set(id, {id, spec:axis, offset, series:[], extraValues:[], padding:0});
  }
  return plans;
}
function valueAxisInsets(spec:ChartSpec, plans:ReadonlyMap<string, ValueAxisPlan>, horizontal:boolean):Insets {
  const input=spec.insets,{top=16,right=24,bottom=32,left=64}=input??{};
  if(plans.size===1)return {top,right,bottom,left};
  let offset=0;
  for(const plan of plans.values())offset=Math.max(offset,plan.offset);
  return horizontal?{top:input?.top??(offset+40),right,bottom,left}:{top,right:input?.right??(offset+64),bottom,left};
}
function axisRange(plot:PlotRect,alongX:boolean,padding:number,reverse:boolean,name:'X'|'Y'):Bounds {
  const start=(alongX?plot.x:plot.y)+padding,end=(alongX?plot.x+plot.width:plot.y+plot.height)-padding;
  if(!(start<end))throw new RangeError(name==='X'?'X padding exhausts plot width':'Y padding exhausts plot height');
  return reverse?[end,start]:[start,end];
}
/** The numeric domain, viewport, tick values and formatted labels were
 * resolved once on a unit range. Only the final physical range changes. */
function projectAxis(draft:AxisDraft,range:Bounds):AxisDraft {
  const scale=numericScale(draft.view.kind,draft.view.domain,range);
  const view=Object.freeze({...draft.view,domain:scale.domain,range:scale.range});
  const ticks=Object.freeze(draft.ticks.map(tick=>Object.freeze({...tick,position:scale.map(tick.value)})));
  return {scale,view,ticks,rotation:draft.rotation,maxLabelWidth:draft.maxLabelWidth,tickSpacing:draft.tickSpacing};
}
/** A descending physical range still has monotonically ordered positions
 * in logical value order. Earliest feasible position in that order is an
 * optimal unweighted separated subset. Preserve original metric indices. */
function pruneTickDensity(draft:AxisDraft,metrics:readonly MeasuredAxisLabel[]|undefined):{draft:AxisDraft;metrics:readonly MeasuredAxisLabel[]|undefined}|undefined {
  const {ticks,tickSpacing}=draft;
  if(tickSpacing===undefined||ticks.length<2)return undefined;
  let kept:number[]|undefined,last=ticks[0]!.position;
  for(let i=1;i<ticks.length;i++){
    const position=ticks[i]!.position;
    if(Math.abs(position-last)>=tickSpacing){last=position;kept?.push(i);}
    else if(kept===undefined)kept=Array.from({length:i},(_,index)=>index);
  }
  if(kept===undefined)return undefined;
  return {draft:{...draft,ticks:Object.freeze(kept.map(i=>ticks[i]!))},
    metrics:metrics===undefined?undefined:kept.map(i=>metrics[i]!)};
}
/** Unit-range axis drafts still select their count using real reference
 * pixels. The fixed path already has its real padded range. */
function densityRange(spec:AxisLabels,range:Bounds,reference:PlotRect,alongX:boolean,padding:number,reverse:boolean,name:'X'|'Y',autoInsets:boolean):Bounds {
  return autoInsets&&spec.ticks==='auto'?axisRange(reference,alongX,padding,reverse,name):range;
}
/** Layout-only candidate, with the same final physical ranges as a scene
 * built from the same deterministic configuration and registry. */
export interface ChartLayoutPreview {
  readonly plot:PlotRect;
  readonly navigation:CartesianNavigation;
}
export function previewChartLayout(spec:ChartSpec,registry:SeriesRegistry=createRegistry()):ChartLayoutPreview {
  return assembleScene(spec,registry,false,undefined,true);
}
/** A detached layout snapshot for repeated, explicit logical-X viewports. */
export interface PreparedViewportLayout {
  preview(viewport:Bounds):ChartLayoutPreview;
}
/** Prepare once for one fixed configuration; recreate after changing data,
 * dimensions, theme, other axes or callback dependencies. */
export function prepareViewportLayout(spec:ChartSpec,registry:SeriesRegistry=createRegistry()):PreparedViewportLayout {
  return assembleScene(spec,registry,false,undefined,'prepare');
}
type ResolvedLabelLayout=ReturnType<typeof resolveAxisLabelLayout>;
type AxisPlacement=Pick<ValueAxisPlan,'id'|'offset'|'padding'>;
interface PreparedValueAxis extends AxisPlacement {
  readonly draft:AxisDraft;
  readonly metrics:readonly MeasuredAxisLabel[]|undefined;
}
interface PreparedX {
  readonly kind:AxisKind;
  readonly fullDomain:Bounds;
  readonly options:AxisLabels;
  readonly categories:readonly string[]|undefined;
}
interface AdaptiveReference {
  readonly width:number;readonly height:number;
  readonly plot:PlotRect;readonly insets:Insets;readonly valueAxisCount:number;
}
interface PreparedLayoutState {
  readonly reference:AdaptiveReference;
  readonly width:number;readonly height:number;readonly orientation:Orientation;
  readonly fixedInsets:Insets;readonly theme:Theme;readonly labels:ResolvedLabelLayout;
  readonly x:PreparedX;readonly values:readonly PreparedValueAxis[];
}
function measureDraft(draft:AxisDraft,font:string,labels:ResolvedLabelLayout):readonly MeasuredAxisLabel[] {
  if(labels===undefined)throw new TypeError(draft.rotation!==0?'Axis label rotation requires axisLabelLayout':'Axis label truncation requires axisLabelLayout');
  if(draft.rotation==='auto'||draft.maxLabelWidth==='auto')throw new Error('Unresolved adaptive axis labels');
  return measureAxisLabels(draft.ticks,font,labels,draft.rotation,draft.maxLabelWidth);
}
/** Bounded, per-axis policy on a fixed reference plot. The final scene
 * still applies ordinary reservations and collision filtering. No axis
 * choice depends on another axis's selected labels or on prior frames. */
function adaptAxis(draft:AxisDraft,theme:Theme,labels:ResolvedLabelLayout,reference:AdaptiveReference,
  side:ValueAxis['side'],offset:number,padding:number,logicalX:boolean):{draft:AxisDraft;metrics:readonly MeasuredAxisLabel[]}|undefined {
  if(draft.rotation!=='auto'&&draft.maxLabelWidth!=='auto')return undefined;
  if(labels===undefined)throw new TypeError('Automatic axis labels require axisLabelLayout');
  const horizontal=side==='bottom'||side==='top',reverse=!logicalX&&!horizontal,name=logicalX?'X':'Y';
  const range=axisRange(reference.plot,horizontal,padding,reverse,name);
  const projected=projectAxis(draft,range);
  const slots=draft.maxLabelWidth==='auto'?adaptiveLabelSlots(projected.ticks,Math.abs(range[1]-range[0]),
    horizontal?reference.width:reference.height,labels.minGap,!labels.autoInsets):[];
  // A fixed layout spends only its existing margin. Automatic insets
  // allow a bounded share of the reference plot's cross-axis span.
  const crossSpan=horizontal?reference.plot.height:reference.plot.width;
  const allowance=labels.autoInsets?crossSpan/(2*(logicalX?1:reference.valueAxisCount)):0;
  const outward=Math.max(0,reference.insets[side]+allowance-offset-theme.tickGap);
  let best:{rotation:number;metrics:readonly MeasuredAxisLabel[];visible:number;full:number}|undefined;
  for(const {rotation,metrics} of adaptiveLabelCandidates(draft.ticks,theme.font,labels,draft.rotation,draft.maxLabelWidth,horizontal,slots,outward)){
    let ticks:readonly Tick[];
    try{
      // Score with this axis's own required reservations, rather than
      // optimistic pre-reservation spacing. Other axes remain independent.
      const plot=labels.autoInsets?layout({width:reference.width,height:reference.height,
        insets:reserveAxisInsets(reference.insets,side,offset,theme.tickGap,metrics)}):reference.plot;
      const candidate=labels.autoInsets?projectAxis(draft,axisRange(plot,horizontal,padding,reverse,name)):projected;
      const filtered=pruneTickDensity(candidate,metrics);
      ticks=arrangeAxisLabels((filtered?.draft??candidate).ticks,horizontal,theme.font,labels,filtered?filtered.metrics:metrics);
    }catch(error){
      if(!(error instanceof RangeError))throw error;
      continue;
    }
    let visible=0,full=0;
    for(const tick of ticks)if(tick.labelVisible!==false){visible++;if(tick.displayLabel===undefined)full++;}
    if(best===undefined||visible>best.visible||visible===best.visible&&full>best.full)best={rotation,metrics,visible,full};
    if(full===draft.ticks.length)break;
  }
  if(best===undefined)throw new RangeError('Automatic axis labels cannot fit the reference plot');
  return {draft:{...draft,rotation:best.rotation,maxLabelWidth:draft.maxLabelWidth==='auto'?undefined:draft.maxLabelWidth},metrics:best.metrics};
}
function positionedAxisTicks(draft:AxisDraft,side:ValueAxis['side'],position:number,theme:Theme,labels:ResolvedLabelLayout,metrics?:readonly MeasuredAxisLabel[],cornerFilter?:ReturnType<typeof createCornerFilter>):readonly Tick[] {
  if((draft.rotation!==0||draft.maxLabelWidth!==undefined)&&metrics===undefined)metrics=measureDraft(draft,theme.font,labels);
  if(draft.rotation==='auto')throw new Error('Unresolved adaptive axis rotation');
  const horizontal=side==='top'||side==='bottom';
  const blocked=cornerFilter===undefined?undefined:(tick:Tick,metric:AxisLabelMetrics)=>cornerFilter(tick,metric,side,position);
  const ticks=arrangeAxisLabels(draft.ticks,horizontal,theme.font,labels,metrics,blocked);
  return draft.rotation===0?ticks:placeRotatedLabels(ticks,metrics!,draft.rotation,side,position,theme.tickGap);
}
function positionLogicalXTicks(draft:AxisDraft,plot:PlotRect,horizontal:boolean,theme:Theme,labels:ResolvedLabelLayout,metrics?:readonly MeasuredAxisLabel[]):readonly Tick[] {
  return positionedAxisTicks(draft,horizontal?'left':'bottom',horizontal?plot.x:plot.y+plot.height,theme,labels,metrics);
}
function axisSide(plan:AxisPlacement,horizontal:boolean):ValueAxis['side'] {
  return plan.id==='primary'?(horizontal?'bottom':'left'):(horizontal?'top':'right');
}
function placeValueAxis(plan:AxisPlacement,draft:AxisDraft,plot:PlotRect,width:number,height:number,horizontal:boolean,theme:Theme,labelLayout:ResolvedLabelLayout,metrics?:readonly MeasuredAxisLabel[],cornerFilter?:ReturnType<typeof createCornerFilter>):ValueAxis {
  const primary=plan.id==='primary',side=axisSide(plan,horizontal);
  const position=primary?(horizontal?plot.y+plot.height:plot.x):(horizontal?plot.y-plan.offset:plot.x+plot.width+plan.offset);
  if(!Number.isFinite(position)||position<0||position>(horizontal?height:width)||(!primary&&!Number.isFinite(position+(horizontal?-theme.tickGap:theme.tickGap))))throw new RangeError('Value axis outside chart bounds');
  const filtered=pruneTickDensity(draft,metrics);
  if(filtered){draft=filtered.draft;metrics=filtered.metrics;}
  return Object.freeze({id:plan.id,side,position,scale:draft.scale,ticks:positionedAxisTicks(draft,side,position,theme,labelLayout,metrics,cornerFilter)});
}
function checkAxisOrder(position:number,previous:number|undefined,horizontal:boolean):void {
  if(previous!==undefined&&!(horizontal?position<previous:position>previous))throw new RangeError('Unrepresentable automatic axis spacing');
}
function mergeInsets(a:Insets,b:Insets):Insets {
  return {top:Math.max(a.top,b.top),right:Math.max(a.right,b.right),bottom:Math.max(a.bottom,b.bottom),left:Math.max(a.left,b.left)};
}
function captureAxisLabels(spec:AxisLabels,draft:AxisDraft):AxisLabels {
  const {ticks,tickMode,format}=spec;
  return { ...(ticks===undefined?{}:{ticks}), ...(tickMode===undefined?{}:{tickMode}), ...(format===undefined?{}:{format}),
    ...(draft.tickSpacing===undefined?{}:{tickSpacing:draft.tickSpacing}),
    ...(draft.rotation===0?{}:{labelRotation:draft.rotation}), ...(draft.maxLabelWidth===undefined?{}:{labelMaxWidth:draft.maxLabelWidth}) };
}
function capturePreparedX(spec:XAxisSpec,draft:AxisDraft):PreparedX {
  const categories='categories' in draft?(draft as CategoryDraft).categories:undefined;
  return {kind:draft.view.kind,fullDomain:draft.view.fullDomain,options:captureAxisLabels(spec,draft),categories};
}
function bindPreparedLayout(state:PreparedLayoutState):PreparedViewportLayout {
  // Deliberately separate closure scope: no source rows, registry, series
  // measurement records, composed endpoint buffers or complete spec.
  let busy=false;
  return Object.freeze({preview(viewport:Bounds){
    if(busy)throw new Error('Prepared viewport layout is busy');
    if(!Array.isArray(viewport)||viewport.length!==2)throw new TypeError('Viewport must be a pair');
    busy=true;
    try{return previewPreparedLayout(state,viewport);}finally{busy=false;}
  }});
}
function previewPreparedLayout(state:PreparedLayoutState,viewport:Bounds):ChartLayoutPreview {
  const {width,height,orientation,fixedInsets,theme,labels,x,values,reference}=state,horizontal=orientation==='horizontal';
  const auto=labels?.autoInsets?labels:undefined;
  let plot=layout({width,height,insets:fixedInsets});
  const range=auto?[0,1] as const:axisRange(plot,!horizontal,0,false,'X');
  const referenceRange=densityRange(x.options,range,reference.plot,!horizontal,0,false,'X',auto!==undefined);
  let draft=x.kind==='category'
    ?categoryDraft(x.options,x.categories!,range,viewport,referenceRange)
    :continuousAxis({...x.options,scale:x.kind,domain:x.fullDomain,viewport},[],range,referenceRange);
  const adapted=adaptAxis(draft,theme,labels,reference,horizontal?'left':'bottom',0,0,true);
  if(adapted)draft=adapted.draft;
  let metrics=adapted?.metrics??(auto?measureDraft(draft,theme.font,auto):undefined);
  if(auto){
    const insets=reserveAxisInsets(fixedInsets,horizontal?'left':'bottom',0,theme.tickGap,metrics!);
    plot=layout({width,height,insets});
    draft=projectAxis(draft,axisRange(plot,!horizontal,0,false,'X'));
  }
  if(!Number.isFinite(plot.y+plot.height+theme.tickGap))throw new RangeError('Unrepresentable axis label position');
  const filtered=pruneTickDensity(draft,metrics);
  if(filtered){draft=filtered.draft;metrics=filtered.metrics;}
  const ticks=positionLogicalXTicks(draft,plot,horizontal,theme,labels,metrics);
  const corner=auto?.avoidCornerCollisions?createCornerFilter(ticks,metrics!,horizontal?'left':'bottom',horizontal?plot.x:plot.y+plot.height,theme.tickGap,auto.minGap):undefined;
  let previousPosition:number|undefined;
  const yAxes=values.map(plan=>{
    const valueDraft=auto?projectAxis(plan.draft,axisRange(plot,horizontal,plan.padding,!horizontal,'Y')):plan.draft;
    const axis=placeValueAxis(plan,valueDraft,plot,width,height,horizontal,theme,labels,plan.metrics,corner);
    if(auto?.autoAxisSpacing&&plan.id!=='primary'){checkAxisOrder(axis.position,previousPosition,horizontal);previousPosition=axis.position;}
    return Object.freeze({id:plan.id,...valueDraft.view});
  });
  return Object.freeze({plot,navigation:Object.freeze({orientation,x:draft.view,yAxes:Object.freeze(yAxes)})});
}
export function buildScene(spec:ChartSpec,registry:SeriesRegistry=createRegistry()): Scene {
  return assembleScene(spec,registry,false).scene;
}
/** Internal: only the engine can supply a previously committed scene. */
export function buildCachedScene(spec:ChartSpec,registry:SeriesRegistry,previous?:CartesianBuild):CartesianBuild {
  return assembleScene(spec,registry,true,previous);
}
function assembleScene(spec:ChartSpec,registry:SeriesRegistry,cache:boolean,previous?:CartesianBuild,layoutOnly?:false):CartesianBuild;
function assembleScene(spec:ChartSpec,registry:SeriesRegistry,cache:boolean,previous:undefined,layoutOnly:true):ChartLayoutPreview;
function assembleScene(spec:ChartSpec,registry:SeriesRegistry,cache:boolean,previous:undefined,layoutOnly:'prepare'):PreparedViewportLayout;
function assembleScene(spec:ChartSpec,registry:SeriesRegistry,cache:boolean,previous?:CartesianBuild,layoutOnly:boolean|'prepare'=false):CartesianBuild|ChartLayoutPreview|PreparedViewportLayout {
  const preparing=layoutOnly==='prepare';
  if(spec.hitTesting!==undefined&&typeof spec.hitTesting!=='boolean')throw new TypeError('Invalid hitTesting option');
  const orientation=spec.orientation??'vertical';
  if(orientation!=='vertical'&&orientation!=='horizontal')throw new TypeError('Unknown chart orientation');
  const horizontal=orientation==='horizontal';
  const labelLayout=resolveAxisLabelLayout(spec.axisLabelLayout);
  const autoLayout=labelLayout?.autoInsets?labelLayout:undefined,autoSpacing=autoLayout?.autoAxisSpacing===true;
  const plans=planValueAxes(spec,autoSpacing);
  let insets=valueAxisInsets(spec,plans,horizontal),plot=layout({width:spec.width,height:spec.height,insets});validateSeries(spec.series,registry);
  const reference:AdaptiveReference={width:spec.width,height:spec.height,plot,insets,valueAxisCount:plans.size};
  const theme=resolveTheme(spec.theme);
  const hidden=resolveHiddenIds(spec.hiddenIds,spec.series);
  if(!Number.isFinite(plot.y+plot.height+theme.tickGap))throw new RangeError('Unrepresentable axis label position');
  const allDefinitions=spec.series.map((series,index)=>{
    const plan=plans.get(valueAxisId(series));
    if(!plan)throw new TypeError('Unknown value axis: '+valueAxisId(series));
    if(!hidden.has(series.id))plan.series.push(series);
    return {series,definition:registry.get(series.kind),style:resolveStyle(theme,index,series.style),plan};
  });
  const legend=Object.freeze(allDefinitions.map(({series,style})=>Object.freeze({id:series.id,label:series.label??series.id,kind:series.kind,color:series.kind==='line'||series.kind==='step-line'?style.stroke:style.fill,visible:!hidden.has(series.id)})));
  const definitions=hidden.size===0?allDefinitions:allDefinitions.filter(({series})=>!hidden.has(series.id));
  const visibleSeries=hidden.size===0?spec.series:definitions.map(({series})=>series);
  const barPlan=prepareBars(definitions,spec.barLayout??'overlay',theme.barGap,id=>plans.get(id)!.spec.scale??'linear',cache?previous?.stacks??new Map():undefined,cache?previous?.composedSources??new Map():undefined);
  let xPadding=barPlan?.xPadding??0;
  for(const [id,extra] of barPlan?.yValues??[]) for(const value of extra)plans.get(id)!.extraValues.push(value);
  for(const {series,definition,style,plan} of definitions) {
    if(barPlan?.bars.has(series.id))continue;
    // Size metadata depends only on immutable Y/size rows, not axes, style or
    // the effective domain. Prime from the last committed compatible source
    // before native Bubble measurement; never trust a custom kind by name.
    if(previous&&series.kind==='bubble'&&series.data instanceof ColumnarData&&isBuiltInSeries(definition)){
      const source=previous.geometry.get(series.id)?.key[0];
      if(source instanceof ColumnarData&&source!==series.data)bubbleExtent(series,source);
    }
    const m=definition.measure?.(series,style);
    if(!m) continue;
    const padding=m.xPadding??0;
    if(!Number.isFinite(padding)||padding<0) throw new RangeError('Invalid X padding');
    xPadding=Math.max(xPadding,padding);
    const yp=m.yPadding??0;
    if(!Number.isFinite(yp)||yp<0)throw new RangeError('Invalid Y padding');
    plan.padding=Math.max(plan.padding,yp);
    for(const v of m.yValues??[]) plan.extraValues.push(v);
  }
  if(spec.xAxis?.viewport!==undefined)xPadding=0;
  const xRange=autoLayout?[0,1] as const:axisRange(plot,!horizontal,xPadding,false,'X');
  const xAxis=spec.xAxis??{};
  const xReferenceRange=densityRange(xAxis,xRange,reference.plot,!horizontal,xPadding,false,'X',autoLayout!==undefined);
  let xDraft:AxisDraft=xAxis.scale==='category'?categoryAxis(xAxis,values(visibleSeries,'x',xAxis.scale??'linear'),xRange,xReferenceRange):continuousAxis(xAxis,values(visibleSeries,'x',xAxis.scale??'linear'),xRange,xReferenceRange);
  const preparedX=preparing?capturePreparedX(xAxis,xDraft):undefined;
  const adaptedX=adaptAxis(xDraft,theme,labelLayout,reference,horizontal?'left':'bottom',0,xPadding,true);
  if(adaptedX)xDraft=adaptedX.draft;
  let xMetrics=adaptedX?.metrics??(autoLayout?measureDraft(xDraft,theme.font,autoLayout):undefined);
  if(!autoLayout){
    const filtered=pruneTickDensity(xDraft,xMetrics);
    if(filtered){xDraft=filtered.draft;xMetrics=filtered.metrics;}
  }
  let xTicks=autoLayout?xDraft.ticks:positionLogicalXTicks(xDraft,plot,horizontal,theme,labelLayout,xMetrics);
  const xInsets=autoLayout?reserveAxisInsets(insets,horizontal?'left':'bottom',0,theme.tickGap,xMetrics!):insets;
  // Keep the value-axis reservations independent of candidate X labels.
  // Max-reservation is commutative, including explicit/default floors.
  const axes=new Map<string, ValueAxis>();
  const valueViews=new Map<string,AxisView>();
  const pending=autoLayout?[] as {plan:ValueAxisPlan;draft:AxisDraft;metrics:readonly MeasuredAxisLabel[]}[]:undefined;
  const preparedValues=preparing?[] as PreparedValueAxis[]:undefined;
  let cornerFilter:ReturnType<typeof createCornerFilter>|undefined;
  let previousOffset:number|undefined,previousBand=0,previousPosition:number|undefined;
  function addAxis(plan:ValueAxisPlan,draft:AxisDraft,metrics?:readonly MeasuredAxisLabel[]):void {
    const axis=placeValueAxis(plan,draft,plot,spec.width,spec.height,horizontal,theme,labelLayout,metrics,cornerFilter);
    if(autoSpacing&&plan.id!=='primary'){checkAxisOrder(axis.position,previousPosition,horizontal);previousPosition=axis.position;}
    axes.set(plan.id,axis);valueViews.set(plan.id,draft.view);
  }
  for(const plan of plans.values()) {
    if(plan.spec.viewport!==undefined)plan.padding=0;
    function* yValues():Iterable<number> {yield* values(plan.series,'y',plan.spec.scale??'linear');yield* plan.extraValues;}
    const range=autoLayout?[0,1] as const:axisRange(plot,horizontal,plan.padding,!horizontal,'Y');
    const referenceRange=densityRange(plan.spec,range,reference.plot,horizontal,plan.padding,!horizontal,'Y',autoLayout!==undefined);
    let draft=continuousAxis(plan.spec,yValues(),range,referenceRange);
    const adapted=adaptAxis(draft,theme,labelLayout,reference,axisSide(plan,horizontal),plan.offset,plan.padding,false);
    if(adapted)draft=adapted.draft;
    if(autoLayout){
      const metrics=adapted?.metrics??measureDraft(draft,theme.font,autoLayout);
      if(autoSpacing&&plan.id!=='primary'){
        const band=secondaryAxisBand(metrics,horizontal,theme.tickGap,theme.axisWidth);
        if(previousOffset!==undefined){
          const step=Math.max(1,previousBand+autoLayout.minGap+theme.axisWidth/2);
          const next=previousOffset+step;
          if(!Number.isFinite(next)||!(next>previousOffset))throw new RangeError('Unrepresentable automatic axis spacing');
          plan.offset=Math.max(plan.offset,next);
        }
        const outer=plan.offset+band;
        if(!Number.isFinite(outer))throw new RangeError('Unrepresentable automatic axis band');
        const edge=horizontal?'top':'right';
        insets={...insets,[edge]:Math.max(insets[edge],outer)};
        previousOffset=plan.offset;previousBand=band;
      }
      insets=reserveAxisInsets(insets,axisSide(plan,horizontal),plan.offset,theme.tickGap,metrics);
      pending!.push({plan,draft,metrics});
      if(preparedValues)preparedValues.push({id:plan.id,offset:plan.offset,padding:plan.padding,draft,metrics});
    }else{
      const metrics=adapted?.metrics??(preparing&&labelLayout?measureDraft(draft,theme.font,labelLayout):undefined);
      addAxis(plan,draft,metrics);
      if(preparedValues)preparedValues.push({id:plan.id,offset:plan.offset,padding:plan.padding,draft,metrics});
    }
  }
  if(autoLayout){
    plot=layout({width:spec.width,height:spec.height,insets:mergeInsets(insets,xInsets)});
    if(!Number.isFinite(plot.y+plot.height+theme.tickGap))throw new RangeError('Unrepresentable axis label position');
    xDraft=projectAxis(xDraft,axisRange(plot,!horizontal,xPadding,false,'X'));
    const filtered=pruneTickDensity(xDraft,xMetrics);
    if(filtered){xDraft=filtered.draft;xMetrics=filtered.metrics;}
    xTicks=positionLogicalXTicks(xDraft,plot,horizontal,theme,labelLayout,xMetrics);
    if(autoLayout.avoidCornerCollisions)cornerFilter=createCornerFilter(xTicks,xMetrics!,horizontal?'left':'bottom',horizontal?plot.x:plot.y+plot.height,theme.tickGap,autoLayout.minGap);
    for(const {plan,draft,metrics} of pending!)addAxis(plan,projectAxis(draft,axisRange(plot,horizontal,plan.padding,!horizontal,'Y')),metrics);
  }
  const {scale:xScale,view:xView}=xDraft;
  const {scale:yScale,ticks:yTicks}=axes.get('primary')!;
  const navigation:CartesianNavigation=Object.freeze({orientation,x:xView,yAxes:Object.freeze([...valueViews].map(([id,view])=>Object.freeze({id,...view})))});
  if(preparing)return bindPreparedLayout({reference,width:spec.width,height:spec.height,orientation,fixedInsets:insets,theme,labels:labelLayout,x:preparedX!,values:preparedValues!});
  if(layoutOnly)return Object.freeze({plot,navigation});
  const xProjection=projectionScale(xScale,xView),yProjections=new Map([...axes].map(([id,axis])=>[id,projectionScale(axis.scale,valueViews.get(id)!)]));
  const marks:Mark[]=[],ranges:HitRange[]=[],hitTesting=spec.hitTesting===true;
  // Standalone builds retain the original eager, single-array path.
  const directHits=!cache&&hitTesting?[] as HitTarget[]:undefined;
  let hitCount=0,rasterReusable=cache;
  const geometry=new Map<string,GeometryEntry>();
  for(const {series,definition,style,plan} of definitions) {
    const prepared=barPlan?.bars.get(series.id),native=isBuiltInSeries(definition);
    // Automatic Bubble normalization is data-dependent even when axes and
    // maximum pixel padding do not change. Include the effective domain.
    const bubbleDomain=cache&&native&&series.kind==='bubble'&&series.data instanceof ColumnarData?bubbleExtent(series).domain:undefined;
    // A stacked mark also depends on its composition lineage. Equal source
    // and lineage imply exact endpoints; equal lineage with genuine FIFO
    // overlap proves invariant retained endpoints across committed frames.
    const grouped=prepared?.kind==='grouped-columns'?prepared:undefined;
    const stacked=prepared?.kind==='stacked-columns'?prepared:undefined;
    const key=cache&&(!prepared||grouped||stacked?.cacheable)&&series.data instanceof ColumnarData&&native
      ?geometryKey(series,definition,style,xView,valueViews.get(plan.id)!,horizontal,hitTesting,bubbleDomain,(grouped??stacked)?.slot.offset,stacked?.lineage):undefined;
    const compactSource=cache&&hitTesting&&series.data instanceof ColumnarData&&native?series.data:undefined;
    const runSource=(key||prepared?.kind==='stacked-columns')&&compactSource&&(series.kind==='line'||series.kind==='step-line'||series.kind==='area'||series.kind==='scatter'||series.kind==='bar')&&!series.viewportCulling&&series.sampling===undefined?compactSource:undefined;
    // Step Line and Area share Line's original-vertex hit shape transitions.
    const streamKind=series.kind==='scatter'||series.kind==='bubble'||series.kind==='bar'?'scatter':series.kind==='line'||series.kind==='step-line'||series.kind==='area'?'line':undefined;
    const streamCandidate=series.kind==='bubble'?compactSource:runSource;
    const streamSource=key&&streamKind&&streamCandidate&&isRingSnapshot(streamCandidate)?streamCandidate:undefined;
    const runs=runSource?columnarSummary(runSource).runs:undefined;
    const lineLike=series.kind==='line'||series.kind==='area'||series.kind==='step-line';
    // Native unsampled/unculled fragmented contours derive original
    // vertices from committed marks, so no explicit pick mapping is needed.
    const fragmentedContourSource=runSource&&lineLike&&runs===undefined?runSource:undefined;
    const mappedSource=compactSource&&runs===undefined&&(!lineLike||columnarSummary(compactSource).runs!==undefined)?compactSource:undefined;
    const context=Object.freeze({x:xProjection,y:yProjections.get(plan.id)!,style,...(hitTesting&&runs===undefined&&!fragmentedContourSource?{hitTesting:true}:{})});
    const old=key&&previous?.geometry.get(series.id);
    const markStart=marks.length,hitStart=hitCount;
    const reused=key&&old&&sameGeometryKey(key,old.key);
    let range:HitRange|undefined;
    if(reused) {
      for(let i=old.markStart;i<old.markEnd;i++)marks.push(previous!.scene.marks[i]!);
      if(hitTesting)range=previous!.hits!.slice(old.hitStart,old.hitEnd);
    }else{
      let extended:readonly Mark[]|undefined,extendedHits:HitRange|undefined;
      if(key&&old&&previous&&series.data instanceof ColumnarData){
        if(stacked)extended=tryExtendStackedBar(series.data,key,old,previous.scene,context,horizontal,stacked.slot.offset,stacked.endpoints);
        else if(series.kind==='scatter')extended=tryExtendScatter(series.data,key,old,previous.scene,context,horizontal);
        else if(series.kind==='bar')extended=tryExtendBar(series.data,key,old,previous.scene,context,horizontal,grouped?.baseline??baseline(series),grouped?.slot.offset);
        else if(series.kind==='bubble'&&bubbleDomain!==undefined){
          const result=tryExtendBubble(series.data,key,old,previous.scene,context,horizontal,bubbleDomain,hitTesting?previous.hits?.slice(old.hitStart,old.hitEnd):undefined,series.id);
          if(result){extended=[result.mark];extendedHits=result.hits;}
        }else if(!series.viewportCulling&&series.sampling===undefined){
          if(series.kind==='line')extended=tryExtendLine(series.data,key,old,previous.scene,context,horizontal);
          else if(series.kind==='step-line')extended=tryExtendStepLine(series.data,key,old,previous.scene,context,horizontal,series.step??'after');
          else if(series.kind==='area')extended=tryExtendArea(series.data,key,old,previous.scene,context,horizontal,baseline(series));
        }
      }
      const targets:HitTarget[]=directHits??[],mappedRanges:HitRange[]=[];
      if(extended){
        for(const mark of extended)marks.push(mark);
        if(extendedHits)mappedRanges.push(extendedHits);
        else if(mappedSource&&(stacked||runSource&&series.kind==='bar')&&extended.length){
          const mark=extended[0];
          if(mark?.type!=='rects'||extended.length!==1||!old||!previous||!(old.key[0] instanceof ColumnarData))throw new Error('Invalid native bar extension');
          mappedRanges.push(advanceBarHits(old.key[0],mappedSource,series.id,mark,previous.hits!.slice(old.hitStart,old.hitEnd)));
        }else if(mappedSource&&runSource&&series.kind==='scatter'&&extended.length){
          const mark=extended[0];
          if(mark?.type!=='dots'||extended.length!==1||!old||!previous||!(old.key[0] instanceof ColumnarData))throw new Error('Invalid native scatter extension');
          mappedRanges.push(advanceScatterHits(old.key[0],mappedSource,series.id,mark,previous.hits!.slice(old.hitStart,old.hitEnd)));
        }
      }else if(mappedSource&&runSource&&series.kind==='scatter'){
        const result=buildMaskedScatter(series,context);
        if(result){
          const copy=adoptNativeMark(result.mark);validateMark(copy);
          if(copy.type!=='dots')throw new Error('Invalid native scatter mark');
          if(horizontal)transpose(copy);
          marks.push(copy);
          mappedRanges.push(new MaskedScatterHitRange(mappedSource,series.id,copy,result.selection));
        }
      }else if(mappedSource&&(stacked||runSource&&series.kind==='bar')){
        const result=stacked?buildMaskedStackedBar(stacked,context):grouped?buildMaskedGroupedBar(grouped,context):buildMaskedBar(series,context);
        if(result){
          const copy=adoptNativeMark(result.mark);validateMark(copy);
          if(copy.type!=='rects')throw new Error('Invalid native bar mark');
          if(horizontal)transpose(copy);
          marks.push(copy);
          mappedRanges.push(new MaskedBarHitRange(mappedSource,series.id,copy,result.selection));
        }
      }else if(mappedSource&&series.kind==='bubble'){
        // Record ordered row membership during the one native projection.
        // Registry/custom/standalone builders keep their explicit mappings.
        const result=buildMaskedBubble(series,context);
        if(result){
          const copy=adoptNativeMark(result.mark);validateMark(copy);
          if(copy.type!=='circles')throw new Error('Invalid native bubble mark');
          if(horizontal)transpose(copy);
          marks.push(copy);
          mappedRanges.push(new BubbleHitRange(mappedSource,series.id,copy,result.selection));
        }
      }else for(const mark of prepared?buildComposedBar(prepared,context,series):definition.build(series,context)) {
        // Native definitions allocate fresh buffers for every build. Extensions
        // may return borrowed/shared storage: retain defensive copy-before-validation.
        const copy=native?adoptNativeMark(mark):copyMark(mark);validateMark(copy);if(copy.type==='sector')throw new TypeError('Sector requires a radial chart');if(horizontal)transpose(copy);
        if(hitTesting&&runs===undefined&&!fragmentedContourSource){
          const mapping='pointIndices' in mark?mark.pointIndices:undefined;
          if(mappedSource){
            const mapped=ownedMappedHits(mappedSource,series.id,copy,mapping);
            if(mapped)mappedRanges.push(mapped);
          }else collectCartesianHits(targets,copy,mapping,series);
        }
        marks.push(copy);
      }
      if(hitTesting&&!directHits)range=runSource&&runs!==undefined?(series.kind==='scatter'?scatterHits(runSource,series.id,runs,marks.slice(markStart)):series.kind==='bar'?barHits(runSource,series.id,runs,marks.slice(markStart)):lineHits(runSource,series.id,runs,marks.slice(markStart),series.kind==='step-line'?(series.step==='middle'?3:2):1,series.kind==='area')):
        fragmentedContourSource?fragmentedLineHits(fragmentedContourSource,series.id,marks.slice(markStart),series.kind==='step-line'?(series.step==='middle'?3:2):1,series.kind==='area'):
        mappedSource?(mappedRanges.length===1?mappedRanges[0]!:new HitList(mappedRanges)):arrayHits(targets);
    }
    if(range){ranges.push(range);hitCount+=range.length;}
    // Any visible mark without a native immutable geometry key prevents
    // same-target raster reuse. Empty/hidden series have no pixels.
    if(!key&&marks.length>markStart)rasterReusable=false;
    if(key){
      geometry.set(series.id,{key:reused?old.key:key,markStart,markEnd:marks.length,hitStart,hitEnd:hitCount,...(streamSource?{streamSource,streamKind:streamKind!}:{})});
      if(!reused){
        const fifo=series.data instanceof ColumnarData&&isRingSnapshot(series.data)&&!series.viewportCulling&&series.sampling===undefined;
        for(let i=markStart;i<marks.length;i++)recordPathReuse(marks[i]!,fifo);
      }
    }
  }
  const hits=cache&&hitTesting?new HitList(ranges):undefined;
  const scene:Scene={coordinateSystem:'cartesian',navigation,legend,orientation,width:spec.width,height:spec.height,plot,xScale:horizontal?yScale:xScale,yScale:horizontal?xScale:yScale,xTicks:horizontal?yTicks:xTicks,yTicks:horizontal?xTicks:yTicks,valueAxes:Object.freeze([...axes.values()]),marks:Object.freeze(marks),theme};
  if(directHits)Object.defineProperty(scene,'hitTargets',{enumerable:true,value:Object.freeze(directHits)});
  else if(hits)Object.defineProperty(scene,'hitTargets',{enumerable:true,get:()=>hits.materialize()});
  Object.freeze(scene);
  if(rasterReusable)recordRasterSceneReuse(scene);
  return {scene,geometry,...(hits?{hits}:{}),...(barPlan?.stacks?{stacks:barPlan.stacks}:{}),...(barPlan?.composedSources?{composedSources:barPlan.composedSources}:{})};
}
