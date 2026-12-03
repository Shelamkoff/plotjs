// Scratch storage for one composed stack. Map keys use SameValueZero, as
// before. Numeric lanes preserve the original Kahan operations exactly.
const PAGE_ROWS=1024,LANES=4;
export class StackTotals {
  readonly #indices:Map<number,number>|undefined;
  readonly #pages:Float64Array[]=[];
  constructor(readonly aligned=false){this.#indices=aligned?undefined:new Map();}
  /** Write cumulative signed endpoints directly into the caller's owned
   * segment buffer; avoid one accumulator object and result tuple per X. */
  append(x:number|undefined,value:number,out:Float64Array,offset:number,ordinal?:number):void {
    let index:number;
    if(this.aligned){
      if(ordinal===undefined||!Number.isSafeInteger(ordinal)||ordinal<0)throw new Error('Missing aligned stack ordinal');
      index=ordinal;
    }else{
      if(x===undefined)throw new Error('Missing stack X key');
      const indices=this.#indices!;
      const existing=indices.get(x);
      if(existing===undefined){
        // A zero adds nothing to either lane (including its correction).
        if(value===0){out[offset]=0;out[offset+1]=0;return;}
        index=indices.size;indices.set(x,index);
      }else index=existing;
    }
    const pageIndex=Math.floor(index/PAGE_ROWS),row=index%PAGE_ROWS;
    let page=this.#pages[pageIndex];
    if(value===0&&(page===undefined||row*LANES>=page.length)){
      out[offset]=0;out[offset+1]=0;return;
    }
    if(page===undefined){
      // Avoid a full page per tiny stack; only the initial page can grow.
      page=new Float64Array((pageIndex===0?16:PAGE_ROWS)*LANES);
      this.#pages[pageIndex]=page;
    }
    if(row*LANES>=page.length){
      const expanded=new Float64Array(Math.min(PAGE_ROWS*LANES,Math.max((row+1)*LANES,page.length*2)));
      expanded.set(page);page=expanded;this.#pages[pageIndex]=page;
    }
    const negative=value<0,lane=row*LANES+(negative?2:0);
    const previous=page[lane]!;
    if(value===0){out[offset]=previous;out[offset+1]=previous;return;}
    const adjusted=Math.abs(value)-page[lane+1]!;
    const next=previous+adjusted;
    if(!Number.isFinite(next))throw new RangeError('Stack total must be finite (overflow)');
    const error=(next-previous)-adjusted;
    page[lane]=next;page[lane+1]=error;
    out[offset]=negative?(previous===0?0:-previous):previous;
    out[offset+1]=negative?(next===0?0:-next):next;
  }
  clear():void {
    this.#indices?.clear();this.#pages.length=0;
  }
}
