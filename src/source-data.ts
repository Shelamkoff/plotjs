import {ColumnarData} from './data.js';
import type {SeriesData} from './data.js';
import type {DataPoint} from './series.js';
import type {ChartSpec} from './scene.js';
import type {RadialChartSpec} from './radial.js';
import {nonempty} from './theme.js';

/** Source rows, not projected or sampled marks. Indices are local to the
 * supplied immutable snapshot; visible describes item visibility only. */
export interface CartesianSourceRow {
  readonly kind:'cartesian';readonly id:string;readonly label:string;
  readonly visible:boolean;readonly index:number;readonly point:Readonly<DataPoint>;
}
export interface RadialSourceRow {
  readonly kind:'radial';readonly id:string;readonly label:string;
  readonly visible:boolean;readonly index:number;readonly value:number;
}
export type SourceRow=CartesianSourceRow|RadialSourceRow;
export interface SourceData {
  readonly coordinateSystem:'cartesian'|'radial';
  readonly length:number;
  at(index:number):SourceRow|undefined;
}
interface SeriesEntry {
  readonly id:string;readonly label:string;readonly visible:boolean;
  readonly data:ColumnarData;readonly end:number;
}
function name(id:string,label:string|undefined):string {
  const resolved=label??id;
  if(typeof resolved!=='string')throw new TypeError('Expected source label string');
  return resolved;
}
function hiddenSet(input:readonly string[]|undefined,known:ReadonlySet<string>):ReadonlySet<string> {
  const result=new Set<string>();
  if(input===undefined)return result;
  if(!Array.isArray(input))throw new TypeError('Expected hiddenIds array');
  for(const id of input){
    nonempty(id);
    if(!known.has(id))throw new RangeError('Unknown hidden item: '+id);
    if(result.has(id))throw new TypeError('Duplicate hidden item: '+id);
    result.add(id);
  }
  return result;
}
function immutableData(data:SeriesData):ColumnarData {
  if(data instanceof ColumnarData)return data;
  if(!Array.isArray(data))throw new TypeError('Expected point array or ColumnarData');
  // Own the observed scalar values, not mutable row objects or the
  // caller's array. Missing size and Y retain their distinct semantics.
  const length=data.length,x=new Float64Array(length),y=new Float64Array(length);
  let size:Float64Array|undefined;
  for(let i=0;i<length;i++){
    const row=data[i];
    if(row===null||typeof row!=='object')throw new TypeError('Expected source point record');
    const {x:px,y:py,size:ps}=row;
    if(!Number.isFinite(px)||(py!==null&&!Number.isFinite(py))||(ps!==undefined&&!Number.isFinite(ps)))throw new RangeError('Invalid source point');
    x[i]=px;y[i]=py===null?NaN:py;
    if(ps!==undefined){
      if(!size)size=new Float64Array(length).fill(NaN);
      size[i]=ps;
    }
  }
  return new ColumnarData(size?{x,y,size}:{x,y});
}
const nativeSources=new WeakSet<SourceData>();
function owned(source:SourceData):SourceData {nativeSources.add(source);return Object.freeze(source);}
function cartesian(entries:readonly SeriesEntry[],length:number):SourceData {
  return owned({coordinateSystem:'cartesian' as const,length,at(index:number):CartesianSourceRow|undefined{
    if(!Number.isSafeInteger(index)||index<0||index>=length)return undefined;
    let lo=0,hi=entries.length;
    while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(entries[mid]!.end<=index)lo=mid+1;else hi=mid;}
    const entry=entries[lo]!,local=index-(entries[lo-1]?.end??0);
    const point=entry.data.at(local)!;
    return Object.freeze({kind:'cartesian',id:entry.id,label:entry.label,visible:entry.visible,index:local,point:Object.freeze(point)});
  }});
}
function radial(rows:readonly RadialSourceRow[]):SourceData {
  return owned({coordinateSystem:'radial' as const,length:rows.length,at(index:number){
    return Number.isSafeInteger(index)&&index>=0&&index<rows.length?rows[index]:undefined;
  }});
}
/** Capture a complete explicitly published source specification. Independent
 * of renderer, hit testing, sampling, culling, and the chart's lifecycle.
 * Immutable columns are shared; ordinary rows are copied and validated. */
export function createSourceData(spec:Pick<ChartSpec,'series'|'hiddenIds'>|Pick<RadialChartSpec,'data'|'hiddenIds'>):SourceData {
  const ids=new Set<string>();
  if('series' in spec){
    if(!Array.isArray(spec.series))throw new TypeError('Expected source series array');
    const sources:Omit<SeriesEntry,'visible'|'end'>[]=[];
    for(const series of spec.series){
      const id=nonempty(series.id),label=name(id,series.label);
      if(ids.has(id))throw new TypeError('Duplicate series ID: '+id);
      ids.add(id);sources.push({id,label,data:immutableData(series.data)});
    }
    const hidden=hiddenSet(spec.hiddenIds,ids),entries:SeriesEntry[]=[];
    let length=0;
    for(const source of sources){
      length+=source.data.length;
      if(!Number.isSafeInteger(length))throw new RangeError('Source length exceeds safe ordinal capacity');
      if(source.data.length)entries.push(Object.freeze({...source,visible:!hidden.has(source.id),end:length}));
    }
    return cartesian(Object.freeze(entries),length);
  }
  if(!Array.isArray(spec.data))throw new TypeError('Expected radial source array');
  const data:{id:string;label:string;value:number}[]=[];
  for(const item of spec.data){
    const id=nonempty(item.id),label=name(id,item.label),value=item.value;
    if(ids.has(id))throw new TypeError('Duplicate radial datum ID: '+id);
    if(!Number.isFinite(value)||value<0)throw new RangeError('Invalid radial source value');
    ids.add(id);data.push({id,label,value});
  }
  const hidden=hiddenSet(spec.hiddenIds,ids);
  return radial(Object.freeze(data.map((row,index)=>Object.freeze({kind:'radial' as const,...row,index,visible:!hidden.has(row.id)}))));
}

/** Internal reader over one explicitly published source. Capture metadata
 * and the method once, preserving its receiver for structural adapters. */
export interface SourceReader {
  readonly coordinateSystem:SourceData['coordinateSystem'];
  readonly length:number;
  read(index:number):SourceRow;
}
export function openSource(data:SourceData):SourceReader {
  if(data===null||typeof data!=='object')throw new TypeError('Invalid source data');
  const {coordinateSystem,length,at}=data;
  if((coordinateSystem!=='cartesian'&&coordinateSystem!=='radial')||typeof at!=='function')throw new TypeError('Invalid source data');
  if(!Number.isSafeInteger(length)||length<0)throw new RangeError('Invalid source data length');
  const read=Function.prototype.bind.call(at,data) as SourceData['at'];
  const native=nativeSources.has(data);
  return {coordinateSystem,length,read(index){return readSourceRow(read(index),coordinateSystem,native);}};
}
/** Validate a structural adapter's actual observed values before exposing
 * them to table/CSV consumers. Native immutable sources need no duplicate
 * scalar copy or per-row validation. */
function readSourceRow(row:SourceRow|undefined,kind:SourceData['coordinateSystem'],native:boolean):SourceRow {
  if(!row)throw new TypeError('Invalid source row');
  const observedKind=row.kind;
  if(observedKind!==kind)throw new TypeError('Invalid source row');
  if(native)return row;
  const {id,label,visible,index}=row;
  nonempty(id);
  if(typeof label!=='string'||typeof visible!=='boolean'||!Number.isSafeInteger(index)||index<0||index>=Number.MAX_SAFE_INTEGER)throw new TypeError('Invalid source row metadata');
  if(observedKind==='cartesian'){
    const {x,y,size}=row.point;
    if(!Number.isFinite(x)||(y!==null&&!Number.isFinite(y))||(size!==undefined&&!Number.isFinite(size)))throw new RangeError('Invalid source point');
    return {kind:'cartesian',id,label,visible,index,point:size===undefined?{x,y}:{x,y,size}};
  }
  const value=row.value;
  if(!Number.isFinite(value)||value<0)throw new RangeError('Invalid radial source value');
  return {kind:'radial',id,label,visible,index,value};
}
export interface SourceCsvOptions {
  /** Text cells that could be interpreted as spreadsheet formulas are
   * prefixed with an apostrophe by default. Raw mode preserves text exactly. */
  readonly formulaProtection?:boolean;
  /** Number of complete data records in a yielded chunk (1..4096). */
  readonly rowsPerChunk?:number;
}
function numeric(value:number|null|undefined):string {
  return value===null||value===undefined?'':Object.is(value,-0)?'-0':String(value);
}
function csvText(value:string,protect:boolean):string {
  // Include leading whitespace/control characters and fullwidth variants.
  // This is a conservative mitigation, not a universal spreadsheet sandbox.
  if(protect&&(/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(value)||/^[\t\r\n]/.test(value)))value="'"+value;
  return '"'+value.replaceAll('"','""')+'"';
}
/** Lazy RFC-style comma-separated records, CRLF terminated. The header
 * is one chunk, then bounded groups of rows. No BOM or platform I/O. */
export function sourceCsv(data:SourceData,options:SourceCsvOptions={}):IterableIterator<string> {
  const protect=options.formulaProtection===undefined?true:options.formulaProtection;
  const rows=options.rowsPerChunk===undefined?256:options.rowsPerChunk;
  if(typeof protect!=='boolean')throw new TypeError('Invalid CSV formula protection');
  if(!Number.isInteger(rows)||rows<1||rows>4096)throw new RangeError('Invalid CSV chunk row count');
  return csvRecords(openSource(data),protect,rows);
}
function* csvRecords(source:SourceReader,protect:boolean,rows:number):IterableIterator<string> {
  const {coordinateSystem:kind,length}=source;
  yield kind==='cartesian'?'series_id,series_label,visible,source_index,x,y,size\r\n':'datum_id,datum_label,visible,source_index,value\r\n';
  let chunk:string[]=[];
  for(let i=0;i<length;i++){
    const row=source.read(i);
    const prefix=csvText(row.id,protect)+','+csvText(row.label,protect)+','+String(row.visible)+','+row.index+',';
    chunk.push(prefix+(row.kind==='cartesian'?[numeric(row.point.x),numeric(row.point.y),numeric(row.point.size)].join(','):numeric(row.value))+'\r\n');
    if(chunk.length===rows){yield chunk.join('');chunk=[];}
  }
  if(chunk.length)yield chunk.join('');
}
