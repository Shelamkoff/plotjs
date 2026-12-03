import { baseline, isBuiltInBar, valueAxisId, nonNullIndices } from './series.js';
import type { Rects, SeriesContext, SeriesDefinition, SeriesSpec } from './series.js';
import { nonempty } from './theme.js';
import {ColumnarData,columnarSummary,countNonNull} from './data.js';
import type { ResolvedStyle } from './theme.js';

export type BarLayout = 'overlay' | 'grouped' | 'stacked';
interface ResolvedSeries {
  readonly series: SeriesSpec;
  readonly definition: SeriesDefinition;
  readonly style: ResolvedStyle;
}
interface Accumulator {
  positive: number;
  positiveError: number;
  negative: number;
  negativeError: number;
}
interface Slot {
  readonly width: number;
  offset: number;
  readonly totals: Map<number, Accumulator>;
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
type PreparedBar=SegmentBar|GroupedColumnBar;

// Only immutable sources qualify. Retain one flag/count per source, not a
// Set of every X. Strict monotone columns require no uniqueness allocation.
interface GroupedSummary {readonly duplicate:boolean;readonly count:number}
const groupedSummaries=new WeakMap<ColumnarData,GroupedSummary>();
function groupedSummary(data:ColumnarData):GroupedSummary {
  const cached=groupedSummaries.get(data);if(cached)return cached;
  let increasing=true,decreasing=true,duplicate=false;
  if(data.length>1){
    let previous=data.xAt(0)!;
    for(let i=1;i<data.length;i++){
      const x=data.xAt(i)!;
      if(x===previous){duplicate=true;break;}
      if(x<previous)increasing=false;else decreasing=false;
      if(!increasing&&!decreasing)break;
      previous=x;
    }
  }
  if(!duplicate&&!increasing&&!decreasing){
    const seen=new Set<number>();
    for(let i=0;i<data.length;i++){
      const x=data.xAt(i)!;
      if(seen.has(x)){duplicate=true;break;}
      seen.add(x);
    }
  }
  const summary=Object.freeze({duplicate,count:duplicate?0:countNonNull(data)});
  groupedSummaries.set(data,summary);return summary;
}
interface BarPlan {
  readonly bars: ReadonlyMap<string, PreparedBar>;
  readonly xPadding: number;
  readonly yValues: ReadonlyMap<string, readonly number[]>;
}

// Kahan accumulation on nonnegative magnitudes, independently by sign.
// A finite input whose cumulative binary64 sum overflows is rejected.
function accumulate(total: Accumulator, value: number): readonly [number, number] {
  const negative = value < 0;
  const previous = negative ? total.negative : total.positive;
  if (value === 0) return [previous, previous];
  const adjusted = Math.abs(value) - (negative ? total.negativeError : total.positiveError);
  const next = previous + adjusted;
  if (!Number.isFinite(next)) throw new RangeError('Stack total must be finite (overflow)');
  const error = (next - previous) - adjusted;
  if (negative) {
    total.negative = next; total.negativeError = error;
    return [previous === 0 ? 0 : -previous, next === 0 ? 0 : -next];
  }
  total.positive = next; total.positiveError = error;
  return [previous, next];
}

/** Cross-series composition before axis domains are established. Internal. */
export function prepareBars(
  definitions: readonly ResolvedSeries[], mode: BarLayout, gap: number, valueScale: (axis: string) => string,
): BarPlan | undefined {
  if (mode !== 'overlay' && mode !== 'grouped' && mode !== 'stacked') throw new TypeError('Unknown bar layout');
  const slots: Slot[] = [];
  const stacksByAxis = new Map<string, Map<string | undefined, Slot>>();
  const bars = new Map<string, PreparedBar>();
  const extents = new Map<string, [number, number]>();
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
      slot = { width: style.barWidth, offset: 0, totals: new Map() };
      axisSlots.set(key, slot); slots.push(slot);
    }
    const data=series.data;
    if(mode==='grouped'&&data instanceof ColumnarData){
      const {duplicate,count}=groupedSummary(data);
      if(duplicate)throw new RangeError(`Duplicate X in composed bar series ${series.id}`);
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
    const seen = new Set<number>();
    let count = 0;
    function check(x:number,y:number|null):void {
      if (seen.has(x)) throw new RangeError(`Duplicate X in composed bar series ${series.id}`);
      seen.add(x);
      if (y !== null) count++;
    }
    if(data instanceof ColumnarData){
      for(let i=0;i<data.length;i++)check(data.xAt(i)!,data.yAt(i)!);
    }else for(const point of data)check(point.x,point.y);
    const segments = new Float64Array(count * 3);
    let index = 0;
    const totals=slot.totals;
    function append(x:number,y:number):void {
      let from = base, to = y;
      if (mode === 'stacked') {
        let total = totals.get(x);
        if (!total) {
          total = { positive: 0, positiveError: 0, negative: 0, negativeError: 0 };
          totals.set(x, total);
        }
        [from, to] = accumulate(total, y);
      }
      segments[index++] = x; segments[index++] = from; segments[index++] = to;
      const bounds = extents.get(axis);
      if (bounds) { bounds[0] = Math.min(bounds[0], from, to); bounds[1] = Math.max(bounds[1], from, to); }
      else extents.set(axis, [Math.min(from, to), Math.max(from, to)]);
    }
    if(data instanceof ColumnarData){
      for(let i=0;i<data.length;i++){
        const y=data.yAt(i)!;
        if(y!==null)append(data.xAt(i)!,y);
      }
    }else for(const point of data)if(point.y!==null)append(point.x,point.y);
    bars.set(series.id, { kind:'segments',slot,segments });
  }
  if (bars.size === 0) return undefined;
  if (extents.size === 0) return { bars, xPadding: 0, yValues: extents };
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
    slot.totals.clear();
  }
  const half = span / 2;
  for (const slot of slots) slot.offset -= half;
  return { bars, xPadding: half, yValues: extents };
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
export function buildComposedBar(bar: PreparedBar, context: SeriesContext, series:SeriesSpec): readonly Rects[] {
  const {slot}=bar;
  if(bar.kind==='grouped-columns'){
    const {data,count,baseline}=bar;
    if(!count)return [];
    const coordinates=new Float64Array(count*4),indices=context.hitTesting?new Uint32Array(count):undefined;
    let out=0,from:number|undefined;
    for(let i=0;i<data.length;i++){
      const y=data.yAt(i)!;if(y===null)continue;
      const x=context.x.map(data.xAt(i)!)+slot.offset;
      // Preserve the first actual row's x, baseline, y projection order.
      from??=context.y.map(baseline);
      const to=context.y.map(y);
      writeComposedRect(coordinates,out,x,from,to,slot.width);
      if(indices)indices[out/4]=i;
      out+=4;
    }
    return [{type:'rects',coordinates,color:context.style.fill,...(indices?{pointIndices:indices}:{})}];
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
