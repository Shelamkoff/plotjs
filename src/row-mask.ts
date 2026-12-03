// Internal immutable rank/select bitmap for monotonically ordered source rows.
// One bit per source row plus one uint32 prefix per 256 rows. No history links.
const WORDS_PER_BLOCK=8;
function popcount(value:number):number {
  let v=value-((value>>>1)&0x55555555);
  v=(v&0x33333333)+((v>>>2)&0x33333333);
  return Math.imul((v+(v>>>4))&0x0f0f0f0f,0x01010101)>>>24;
}
function lengthCheck(length:number):void {
  if(!Number.isInteger(length)||length<0||length>0xffffffff)throw new RangeError('Invalid row mask length');
}
export class RowMask {
  readonly #words:Uint32Array;
  readonly #prefix:Uint32Array;
  readonly count:number;
  readonly sourceLength:number;
  #lastOrdinal=-1;
  #lastRow=-1;
  private constructor(length:number,words:Uint32Array){
    this.sourceLength=length;this.#words=words;
    const prefix=new Uint32Array(Math.ceil(words.length/WORDS_PER_BLOCK)+1);
    let count=0;
    for(let i=0;i<words.length;i++){
      if(i%WORDS_PER_BLOCK===0)prefix[i/WORDS_PER_BLOCK]=count;
      count+=popcount(words[i]!);
    }
    prefix[prefix.length-1]=count;
    this.#prefix=prefix;this.count=count;
  }
  /** Storage size excludes the fixed object header. */
  get byteLength():number{return this.#words.byteLength+this.#prefix.byteLength;}
  static fromRows(length:number,rows:Uint32Array,validate?:(row:number)=>void):RowMask {
    lengthCheck(length);
    const words=new Uint32Array(Math.ceil(length/32));
    let prior=-1;
    for(let i=0;i<rows.length;i++){
      const row=rows[i]!;
      if(row<=prior||row>=length)throw new RangeError('Invalid ordered row mapping');
      validate?.(row);prior=row;
      const word=Math.floor(row/32);words[word]=words[word]!|(1<<(row%32));
    }
    return new RowMask(length,words);
  }
  /** Number of selected rows strictly before row. */
  rank(row:number):number {
    if(!Number.isInteger(row)||row<0||row>this.sourceLength)throw new RangeError('Invalid row rank');
    if(row===this.sourceLength)return this.count;
    const word=Math.floor(row/32),block=Math.floor(word/WORDS_PER_BLOCK),bit=row%32;
    let count=this.#prefix[block]!;
    for(let i=block*WORDS_PER_BLOCK;i<word;i++)count+=popcount(this.#words[i]!);
    if(bit)count+=popcount(this.#words[word]!&(0xffffffff>>>(32-bit)));
    return count;
  }
  /** Exact select. Sequential materialization uses a next-set-bit cursor. */
  rowAt(ordinal:number):number {
    if(!Number.isInteger(ordinal)||ordinal<0||ordinal>=this.count)throw new RangeError('Invalid row ordinal');
    if(ordinal===this.#lastOrdinal)return this.#lastRow;
    let word:number,mask:number,skip=0;
    if(this.#lastOrdinal>=0&&ordinal===this.#lastOrdinal+1){
      const start=this.#lastRow+1;
      word=Math.floor(start/32);
      mask=this.#words[word]!&(-1<<(start%32));
      while(mask===0)mask=this.#words[++word]!;
    }else{
      let lo=0,hi=this.#prefix.length-1;
      while(lo+1<hi){
        const mid=lo+Math.floor((hi-lo)/2);
        if(this.#prefix[mid]!<=ordinal)lo=mid;else hi=mid;
      }
      word=lo*WORDS_PER_BLOCK;skip=ordinal-this.#prefix[lo]!;
      mask=this.#words[word]!;
      for(let n=popcount(mask);skip>=n;n=popcount(mask)){
        skip-=n;mask=this.#words[++word]!;
      }
      while(skip-->0)mask&=mask-1;
    }
    const row=word*32+31-Math.clz32(mask&-mask);
    this.#lastOrdinal=ordinal;this.#lastRow=row;return row;
  }
  /** Shift the retained logical suffix, then mark the new tail. No old
   * bitmap/view/reference is retained by the result. */
  advance(offset:number,retained:number,length:number,visible:(row:number)=>boolean):RowMask {
    lengthCheck(length);
    if(!Number.isInteger(offset)||!Number.isInteger(retained)||offset<0||retained<0||offset+retained!==this.sourceLength||retained>length)throw new RangeError('Invalid row mask overlap');
    const words=new Uint32Array(Math.ceil(length/32)),whole=Math.floor(offset/32),shift=offset%32;
    const count=Math.ceil(retained/32);
    for(let i=0;i<count;i++){
      const low=this.#words[whole+i]??0;
      words[i]=shift===0?low:(low>>>shift)|((this.#words[whole+i+1]??0)<<(32-shift));
    }
    if(retained%32)words[count-1]=words[count-1]!&(0xffffffff>>>(32-retained%32));
    for(let row=retained;row<length;row++)if(visible(row)){
      const word=Math.floor(row/32);words[word]=words[word]!|(1<<(row%32));
    }
    return new RowMask(length,words);
  }
}
