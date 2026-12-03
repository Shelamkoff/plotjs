import { baseline, isBuiltInBar, valueAxisId, nonNullIndices } from './series.js';
import type { Rects, SeriesContext, SeriesDefinition, SeriesSpec } from './series.js';
import { nonempty } from './theme.js';
import {ColumnarData} from './data.js';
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
interface PreparedBar {
  readonly slot: Slot;
  readonly segments: Float64Array; // logical x, start y, end y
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
    const seen = new Set<number>(),data=series.data;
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
    bars.set(series.id, { slot, segments });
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

export function buildComposedBar(bar: PreparedBar, context: SeriesContext, series:SeriesSpec): readonly Rects[] {
  const { segments, slot } = bar;
  if (segments.length === 0) return [];
  const coordinates = new Float64Array(segments.length / 3 * 4);
  for (let i = 0, j = 0; i < segments.length; i += 3) {
    const x = context.x.map(segments[i]!) + slot.offset;
    const from = context.y.map(segments[i + 1]!), to = context.y.map(segments[i + 2]!);
    if (!(x + slot.width > x)) throw new RangeError('Unrepresentable bar width at projected position');
    coordinates[j++] = x;
    coordinates[j++] = Math.min(from, to);
    coordinates[j++] = slot.width;
    coordinates[j++] = Math.abs(from - to);
  }
  return [{ type: 'rects', coordinates, color: context.style.fill, ...nonNullIndices(series,context,segments.length/3) }];
}
