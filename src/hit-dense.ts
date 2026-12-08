// A small, lazy point-only refinement of a heavily queried grid cell.
// IDs remain absolute uint32 ordinals. No source or coordinate array is
// retained by the tree; leaf visits use the existing distance kernel.
export const DENSE_POINT_MIN=4096,DENSE_POINT_MAX=262144;
const MAX_CELLS=4,LEAF_SIZE=32,MAX_DEPTH=24;
const MIN_NORMAL=2**-1022;
interface PointReader {geometryAt(index:number):{readonly kind:string;readonly x:number;readonly y:number}}
interface Node {
  readonly minX:number;readonly minY:number;readonly maxX:number;readonly maxY:number;
  readonly start:number;readonly end:number;
  left?:Node;right?:Node;
}
export interface DensePointCell {
  visit(x:number,y:number,nearest:number,pad:(distance:number)=>number,consider:(ordinal:number)=>number):void;
}
/** An immutable tree over one bucket, built from its actual point bounds. */
export function buildDensePointCell(bucket:ArrayLike<number>,start:number,end:number,base:number,targets:PointReader):DensePointCell|undefined {
  const count=end-start;
  if(count<DENSE_POINT_MIN||count>DENSE_POINT_MAX)return undefined;
  if(targets.geometryAt(bucket[start]!-base).kind!=='point'||targets.geometryAt(bucket[end-1]!-base).kind!=='point')return undefined;
  const ids=new Uint32Array(count),xs=new Float64Array(count),ys=new Float64Array(count);
  for(let i=0;i<count;i++){
    const id=bucket[start+i]!,g=targets.geometryAt(id-base);
    if(g.kind!=='point'||!Number.isFinite(g.x)||!Number.isFinite(g.y))return undefined;
    ids[i]=id;xs[i]=g.x;ys[i]=g.y;
  }
  let remaining=4*Math.ceil(count/LEAF_SIZE);
  function build(from:number,to:number,depth:number):Node {
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(let i=from;i<to;i++){
      const x=xs[i]!,y=ys[i]!;
      if(x<minX)minX=x;if(x>maxX)maxX=x;
      if(y<minY)minY=y;if(y>maxY)maxY=y;
    }
    const node:Node={minX,minY,maxX,maxY,start:from,end:to};
    if(to-from<=LEAF_SIZE||depth>=MAX_DEPTH||remaining<2||(minX===maxX&&minY===maxY))return node;
    const byX=maxX-minX>=maxY-minY,lo=byX?minX:minY,hi=byX?maxX:maxY,span=hi-lo;
    let pivot=Number.isFinite(span)?lo+span/2:lo/2+hi/2;
    if(pivot<=lo)pivot=hi;
    const axis=byX?xs:ys;
    let i=from,j=to-1;
    while(i<=j){
      if(axis[i]!<pivot){i++;continue;}
      if(axis[j]!>=pivot){j--;continue;}
      const id=ids[i]!,x=xs[i]!,y=ys[i]!;
      ids[i]=ids[j]!;xs[i]=xs[j]!;ys[i]=ys[j]!;
      ids[j]=id;xs[j]=x;ys[j]=y;i++;j--;
    }
    if(i===from||i===to)return node;
    remaining-=2;
    node.left=build(from,i,depth+1);node.right=build(i,to,depth+1);
    return node;
  }
  const root=build(0,count,0);
  // A uniform bucket needs no second index. The ordinary duplicate and
  // reverse-scan paths already handle it without retaining another array.
  if(!root.left)return undefined;
  return densePointQuery(ids,root);
}
/** Keep construction scratch outside the published query closure. */
function densePointQuery(ids:Uint32Array,root:Node):DensePointCell {
  return {visit(x,y,nearest,pad,consider){
    function bound(node:Node):number {
      const dx=x<node.minX?node.minX-x:x>node.maxX?x-node.maxX:0;
      const dy=y<node.minY?node.minY-y:y>node.maxY?y-node.maxY:0;
      return Math.hypot(dx,dy);
    }
    function walk(node:Node,gap:number):void {
      // Coordinate differences are monotone. The existing conservative
      // padded query bound covers norm rounding; avoid pruning on
      // subnormal or overflowing lower bounds, and preserve equality.
      if(gap>=MIN_NORMAL&&Number.isFinite(gap)&&gap>pad(nearest))return;
      if(node.left&&node.right){
        const a=bound(node.left),b=bound(node.right);
        if(a<=b){walk(node.left,a);walk(node.right,b);}
        else{walk(node.right,b);walk(node.left,a);}
      }else for(let i=node.start;i<node.end;i++)nearest=consider(ids[i]!);
    }
    walk(root,bound(root));
  }};
}
/** Per-index cache: after two costly scans, attempt one bounded refinement.
 * No tree or attempt metadata is carried into a different FIFO index. */
export class DensePointCells {
  readonly #entries=new Map<number,1|null|DensePointCell>();
  #points=0;
  get(id:number):DensePointCell|undefined {
    const entry=this.#entries.get(id);
    return entry===1||entry===null?undefined:entry;
  }
  record(id:number,bucket:ArrayLike<number>,start:number,end:number,base:number,targets:PointReader):void {
    const count=end-start;
    if(count<DENSE_POINT_MIN||count>DENSE_POINT_MAX)return;
    const entry=this.#entries.get(id);
    if(entry===undefined){if(this.#entries.size<MAX_CELLS)this.#entries.set(id,1);return;}
    if(entry!==1)return;
    const cell=this.#points+count<=DENSE_POINT_MAX?buildDensePointCell(bucket,start,end,base,targets):undefined;
    if(cell)this.#points+=count;
    this.#entries.set(id,cell??null);
  }
}
