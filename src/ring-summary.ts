import {axisAccumulator,scanSummary,RUN_CACHE_LIMIT} from './data.js';
import type {ColumnarSummary} from './data.js';

// Keep metadata bounded even for very large rings and alternating-null data.
const MIN_BLOCK_SIZE=1024,MAX_BLOCKS=4096,MAX_BLOCK_RUNS=32;

/** Internal, per-ring cache of complete physical blocks. The ring owns writes. */
export class RingSummaryCache {
  readonly #blockSize:number;
  readonly #blocks:(ColumnarSummary|undefined)[];
  constructor(private readonly capacity:number){
    this.#blockSize=Math.max(MIN_BLOCK_SIZE,Math.ceil(capacity/MAX_BLOCKS));
    this.#blocks=new Array(Math.ceil(capacity/this.#blockSize));
  }
  /** Invalidate every physical block touched by a committed circular write. */
  invalidate(start:number,count:number):void {
    if(count===this.capacity){this.#blocks.fill(undefined);return;}
    const first=Math.min(count,this.capacity-start);
    this.#invalidateRange(start,start+first);
    if(first<count)this.#invalidateRange(0,count-first);
  }
  #invalidateRange(start:number,end:number):void {
    for(let i=Math.floor(start/this.#blockSize);i<Math.ceil(end/this.#blockSize);i++)this.#blocks[i]=undefined;
  }
  /** Merge summaries in logical FIFO order, not physical block order. */
  summarize(xs:Float64Array,ys:Float64Array,start:number,length:number):ColumnarSummary {
    const x=axisAccumulator(),y=axisAccumulator();
    let runs:{start:number;end:number;ascending:boolean}[]|undefined=[],offset=0,visibleCount=0;
    const readX=(i:number)=>xs[i]!;
    const readY=(i:number)=>{const v=ys[i]!;return Number.isNaN(v)?null:v;};
    const visit=(from:number,end:number):void=>{
      while(from<end){
        const block=Math.floor(from/this.#blockSize),blockStart=block*this.#blockSize;
        const blockEnd=Math.min(this.capacity,blockStart+this.#blockSize),to=Math.min(end,blockEnd);
        const full=from===blockStart&&to===blockEnd;
        let summary=full?this.#blocks[block]:undefined;
        if(summary===undefined){
          summary=scanSummary(from,to,readX,readY,MAX_BLOCK_RUNS);
          if(full)this.#blocks[block]=summary;
        }
        x.merge(summary.x);y.merge(summary.y);visibleCount+=summary.visibleCount;
        if(runs!==undefined){
          if(summary.runs===undefined)runs=undefined;
          else for(const run of summary.runs){
            const start=offset+run.start,end=offset+run.end,previous=runs[runs.length-1];
            if(previous!==undefined&&previous.end===start){
              // Adjacent runs can only meet across a block or wrap boundary.
              const before=from===0?this.capacity-1:from-1;
              previous.end=end;
              previous.ascending=previous.ascending&&run.ascending&&xs[before]!<=xs[from]!;
            }else{
              if(runs.length===RUN_CACHE_LIMIT){runs=undefined;break;}
              runs.push({start,end,ascending:run.ascending});
            }
          }
        }
        offset+=to-from;from=to;
      }
    };
    const first=Math.min(length,this.capacity-start);
    visit(start,start+first);if(first<length)visit(0,length-first);
    if(runs!==undefined)for(const run of runs)Object.freeze(run);
    return Object.freeze({x:x.finish(),y:y.finish(),runs:runs===undefined?undefined:Object.freeze(runs),visibleCount});
  }
}
