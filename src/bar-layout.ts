import { baseline, isBuiltInBar, valueAxisId, nonNullIndices } from './series.js';
import type { Rects, SeriesContext, SeriesDefinition, SeriesSpec } from './series.js';
import { nonempty } from './theme.js';
import {ColumnarData,columnarSummary,visitSegmentedRows} from './data.js';
import {composedSummary} from './composed-summary.js';
import type { ResolvedStyle } from './theme.js';
import {StackTotals} from './stack-totals.js';
import {restoreStackPrefix} from './stack-prefix.js';
import {alignedStack,alignedStackOverlap} from './stack-alignment.js';
import type {StackFifoOverlap} from './stack-alignment.js';
import {extendStackEndpoints} from './stack-fifo.js';
import {orderedStack,INDEPENDENT_X,writeIndependent} from './ordered-stack.js';
import type {OrderedStackPlan} from './ordered-stack.js';
import {collectRowSelection} from './row-mask.js';
import type {RowSelection} from './row-mask.js';

export type BarLayout = 'overlay' | 'grouped' | 'stacked';
interface ResolvedSeries {
  readonly series: SeriesSpec;
  readonly definition: SeriesDefinition;
  readonly style: ResolvedStyle;
}
interface Slot {
  readonly width: number;
  offset: number;
  totals?:StackTotals;
  ordered?:OrderedStackPlan;
}
interface SegmentBar {
  readonly kind:'segments';
  readonly slot: Slot;
  readonly segments: Float64Array; // logical x, start y, end y
}
interface GroupedColumnBar {
  readonly kind:'grouped-columns';
  readonly slot:Slot;
  readonly data:ColumnarData;
  readonly baseline:number;
  readonly count:number;
}
interface StackedColumnBar {
  readonly kind:'stacked-columns';
  readonly slot:Slot;
  readonly data:ColumnarData;
  readonly endpoints:Float64Array; // from, to for each nonmissing row
  readonly cacheable:boolean;
  readonly lineage:object;
}
type PreparedBar=SegmentBar|GroupedColumnBar|StackedColumnBar;

interface StackMember {
  readonly id:string;
  readonly data:ColumnarData;
  readonly endpoints:Float64Array;
  readonly extent:readonly [number,number]|undefined;
  /** No data or previous-member reference. Preserved only by exact prefix
   * reuse or a proven synchronized FIFO transition. */
  readonly lineage:object;
}
interface StackComposition {
  readonly axis:string;
  readonly name:string|undefined;
  readonly members:readonly StackMember[];
}
/** Internal, owned only by the committed Cartesian build. Keys are the
 * first member's unique series ID, not user-defined concatenated strings. */
export type StackCache=ReadonlyMap<string,StackComposition>;
interface StackMemberPlan {
  readonly previous:StackMember|undefined;
  readonly members:StackMember[];
  /** Source-row upper bound, only on the first changed member after a prefix. */
  readonly resumeRows:number|undefined;
  readonly fifo?:{readonly member:StackMember;readonly overlap:StackFifoOverlap};
}
const STACK_CACHE_BYTES=64*1024*1024;
type StackGroups=Map<string,Map<string|undefined,SeriesSpec[]>>;
/** Enumerate possible groups without changing the validation order. */
function stackGroups(definitions:readonly ResolvedSeries[]):StackGroups {
  const groups:StackGroups=new Map();
  for(const {series,definition} of definitions){
    if(series.kind!=='bar'||!isBuiltInBar(definition))continue;
    const axis=series.yAxis===undefined?'primary':series.yAxis;
    let names=groups.get(axis);if(!names){names=new Map();groups.set(axis,names);}
    let group=names.get(series.stack);if(!group){group=[];names.set(series.stack,group);}
    group.push(series);
  }
  return groups;
}
/** Match the unchanged ordered prefix of each visible stack without
 * validating ahead of the ordinary series loop. A mutable member excludes
 * its entire stack. Budget conservatively using source lengths. */
function planStackCache(groups:StackGroups,previous:StackCache):{next:StackCache;members:Map<string,StackMemberPlan>} {
  const next=new Map<string,StackComposition>(),members=new Map<string,StackMemberPlan>();
  let available=STACK_CACHE_BYTES;
  for(const [axis,names] of groups)for(const [name,group] of names){
    let bytes=0,immutable=true;
    for(const s of group){
      if(!(s.data instanceof ColumnarData)){immutable=false;break;}
      bytes+=s.data.length*16;
      if(bytes>available){immutable=false;break;}
    }
    if(!immutable)continue;
    available-=bytes;
    const first=group[0]!.id,old=previous.get(first);
    let prefix=0;
    if(old&&old.axis===axis&&old.name===name){
      while(prefix<group.length&&prefix<old.members.length&&
        group[prefix]!.id===old.members[prefix]!.id&&group[prefix]!.data===old.members[prefix]!.data)prefix++;
    }
    // A synchronized advance is independent of stack prefix reuse. Restrict
    // it to the same complete ordered group, with every member advancing.
    const overlap=prefix===0&&old&&old.axis===axis&&old.name===name&&old.members.length===group.length&&group.every((s,i)=>s.id===old.members[i]!.id)
      ?alignedStackOverlap(old.members.map(m=>m.data),group.map(s=>s.data as ColumnarData)):undefined;
    const list:StackMember[]=[];
    next.set(first,{axis,name,members:list});
    const suffixRows=prefix>0&&prefix<group.length?group.slice(prefix).reduce((sum,s)=>sum+s.data.length,0):undefined;
    for(let i=0;i<group.length;i++)members.set(group[i]!.id,{
      previous:i<prefix?old!.members[i]:undefined,members:list,resumeRows:i===prefix?suffixRows:undefined,
      ...(overlap?{fifo:{member:old!.members[i]!,overlap}}:{})
    });
  }
  return {next,members};
}
interface BarPlan {
  readonly bars: ReadonlyMap<string, PreparedBar>;
  readonly xPadding: number;
  readonly yValues: ReadonlyMap<string, readonly number[]>;
  readonly stacks?:StackCache;
  readonly composedSources?:ReadonlyMap<string,ColumnarData>;
}

function includeExtent(extents:Map<string,[number,number]>,axis:string,from:number,to:number):void {
  const bounds=extents.get(axis);
  if(bounds){bounds[0]=Math.min(bounds[0],from,to);bounds[1]=Math.max(bounds[1],from,to);}
  else extents.set(axis,[Math.min(from,to),Math.max(from,to)]);
}

/** Cross-series composition before axis domains are established. Internal. */
export function prepareBars(
  definitions: readonly ResolvedSeries[], mode: BarLayout, gap: number, valueScale: (axis: string) => string,
  previousStacks?:StackCache,
  previousSources?:ReadonlyMap<string,ColumnarData>,
): BarPlan | undefined {
  if (mode !== 'overlay' && mode !== 'grouped' && mode !== 'stacked') throw new TypeError('Unknown bar layout');
  const groups=mode==='stacked'?stackGroups(definitions):undefined;
  const reuse=groups&&previousStacks!==undefined?planStackCache(groups,previousStacks):undefined;
  const sources=previousSources===undefined?undefined:new Map<string,ColumnarData>();
  const slots: Slot[] = [];
  const stacksByAxis = new Map<string, Map<string | undefined, Slot>>();
  const bars = new Map<string, PreparedBar>();
  const extents = new Map<string, [number, number]>();
  // Candidate-local lookup closures never become part of a committed plan.
  const prefixSeeds=new Map<Slot,(x:number)=>void>();
  for (const { series, definition, style } of definitions) {
    if (series.stack !== undefined && (mode !== 'stacked' || series.kind !== 'bar' || !isBuiltInBar(definition))) {
      throw new TypeError('Stack is only supported by built-in stacked bars');
    }
    if (mode === 'overlay' || series.kind !== 'bar') continue;
    if (!isBuiltInBar(definition)) throw new TypeError('Bar composition requires the built-in bar definition');
    const axis = valueAxisId(series), base = baseline(series);
    if (mode === 'stacked' && (valueScale(axis) !== 'linear' || base !== 0)) {
      throw new RangeError('Stacked bars require a linear value scale and zero baseline');
    }
    const key = mode === 'grouped' ? series.id : series.stack === undefined ? undefined : nonempty(series.stack);
    let axisSlots = stacksByAxis.get(axis);
    if (!axisSlots) { axisSlots = new Map(); stacksByAxis.set(axis, axisSlots); }
    let slot = axisSlots.get(key);
    if (slot) {
      if (slot.width !== style.barWidth) throw new RangeError('All bars in a stack must have the same width');
    } else {
      slot = { width: style.barWidth, offset: 0 };
      axisSlots.set(key, slot); slots.push(slot);
    }
    const data=series.data;
    if(mode==='grouped'&&data instanceof ColumnarData){
      const {duplicate,count}=composedSummary(data,previousSources?.get(series.id));
      if(duplicate)throw new RangeError(`Duplicate X in composed bar series ${series.id}`);
      sources?.set(series.id,data);
      if(count){
        const y=columnarSummary(data).y!;
        // The old segment loop used Math.min/max (including both zero signs).
        const lo=y.bounds[0]===0&&y.negativeZero?-0:y.bounds[0];
        const hi=y.bounds[1]===0&&y.positiveZero?0:y.bounds[1];
        const min=Math.min(base,lo),max=Math.max(base,hi),bounds=extents.get(axis);
        if(bounds){bounds[0]=Math.min(bounds[0],min);bounds[1]=Math.max(bounds[1],max);}
        else extents.set(axis,[min,max]);
      }
      bars.set(series.id,{kind:'grouped-columns',slot,data,baseline:base,count});
      continue;
    }
    if(data instanceof ColumnarData){
      // Only stacked columns reach here. Keep exact source row order and
      // retain just cumulative Y endpoints, not a duplicate copy of X.
      const {duplicate,count}=composedSummary(data,previousSources?.get(series.id));
      if(duplicate)throw new RangeError(`Duplicate X in composed bar series ${series.id}`);
      sources?.set(series.id,data);
      const memberPlan=reuse?.members.get(series.id);
      let member=memberPlan?.previous;
      if(!member&&memberPlan?.fifo){
        const {member:old,overlap}=memberPlan.fifo;
        const totals=slot.totals??=new StackTotals(true);
        member={id:series.id,data,lineage:old.lineage,...extendStackEndpoints(old,data,count,overlap,totals)};
      }
      if(!member){
        const endpoints=new Float64Array(count*2);
        // Empty members neither initialize totals nor require prefix replay
        // unless they start a changed suffix (whose later members may need it).
        if(!slot.totals){
          const group=groups?.get(axis)?.get(key);
          const aligned=alignedStack(group,data,count);
          // Prefix restoration deliberately keeps the existing strategy:
          // the new sorted mapping describes the complete current group.
          const ordered=!aligned&&memberPlan?.resumeRows===undefined?orderedStack(group,previousSources):undefined;
          if(ordered)slot.ordered=ordered;
          slot.totals=new StackTotals(aligned||ordered!==undefined);
        }
        const totals=slot.totals,ordered=slot.ordered,ordinals=ordered?.rows.get(data);
        if(memberPlan?.resumeRows!==undefined){
          // Every reused prefix member has already passed this candidate's
          // ordinary validation. Restore only scratch compensation state.
          const seed=restoreStackPrefix(totals,memberPlan.members.map(m=>m.data),memberPlan.resumeRows);
          if(seed)prefixSeeds.set(slot,seed);
        }
        const seed=prefixSeeds.get(slot);
        let out=0,min=Infinity,max=-Infinity;
        if(!visitSegmentedRows(data,0,data.length,(i,x,y)=>{
          if(ordered){
            const ordinal=ordinals?.[i]??INDEPENDENT_X;
            if(ordinal===INDEPENDENT_X)writeIndependent(y,endpoints,out);
            else totals.append(undefined,y,endpoints,out,ordinal);
          }else if(totals.aligned)totals.append(undefined,y,endpoints,out,i);
          else{
            seed?.(x);
            totals.append(x,y,endpoints,out);
          }
          min=Math.min(min,endpoints[out]!,endpoints[out+1]!);
          max=Math.max(max,endpoints[out]!,endpoints[out+1]!);
          out+=2;
        }))for(let i=0;i<data.length;i++){
          const y=data.yAt(i)!;
          if(y===null)continue;
          if(ordered){
            const ordinal=ordinals?.[i]??INDEPENDENT_X;
            if(ordinal===INDEPENDENT_X)writeIndependent(y,endpoints,out);
            else totals.append(undefined,y,endpoints,out,ordinal);
          }else if(totals.aligned)totals.append(undefined,y,endpoints,out,i);
          else{
            const x=data.xAt(i)!;
            seed?.(x);
            totals.append(x,y,endpoints,out);
          }
          min=Math.min(min,endpoints[out]!,endpoints[out+1]!);
          max=Math.max(max,endpoints[out]!,endpoints[out+1]!);
          out+=2;
        }
        if(out!==endpoints.length)throw new Error('Invalid stacked endpoint count');
        member={id:series.id,data,endpoints,extent:count?Object.freeze([min,max] as const):undefined,lineage:Object.freeze({})};
      }
      if(member.extent)includeExtent(extents,axis,...member.extent);
      memberPlan?.members.push(member);
      bars.set(series.id,{kind:'stacked-columns',slot,data,endpoints:member.endpoints,cacheable:memberPlan!==undefined,lineage:member.lineage});
      continue;
    }
    // Preserve mutable row preparation and validation order. These inputs
    // are not cached or re-read for geometry after the layout pass.
    const seen=new Set<number>();
    let count=0;
    for(const point of data){
      const x=point.x,y=point.y;
      if(seen.has(x))throw new RangeError(`Duplicate X in composed bar series ${series.id}`);
      seen.add(x);
      if(y!==null)count++;
    }
    const segments=new Float64Array(count*3),totals=mode==='stacked'?(slot.totals??=new StackTotals()):undefined;
    let index=0;
    for(const point of data)if(point.y!==null){
      const x=point.x,y=point.y;
      segments[index]=x;
      if(totals)totals.append(x,y,segments,index+1);
      else{segments[index+1]=base;segments[index+2]=y;}
      includeExtent(extents,axis,segments[index+1]!,segments[index+2]!);
      index+=3;
    }
    bars.set(series.id,{kind:'segments',slot,segments});
  }
  if (bars.size === 0) return undefined;
  const retained={...(reuse?{stacks:reuse.next}:{}),...(sources?.size?{composedSources:sources}:{})};
  if (extents.size === 0) return { bars, xPadding: 0, yValues: extents, ...retained };
  // Slot placement is stable across missing observations and series.
  let span = 0;
  for (const slot of slots) {
    if (span !== 0) {
      const next = span + gap;
      if (gap > 0 && next <= span) throw new RangeError('Unrepresentable bar gap');
      span = next;
    }
    slot.offset = span;
    const next = span + slot.width;
    if (!Number.isFinite(next) || next <= span) throw new RangeError('Unrepresentable bar span');
    span = next;
    // The accumulation maps are scratch storage, not retained scene state.
    slot.totals?.clear();delete slot.ordered;
  }
  const half = span / 2;
  for (const slot of slots) slot.offset -= half;
  return { bars, xPadding: half, yValues: extents, ...retained };
}

/** Shared exact composed rectangle arithmetic, including width validation.
 * Grouped and stacked bars retain their original x+offset evaluation order. */
export function writeComposedRect(coordinates:Float64Array,out:number,x:number,from:number,to:number,width:number):void {
  if(!(x+width>x))throw new RangeError('Unrepresentable bar width at projected position');
  coordinates[out]=x;
  coordinates[out+1]=Math.min(from,to);
  coordinates[out+2]=width;
  coordinates[out+3]=Math.abs(from-to);
}
function buildGroupedMark(bar:GroupedColumnBar,context:SeriesContext,select?:(row:number)=>void):Rects|undefined {
  const {data,count,baseline,slot}=bar;
  if(!count)return undefined;
  const coordinates=new Float64Array(count*4),indices=context.hitTesting&&!select?new Uint32Array(count):undefined;
  let out=0,from:number|undefined;
  if(!visitSegmentedRows(data,0,data.length,(i,rawX,y)=>{
    const x=context.x.map(rawX)+slot.offset;
    from??=context.y.map(baseline);
    const to=context.y.map(y);
    writeComposedRect(coordinates,out,x,from,to,slot.width);
    if(indices)indices[out/4]=i;
    select?.(i);
    out+=4;
  }))for(let i=0;i<data.length;i++){
    const y=data.yAt(i)!;if(y===null)continue;
    const x=context.x.map(data.xAt(i)!)+slot.offset;
    // Preserve the first actual row's x, baseline, y projection order.
    from??=context.y.map(baseline);
    const to=context.y.map(y);
    writeComposedRect(coordinates,out,x,from,to,slot.width);
    if(indices)indices[out/4]=i;
    select?.(i);
    out+=4;
  }
  return {type:'rects',coordinates,color:context.style.fill,...(indices?{pointIndices:indices}:{})};
}
export function buildMaskedGroupedBar(bar:GroupedColumnBar,context:SeriesContext):{mark:Rects;selection:RowSelection}|undefined {
  const {count,data}=bar;
  if(!count)return undefined;
  let mark:Rects|undefined;
  const selection=collectRowSelection(data.length,count,add=>{mark=buildGroupedMark(bar,context,add);});
  if(!mark||selection.count!==count)throw new Error('Invalid grouped row selection');
  return {mark,selection};
}
export function buildComposedBar(bar: PreparedBar, context: SeriesContext, series:SeriesSpec): readonly Rects[] {
  const {slot}=bar;
  if(bar.kind==='grouped-columns'){
    const mark=buildGroupedMark(bar,context);
    return mark?[mark]:[];
  }
  if(bar.kind==='stacked-columns'){
    const mark=buildStackedMark(bar,context);
    return mark?[mark]:[];
  }
  const {segments}=bar;
  if (segments.length === 0) return [];
  const coordinates = new Float64Array(segments.length / 3 * 4);
  for (let i = 0, j = 0; i < segments.length; i += 3) {
    const x = context.x.map(segments[i]!) + slot.offset;
    const from = context.y.map(segments[i + 1]!), to = context.y.map(segments[i + 2]!);
    writeComposedRect(coordinates,j,x,from,to,slot.width);
    j+=4;
  }
  return [{ type: 'rects', coordinates, color: context.style.fill, ...nonNullIndices(series,context,segments.length/3) }];
}

/** The native engine may record row membership directly while projecting,
 * without constructing a temporary per-rectangle pick mapping. Standalone
 * and ordinary explicit-mapping callers retain the original behavior. */
function buildStackedMark(bar:StackedColumnBar,context:SeriesContext,select?:(row:number)=>void):Rects|undefined {
  const {data,endpoints,slot}=bar,count=endpoints.length/2;
  if(!count)return undefined;
  const coordinates=new Float64Array(count*4),indices=context.hitTesting&&!select?new Uint32Array(count):undefined;
  let out=0,endpoint=0;
  if(!visitSegmentedRows(data,0,data.length,(i,rawX)=>{
    const x=context.x.map(rawX)+slot.offset;
    const from=context.y.map(endpoints[endpoint++]!),to=context.y.map(endpoints[endpoint++]!);
    writeComposedRect(coordinates,out,x,from,to,slot.width);
    if(indices)indices[out/4]=i;
    select?.(i);
    out+=4;
  }))for(let i=0;i<data.length;i++){
    if(data.yAt(i)===null)continue;
    const x=context.x.map(data.xAt(i)!)+slot.offset;
    const from=context.y.map(endpoints[endpoint++]!),to=context.y.map(endpoints[endpoint++]!);
    writeComposedRect(coordinates,out,x,from,to,slot.width);
    if(indices)indices[out/4]=i;
    select?.(i);
    out+=4;
  }
  return {type:'rects',coordinates,color:context.style.fill,...(indices?{pointIndices:indices}:{})};
}
export function buildMaskedStackedBar(bar:StackedColumnBar,context:SeriesContext):{mark:Rects;selection:RowSelection}|undefined {
  const count=bar.endpoints.length/2;
  if(!count)return undefined;
  let mark:Rects|undefined;
  const selection=collectRowSelection(bar.data.length,count,add=>{mark=buildStackedMark(bar,context,add);});
  if(!mark||selection.count!==count)throw new Error('Invalid stacked row selection');
  return {mark,selection};
}
