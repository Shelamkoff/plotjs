import type {NumericColumns} from './data.js';

type Columns=Required<NumericColumns>;
const MIN_SHIFT=10,MAX_BLOCKS=4096;
/** A directory contains only immutable copies, never the mutable ring or
 * its cache. Physical addressing preserves order across arbitrary wraps. */
export interface SegmentedColumns {
  readonly capacity:number;
  readonly start:number;
  readonly length:number;
  readonly shift:number;
  readonly mask:number;
  readonly blocks:readonly Columns[];
}
function physical(source:SegmentedColumns,index:number):number {
  const pos=source.start+index;
  return pos>=source.capacity?pos-source.capacity:pos;
}
// Specialize the column load, rather than sharing a polymorphic dynamic
// property access between all three scalar methods.
export function segmentedX(source:SegmentedColumns,index:number):number|undefined {
  if(index<0||index>=source.length)return undefined;
  const pos=physical(source,index);
  return source.blocks[pos>>>source.shift]!.x[pos&source.mask];
}
export function segmentedY(source:SegmentedColumns,index:number):number|undefined {
  if(index<0||index>=source.length)return undefined;
  const pos=physical(source,index);
  return source.blocks[pos>>>source.shift]!.y[pos&source.mask];
}
export function segmentedSize(source:SegmentedColumns,index:number):number|undefined {
  if(index<0||index>=source.length)return undefined;
  const pos=physical(source,index);
  return source.blocks[pos>>>source.shift]!.size[pos&source.mask];
}
/** Scalar visitor over an already validated half-open logical interval.
 * Missing Y rows are skipped; raw NaN size represents an absent size.
 * Returning false stops at the current row. The arrays never escape. */
export type VisibleRowVisitor=(index:number,x:number,y:number,size:number)=>void|boolean;
export function visitSegmentedVisible(source:SegmentedColumns,start:number,end:number,visit:VisibleRowVisitor):void {
  const {capacity,shift,mask,blocks}=source;
  let index=start,pos=physical(source,start);
  while(index<end){
    const block=blocks[pos>>>shift]!,from=pos&mask;
    const {x,y,size}=block,count=Math.min(end-index,y.length-from);
    if(count<=0)throw new Error('Invalid segmented row extent');
    for(let i=from,limit=from+count;i<limit;i++,index++){
      const value=y[i]!;
      if(!Number.isNaN(value)&&visit(index,x[i]!,value,size[i]!)===false)return;
    }
    pos+=count;
    if(pos===capacity)pos=0;
  }
}
/** Iterate all X values, including missing Y rows. Used by composed
 * uniqueness validation, not visible geometry traversal. */
export function visitSegmentedX(source:SegmentedColumns,start:number,end:number,visit:(index:number,x:number)=>void|boolean):void {
  const {capacity,shift,mask,blocks}=source;
  let index=start,pos=physical(source,start);
  while(index<end){
    const block=blocks[pos>>>shift]!,from=pos&mask;
    const x=block.x,count=Math.min(end-index,x.length-from);
    if(count<=0)throw new Error('Invalid segmented X extent');
    for(let i=from,limit=from+count;i<limit;i++,index++){
      if(visit(index,x[i]!)===false)return;
    }
    pos+=count;
    pos=pos===capacity?0:pos;
  }
}
/** Enumerate nonmissing row ordinals without reading X or size. The
 * logical interval is validated by the owning columnar facade. */
export function visitSegmentedVisibleIndices(source:SegmentedColumns,start:number,end:number,visit:(index:number)=>void|boolean):void {
  const {capacity,shift,mask,blocks}=source;
  let index=start,pos=physical(source,start);
  while(index<end){
    const y=blocks[pos>>>shift]!.y,from=pos&mask,n=Math.min(end-index,y.length-from);
    if(n<=0)throw new Error('Invalid segmented index extent');
    for(let i=from,limit=from+n;i<limit;i++,index++){
      if(!Number.isNaN(y[i]!)&&visit(index)===false)return;
    }
    pos=pos+n===capacity?0:pos+n;
  }
}
/** Count an already validated half-open logical interval by scanning
 * only the immutable Y column, with no row objects or callback. */
export function countSegmentedVisibleRange(source:SegmentedColumns,start:number,end:number):number {
  const {capacity,shift,mask,blocks}=source;
  let index=start,pos=physical(source,start),count=0;
  while(index<end){
    const y=blocks[pos>>>shift]!.y,from=pos&mask,n=Math.min(end-index,y.length-from);
    if(n<=0)throw new Error('Invalid segmented count extent');
    for(let i=from,limit=from+n;i<limit;i++)if(!Number.isNaN(y[i]!))count++;
    index+=n;pos+=n;
    if(pos===capacity)pos=0;
  }
  return count;
}
/** Enumerate non-null ranges directly over immutable physical blocks.
 * A run may continue across a block or circular boundary. Match the
 * scalar fallback's validation and callback order, without exposing arrays
 * or retaining per-run records. */
export function visitSegmentedRunRanges(source:SegmentedColumns,requireAscending:boolean,visit:(start:number,end:number,ascending?:boolean)=>void):void {
  const {capacity,shift,mask,blocks,length}=source;
  const ascending=requireAscending?true:undefined;
  let index=0,pos=source.start,start=-1,previous=0;
  while(index<length){
    const block=blocks[pos>>>shift]!,from=pos&mask;
    const {x,y}=block,count=Math.min(length-index,y.length-from);
    if(count<=0)throw new Error('Invalid segmented run extent');
    for(let i=from,limit=from+count;i<limit;i++,index++){
      if(Number.isNaN(y[i]!)){
        if(start>=0){visit(start,index,ascending);start=-1;}
        continue;
      }
      if(start<0)start=index;
      else if(requireAscending&&x[i]!<previous)throw new RangeError('Area requires nondecreasing X order within a segment');
      if(requireAscending)previous=x[i]!;
    }
    pos+=count;
    if(pos===capacity)pos=0;
  }
  if(start>=0)visit(start,length,ascending);
}
/** One directory lookup for a complete row rather than three independent
 * scalar addresses. No internal array or row alias escapes. */
export function segmentedPoint(source:SegmentedColumns,index:number):{x:number;y:number|null;size?:number}|undefined {
  if(index<0||index>=source.length)return undefined;
  const pos=physical(source,index),block=source.blocks[pos>>>source.shift]!,offset=pos&source.mask;
  const x=block.x[offset]!,rawY=block.y[offset]!,size=block.size[offset]!;
  const y=Number.isNaN(rawY)?null:rawY;
  return Number.isNaN(size)?{x,y}:{x,y,size};
}
/** The ring owns all writes to the mutable columns. Cache entries are
 * invalidated only after a successful write. Published directories are
 * independent arrays and never refer back to this mutable cache. */
export class RingSegmentCache {
  readonly #shift:number;
  readonly #size:number;
  readonly #blocks:(Columns|undefined)[];
  constructor(private readonly capacity:number){
    this.#shift=Math.max(MIN_SHIFT,Math.ceil(Math.log2(capacity/MAX_BLOCKS)));
    this.#size=2**this.#shift;
    this.#blocks=new Array(Math.ceil(capacity/this.#size));
  }
  clear():void {this.#blocks.fill(undefined);}
  invalidate(start:number,count:number):void {
    if(count===this.capacity){this.clear();return;}
    const first=Math.min(count,this.capacity-start);
    this.#invalidateRange(start,start+first);
    if(first<count)this.#invalidateRange(0,count-first);
  }
  #invalidateRange(start:number,end:number):void {
    for(let i=Math.floor(start/this.#size);i<Math.ceil(end/this.#size);i++)this.#blocks[i]=undefined;
  }
  publish(columns:Columns,start:number,length:number):SegmentedColumns {
    // An unfilled ring starts at zero; a full ring may start anywhere.
    if(!Number.isSafeInteger(start)||start<0||start>=this.capacity||
       !Number.isSafeInteger(length)||length<0||length>this.capacity||
       (length<this.capacity&&start!==0))throw new RangeError('Invalid segmented ring window');
    const blocks:Columns[]=[],count=Math.ceil(length/this.#size);
    for(let i=0;i<count;i++){
      const from=i*this.#size,to=Math.min(length,from+this.#size);
      let block=this.#blocks[i];
      if(!block||block.x.length!==to-from){
        block=Object.freeze({
          x:new Float64Array(columns.x.subarray(from,to)),
          y:new Float64Array(columns.y.subarray(from,to)),
          size:new Float64Array(columns.size.subarray(from,to))
        });
        this.#blocks[i]=block;
      }
      blocks.push(block);
    }
    return Object.freeze({capacity:this.capacity,start,length,shift:this.#shift,mask:this.#size-1,blocks:Object.freeze(blocks)});
  }
}
/** Copy a branded segmented source directly to private ring columns.
 * Prepare every bounded view before the first destination write. At
 * most the current block count plus wrap boundaries is represented. */
export function copySegmentedSuffixInto(source:SegmentedColumns,target:Columns,next:number,kept:number):void {
  const capacity=target.x.length,parts:{columns:Columns;offset:number}[]=[];
  let index=source.length-kept,offset=next,remaining=kept;
  while(remaining>0){
    const pos=physical(source,index),block=source.blocks[pos>>>source.shift]!,from=pos&source.mask;
    const count=Math.min(remaining,block.x.length-from,capacity-offset);
    if(count<=0)throw new Error('Invalid segmented source extent');
    parts.push({columns:{x:block.x.subarray(from,from+count),y:block.y.subarray(from,from+count),size:block.size.subarray(from,from+count)},offset});
    remaining-=count;index+=count;offset+=count;
    if(offset===capacity)offset=0;
  }
  for(const part of parts){
    target.x.set(part.columns.x,part.offset);target.y.set(part.columns.y,part.offset);target.size.set(part.columns.size,part.offset);
  }
}
