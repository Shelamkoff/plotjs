import {sumResidual} from './affine-fallback.js';
import type {HitGeometry} from './hit.js';

// A lazy refinement of a heavily queried grid cell. IDs remain absolute
// uint32 ordinals. Leaf visits use the original primitive distance kernel.
export const DENSE_CELL_MIN=4096,DENSE_CELL_MAX=262144;
const MAX_CELLS=4,LEAF_SIZE=32,MAX_DEPTH=24;
const MIN_NORMAL=2**-1022;
interface GeometryReader {geometryAt(index:number):HitGeometry}
interface Node {
  readonly minX:number;readonly minY:number;readonly maxX:number;readonly maxY:number;
  readonly start:number;readonly end:number;
  left?:Node;right?:Node;
}
export interface DenseCell {
  /** Extended primitives can belong to several grid cells. */
  readonly pointOnly:boolean;
  visit(x:number,y:number,nearest:number,pad:(distance:number)=>number,consider:(ordinal:number)=>number):void;
}
/** Enclose the exact sum. A relative epsilon is at least half the
 * local spacing; the minimum quantum covers subnormal endpoints.
 * Do not widen exactly represented edges, including zero extents. */
function outwardSum(a:number,b:number,upper:boolean):number {
  const sum=a+b;
  if(!Number.isFinite(sum))return sum;
  const residual=sumResidual(a,b,sum);
  if(upper?residual<=0:residual>=0)return sum;
  const padding=Math.max(Math.abs(sum)*Number.EPSILON,Number.MIN_VALUE);
  return upper?sum+padding:sum-padding;
}
/** Cheap admission heuristic, not a correctness certificate. Large disks
 * with nearly identical centers usually have strongly overlapping boxes.
 * Do not pay a full refinement build for such a sample. */
function promisingCell(bucket:ArrayLike<number>,start:number,end:number,base:number,targets:GeometryReader):boolean {
  const probes=16,count=end-start;
  let circles=0,minRadius=Infinity,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let i=0;i<probes;i++){
    const g=targets.geometryAt(bucket[start+Math.floor(i*(count-1)/(probes-1))]!-base);
    if(g.kind==='sector')return false;
    if(g.kind==='circle'){
      circles++;minRadius=Math.min(minRadius,g.radius);
      if(g.x<minX)minX=g.x;if(g.x>maxX)maxX=g.x;
      if(g.y<minY)minY=g.y;if(g.y>maxY)maxY=g.y;
    }
  }
  return circles<probes/4||minRadius<=Math.max(maxX-minX,maxY-minY);
}
/** An immutable tree over one bucket, built from enclosing shape bounds. */
export function buildDenseCell(bucket:ArrayLike<number>,start:number,end:number,base:number,targets:GeometryReader):DenseCell|undefined {
  const count=end-start;
  if(count<DENSE_CELL_MIN||count>DENSE_CELL_MAX)return undefined;
  if(!promisingCell(bucket,start,end,base,targets))return undefined;
  const ids=new Uint32Array(count),xs=new Float64Array(count),ys=new Float64Array(count);
  let i=0;
  // Retain the compact fast path for all-point cells.
  for(;i<count;i++){
    const id=bucket[start+i]!,g=targets.geometryAt(id-base);
    if(g.kind!=='point')break;
    if(!Number.isFinite(g.x)||!Number.isFinite(g.y))return undefined;
    ids[i]=id;xs[i]=g.x;ys[i]=g.y;
  }
  if(i===count)return buildTree(ids,xs,ys);
  const right=new Float64Array(count),bottom=new Float64Array(count);
  right.set(xs.subarray(0,i));bottom.set(ys.subarray(0,i));
  for(;i<count;i++){
    const id=bucket[start+i]!,g=targets.geometryAt(id-base);
    if(g.kind==='sector'||!Number.isFinite(g.x)||!Number.isFinite(g.y))return undefined;
    let x0=g.x,y0=g.y,x1=g.x,y1=g.y;
    if(g.kind==='circle'){
      if(!Number.isFinite(g.radius)||g.radius<0)return undefined;
      x0=outwardSum(g.x,-g.radius,false);y0=outwardSum(g.y,-g.radius,false);
      x1=outwardSum(g.x,g.radius,true);y1=outwardSum(g.y,g.radius,true);
    }else if(g.kind==='rect'){
      if(!Number.isFinite(g.width)||g.width<0||!Number.isFinite(g.height)||g.height<0)return undefined;
      x1=outwardSum(g.x,g.width,true);y1=outwardSum(g.y,g.height,true);
    }
    if(!Number.isFinite(x0)||!Number.isFinite(y0)||!Number.isFinite(x1)||!Number.isFinite(y1))return undefined;
    ids[i]=id;xs[i]=x0;ys[i]=y0;right[i]=x1;bottom[i]=y1;
  }
  return buildTree(ids,xs,ys,right,bottom);
}
function buildTree(ids:Uint32Array,xs:Float64Array,ys:Float64Array,right?:Float64Array,bottom?:Float64Array):DenseCell|undefined {
  const count=ids.length;
  let remaining=4*Math.ceil(count/LEAF_SIZE);
  function build(from:number,to:number,depth:number):Node {
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    let lastX=-Infinity,lastY=-Infinity;
    if(right&&bottom){
      for(let i=from;i<to;i++){
        const x=xs[i]!,y=ys[i]!,r=right[i]!,b=bottom[i]!;
        if(x<minX)minX=x;if(x>lastX)lastX=x;
        if(y<minY)minY=y;if(y>lastY)lastY=y;
        if(r>maxX)maxX=r;if(b>maxY)maxY=b;
      }
    }else{
      for(let i=from;i<to;i++){
        const x=xs[i]!,y=ys[i]!;
        if(x<minX)minX=x;if(x>maxX)maxX=x;
        if(y<minY)minY=y;if(y>maxY)maxY=y;
      }
      lastX=maxX;lastY=maxY;
    }
    const node:Node={minX,minY,maxX,maxY,start:from,end:to};
    if(to-from<=LEAF_SIZE||depth>=MAX_DEPTH||remaining<2||(minX===lastX&&minY===lastY))return node;
    const byX=lastX-minX>=lastY-minY,lo=byX?minX:minY,hi=byX?lastX:lastY,span=hi-lo;
    let pivot=Number.isFinite(span)?lo+span/2:lo/2+hi/2;
    if(pivot<=lo)pivot=hi;
    const axis=byX?xs:ys;
    let i=from,j=to-1;
    while(i<=j){
      if(axis[i]!<pivot){i++;continue;}
      if(axis[j]!>=pivot){j--;continue;}
      const id=ids[i]!,x=xs[i]!,y=ys[i]!;
      ids[i]=ids[j]!;xs[i]=xs[j]!;ys[i]=ys[j]!;
      ids[j]=id;xs[j]=x;ys[j]=y;
      if(right&&bottom){
        const r=right[i]!,b=bottom[i]!;
        right[i]=right[j]!;bottom[i]=bottom[j]!;right[j]=r;bottom[j]=b;
      }
      i++;j--;
    }
    if(i===from||i===to)return node;
    remaining-=2;
    node.left=build(from,i,depth+1);node.right=build(i,to,depth+1);
    return node;
  }
  const root=build(0,count,0);
  // Uniform partition coordinates need no second index.
  if(!root.left)return undefined;
  return denseCellQuery(ids,root,right===undefined);
}
/** Keep construction scratch outside the published query closure. */
function denseCellQuery(ids:Uint32Array,root:Node,pointOnly:boolean):DenseCell {
  return {pointOnly,visit(x,y,nearest,pad,consider){
    let limit=pad(nearest);
    function bound(node:Node):number {
      const dx=x<node.minX?node.minX-x:x>node.maxX?x-node.maxX:0;
      const dy=y<node.minY?node.minY-y:y>node.maxY?y-node.maxY:0;
      return Math.hypot(dx,dy);
    }
    function walk(node:Node,gap:number):void {
      // Actual shapes are enclosed by the box. Use the same conservative
      // padding as the grid broad phase for the rounded distance kernels.
      // Never prune subnormal or overflowing lower bounds, or equality.
      if(gap>=MIN_NORMAL&&Number.isFinite(gap)&&gap>limit)return;
      if(node.left&&node.right){
        const a=bound(node.left),b=bound(node.right);
        if(a<=b){walk(node.left,a);walk(node.right,b);}
        else{walk(node.right,b);walk(node.left,a);}
      }else for(let i=node.start;i<node.end;i++){
        const distance=consider(ids[i]!);
        if(distance<nearest){nearest=distance;limit=pad(distance);}
      }
    }
    walk(root,bound(root));
  }};
}
/** Per-index cache: after two costly scans, attempt one bounded refinement.
 * No tree or attempt metadata is carried into a different FIFO index. */
export class DenseCells {
  readonly #entries=new Map<number,1|null|DenseCell>();
  #points=0;
  get(id:number):DenseCell|undefined {
    const entry=this.#entries.get(id);
    return entry===1||entry===null?undefined:entry;
  }
  record(id:number,bucket:ArrayLike<number>,start:number,end:number,base:number,targets:GeometryReader):void {
    const count=end-start;
    if(count<DENSE_CELL_MIN||count>DENSE_CELL_MAX)return;
    const entry=this.#entries.get(id);
    if(entry===undefined){if(this.#entries.size<MAX_CELLS)this.#entries.set(id,1);return;}
    if(entry!==1)return;
    const cell=this.#points+count<=DENSE_CELL_MAX?buildDenseCell(bucket,start,end,base,targets):undefined;
    if(cell)this.#points+=count;
    this.#entries.set(id,cell??null);
  }
}
