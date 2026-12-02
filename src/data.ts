import type {DataPoint} from './series.js';

export interface NumericColumns {
  readonly x:Float64Array;
  /** NaN represents a missing Y (null in row form). */
  readonly y:Float64Array;
  /** NaN represents an absent optional size. */
  readonly size?:Float64Array;
}

/** Owned, read-only binary64 columns. Does not expose the backing buffers. */
export class ColumnarData implements Iterable<DataPoint> {
  readonly #x:Float64Array;
  readonly #y:Float64Array;
  readonly #size:Float64Array|undefined;
  constructor(columns:NumericColumns){
    if(new.target!==ColumnarData)throw new TypeError('ColumnarData does not support subclassing');
    const {x,y,size}=columns;
    if(!(x instanceof Float64Array)||!(y instanceof Float64Array)||(size!==undefined&&!(size instanceof Float64Array)))throw new TypeError('Expected Float64Array columns');
    if(x.length>0xffffffff)throw new RangeError('Column length exceeds source index capacity');
    if(x.length!==y.length||(size!==undefined&&size.length!==x.length))throw new RangeError('Column lengths must match');
    this.#x=new Float64Array(x);this.#y=new Float64Array(y);this.#size=size===undefined?undefined:new Float64Array(size);
    if(this.#x.length!==this.#y.length||(this.#size!==undefined&&this.#size.length!==this.#x.length))throw new RangeError('Column lengths must match');
    for(let i=0;i<this.#x.length;i++){
      if(!Number.isFinite(this.#x[i]!)||!finiteOrMissing(this.#y[i]!)||(this.#size!==undefined&&!finiteOrMissing(this.#size[i]!)))throw new RangeError('Invalid numeric column value');
    }
    Object.freeze(this);
  }
  get length():number{return this.#x.length;}
  xAt(index:number):number|undefined{return Number.isInteger(index)?this.#x[index]:undefined;}
  yAt(index:number):number|null|undefined{
    const value=Number.isInteger(index)?this.#y[index]:undefined;return Number.isNaN(value)?null:value;
  }
  sizeAt(index:number):number|undefined{
    const value=Number.isInteger(index)?this.#size?.[index]:undefined;return Number.isNaN(value)?undefined:value;
  }
  at(index:number):DataPoint|undefined{
    const x=this.xAt(index);if(x===undefined)return undefined;
    const y=this.yAt(index)!,size=this.sizeAt(index);
    return size===undefined?{x,y}:{x,y,size};
  }
  *[Symbol.iterator]():Iterator<DataPoint>{for(let i=0;i<this.length;i++)yield this.at(i)!;}
}
function finiteOrMissing(n:number):boolean{return Number.isFinite(n)||Number.isNaN(n);}
export type SeriesData=readonly DataPoint[]|ColumnarData;
export function pointAt(data:SeriesData,index:number):DataPoint|undefined {
  if(!Number.isInteger(index)||index<0||index>=data.length)return undefined;
  return data instanceof ColumnarData?data.at(index):data[index];
}
/** Internal scalar access for validated, in-bounds rows. */
export function xAt(data:SeriesData,index:number):number{return data instanceof ColumnarData?data.xAt(index)!:data[index]!.x;}
export function yAt(data:SeriesData,index:number):number|null{return data instanceof ColumnarData?data.yAt(index)!:data[index]!.y;}
export function hasY(data:SeriesData):boolean {
  for(let i=0;i<data.length;i++)if(yAt(data,i)!==null)return true;
  return false;
}
