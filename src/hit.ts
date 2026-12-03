import {pointAt} from './data.js';
import {arrayHits,HitList} from './hit-storage.js';
import type {HitRange} from './hit-storage.js';
import type {ColumnarData} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import type { DataPoint, Mark, SeriesSpec } from './series.js';
import { NO_POINT } from './series.js';
import type { PlotRect } from './scene.js';
import type {CartesianBuild} from './geometry-cache.js';
import type { RadialDatum, RenderScene } from './radial.js';

export type HitSource =
  | {readonly kind:'cartesian';readonly seriesId:string;readonly pointIndex:number;readonly point:Readonly<DataPoint>}
  | {readonly kind:'radial';readonly datumIndex:number;readonly datum:Readonly<RadialDatum>};
export type HitGeometry =
  | {readonly kind:'point';readonly x:number;readonly y:number}
  | {readonly kind:'circle';readonly x:number;readonly y:number;readonly radius:number}
  | {readonly kind:'rect';readonly x:number;readonly y:number;readonly width:number;readonly height:number}
  | {readonly kind:'sector';readonly x:number;readonly y:number;readonly innerRadius:number;readonly outerRadius:number;readonly startAngle:number;readonly sweep:number};
export interface HitTarget {readonly source:HitSource;readonly geometry:HitGeometry}
export interface HitResult extends HitTarget {readonly distance:number}
export interface HitIndex {hitTest(x:number,y:number,tolerance?:number):HitResult|undefined}

// Only the documented mapping is authoritative. Never infer provenance from coordinates.
export function collectCartesianHits(targets:HitTarget[],mark:Mark,mapping:Uint32Array|undefined,series:SeriesSpec):void {
  if(mapping===undefined)return;
  if(mark.type==='polygon'||mark.type==='sector')throw new TypeError('Unsupported pick mapping');
  const stride=mark.type==='rects'?4:mark.type==='circles'?3:2,c=mark.coordinates;
  if(!(mapping instanceof Uint32Array)||mapping.length!==c.length/stride)throw new TypeError('Invalid pointIndices');
  // Copy a potentially shared input view before interpreting it.
  const indices=new Uint32Array(mapping);
  for(let i=0;i<indices.length;i++){
    const index=indices[i]!;if(index===NO_POINT)continue;
    const p=pointAt(series.data,index);if(!p||p.y===null)throw new RangeError('Pick mapping must reference a non-null point');
    const j=i*stride,x=c[j]!,y=c[j+1]!;
    const geometry:HitGeometry=mark.type==='rects'?{kind:'rect',x,y,width:c[j+2]!,height:c[j+3]!}:
      mark.type==='circles'?{kind:'circle',x,y,radius:c[j+2]!}:
      mark.type==='dots'?{kind:'circle',x,y,radius:mark.radius}:{kind:'point',x,y};
    const point=Object.freeze(p.size===undefined?{x:p.x,y:p.y}:{x:p.x,y:p.y,size:p.size});
    targets.push(Object.freeze({source:Object.freeze({kind:'cartesian',seriesId:series.id,pointIndex:index,point}),geometry:Object.freeze(geometry)}));
  }
}
export function radialHit(mark:Extract<Mark,{type:'sector'}>,datum:RadialDatum,datumIndex:number):HitTarget {
  const [x,y,innerRadius,outerRadius,startAngle,sweep]=mark.coordinates;
  return Object.freeze({source:Object.freeze({kind:'radial',datumIndex,datum:Object.freeze({...datum})}),geometry:Object.freeze({kind:'sector',x:x!,y:y!,innerRadius:innerRadius!,outerRadius:outerRadius!,startAngle:startAngle!,sweep:sweep!})});
}

type Box=readonly [number,number,number,number];
function bounds(g:HitGeometry):Box {
  if(g.kind==='point')return [g.x,g.y,g.x,g.y];
  if(g.kind==='rect')return [g.x,g.y,g.x+g.width,g.y+g.height];
  const r=g.kind==='circle'?g.radius:g.outerRadius;
  return [g.x-r,g.y-r,g.x+r,g.y+r];
}
const TAU=2*Math.PI;
function normalizedAngle(a:number):number {const r=a%TAU;return r<0?r+TAU:r;}
function circleDistance(x:number,y:number,cx:number,cy:number,r:number):number {
  const d=Math.hypot(x-cx,y-cy);
  if(Number.isFinite(d))return Math.max(0,d-r);
  // A finite distance to a huge disk can exist even if its center distance overflows.
  const scale=Math.max(Math.abs(x),Math.abs(y),Math.abs(cx),Math.abs(cy),r);
  return Math.max(0,(Math.hypot(x/scale-cx/scale,y/scale-cy/scale)-r/scale)*scale);
}
function sectorDistance(x:number,y:number,g:Extract<HitGeometry,{kind:'sector'}>):number {
  const dx=x-g.x,dy=y-g.y,d=Math.hypot(dx,dy);
  if(d===0)return g.innerRadius;
  const angle=normalizedAngle(Math.atan2(dy,dx)-normalizedAngle(g.startAngle));
  if(g.sweep===TAU||angle<=g.sweep)return Math.max(0,g.innerRadius-d,d-g.outerRadius);
  // Closest point on either finite radial edge (including its two endpoints).
  function edge(a:number):number {
    const u=Math.cos(a),v=Math.sin(a),scale=Math.max(Math.abs(dx),Math.abs(dy),g.outerRadius);
    const sx=dx/scale,sy=dy/scale;
    const t=Math.max(g.innerRadius/scale,Math.min(g.outerRadius/scale,sx*u+sy*v));
    return Math.hypot(sx-t*u,sy-t*v)*scale;
  }
  return Math.min(edge(g.startAngle),edge(g.startAngle+g.sweep));
}
function distance(x:number,y:number,g:HitGeometry):number {
  switch(g.kind){
    case 'point':return Math.hypot(x-g.x,y-g.y);
    case 'circle':return circleDistance(x,y,g.x,g.y,g.radius);
    case 'rect':return Math.hypot(Math.max(0,g.x-x,x-(g.x+g.width)),Math.max(0,g.y-y,y-(g.y+g.height)));
    case 'sector':return sectorDistance(x,y,g);
  }
}
function inside(x:number,y:number,p:PlotRect):boolean{return x>=p.x&&y>=p.y&&x<=p.x+p.width&&y<=p.y+p.height;}

/** A bounded uniform grid. Index construction and queries never call user code. */
export function createHitIndex(scene:RenderScene):HitIndex {
  if(scene.hitTargets===undefined)throw new Error('Hit testing is disabled');
  return indexTargets(arrayHits(scene.hitTargets),scene.plot);
}
function buildGridBuckets(targets:HitRange,plot:PlotRect,n:number):{bins:(number[]|undefined)[];spill:number[]} {
  const right=plot.x+plot.width,bottom=plot.y+plot.height;
  const bins: (number[]|undefined)[]=new Array(n*n),spill:number[]=[];
  const cell=(value:number,start:number,span:number):number=>Math.min(n-1,Math.max(0,Math.floor(((value-start)/span)*n)));
  for(let i=0;i<targets.length;i++){
    const [x0,y0,x1,y1]=bounds(targets.geometryAt(i));
    if(x1<plot.x||y1<plot.y||x0>right||y0>bottom)continue;
    const l=cell(Math.max(x0,plot.x),plot.x,plot.width),r=cell(Math.min(x1,right),plot.x,plot.width);
    const t=cell(Math.max(y0,plot.y),plot.y,plot.height),b=cell(Math.min(y1,bottom),plot.y,plot.height);
    if((r-l+1)*(b-t+1)>64){spill.push(i);continue;}
    for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const k=y*n+x;(bins[k]??=[]).push(i);}
  }
  return {bins,spill};
}
function gridResolution(count:number):number{return Math.max(1,Math.min(128,Math.ceil(Math.sqrt(count/16))));}
// Compact ordinary grids use one contiguous ordinal buffer, with an extra
// bucket for spill. Streaming grids keep their independently copyable arrays.
interface PackedGrid {readonly offsets:Uint32Array;readonly ids:Uint32Array}
const PACKED_GRID_MIN=4096,UINT32_MAX=0xffffffff;
const cellIndex=(value:number,start:number,span:number,n:number):number=>Math.min(n-1,Math.max(0,Math.floor(((value-start)/span)*n)));
// 0 = clipped out, 1 = spill, otherwise four inclusive 7-bit cell indices + 2.
// The grid resolution is at most 128, so every code fits in a uint32.
function coverage(g:HitGeometry,plot:PlotRect,n:number,right:number,bottom:number):number {
  const [x0,y0,x1,y1]=bounds(g);
  if(x1<plot.x||y1<plot.y||x0>right||y0>bottom)return 0;
  const l=cellIndex(Math.max(x0,plot.x),plot.x,plot.width,n),r=cellIndex(Math.min(x1,right),plot.x,plot.width,n);
  const t=cellIndex(Math.max(y0,plot.y),plot.y,plot.height,n),b=cellIndex(Math.min(y1,bottom),plot.y,plot.height,n);
  if((r-l+1)*(b-t+1)>64)return 1;
  return 2+(l|(r<<7)|(t<<14)|(b<<21));
}
/** Internal immutable-by-ownership packed grid; undefined is the capacity fallback.
 * Compute geometry once, then fill bucket memberships from temporary cell codes. */
export function buildPackedGrid(targets:HitRange,plot:PlotRect,n:number):PackedGrid|undefined {
  if(targets.length>UINT32_MAX||n<1||n>128||!Number.isInteger(n))return undefined;
  const cells=n*n,right=plot.x+plot.width,bottom=plot.y+plot.height;
  const codes=new Uint32Array(targets.length),counts=new Uint32Array(cells+1);
  let total=0;
  for(let i=0;i<targets.length;i++){
    const code=coverage(targets.geometryAt(i),plot,n,right,bottom);codes[i]=code;
    if(code===0)continue;
    if(code===1){counts[cells]=counts[cells]!+1;total++;}
    else{
      const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
      total+=(r-l+1)*(b-t+1);
      for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const id=y*n+x;counts[id]=counts[id]!+1;}
    }
    // Never wrap a membership offset or truncate an ordinal.
    if(total>UINT32_MAX)return undefined;
  }
  const offsets=new Uint32Array(cells+2);
  let start=0;
  for(let i=0;i<counts.length;i++){offsets[i]=start;start+=counts[i]!;}
  offsets[counts.length]=start;
  counts.set(offsets.subarray(0,counts.length)); // reuse counts as write cursors
  const ids=new Uint32Array(total);
  for(let i=0;i<codes.length;i++){
    const code=codes[i]!;
    if(code===0)continue;
    if(code===1){const j=counts[cells]!;ids[j]=i;counts[cells]=j+1;}
    else{
      const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
      for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const id=y*n+x,j=counts[id]!;ids[j]=i;counts[id]=j+1;}
    }
  }
  return {offsets,ids};
}
export function indexTargets(targets:HitRange,plot:PlotRect):HitIndex {
  const right=plot.x+plot.width,bottom=plot.y+plot.height,n=gridResolution(targets.length),cells=n*n;
  const packed=targets.length>=PACKED_GRID_MIN?buildPackedGrid(targets,plot,n):undefined;
  const ordinary=packed?undefined:buildGridBuckets(targets,plot,n);
  const cell=(value:number,start:number,span:number):number=>cellIndex(value,start,span,n);
  let visited:Uint32Array|undefined,stamp=0;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);
    if(!inside(x,y,plot))return undefined;
    const l=cell(Math.max(x-tolerance,plot.x),plot.x,plot.width),r=cell(Math.min(x+tolerance,right),plot.x,plot.width);
    const t=cell(Math.max(y-tolerance,plot.y),plot.y,plot.height),b=cell(Math.min(y+tolerance,bottom),plot.y,plot.height);
    const multipleCells=l!==r||t!==b;
    if(multipleCells){
      visited??=new Uint32Array(targets.length);
      if(stamp===UINT32_MAX){visited.fill(0);stamp=0;}stamp++;
    }
    let best=-1,nearest=tolerance;
    function consider(i:number,dedup:boolean):void {
      if(dedup&&visited){if(visited[i]===stamp)return;visited[i]=stamp;}
      const d=distance(x,y,targets.geometryAt(i));
      if(d<nearest||(d===nearest&&i>best)){nearest=d;best=i;}
    }
    // Buckets are in ascending draw order. Once a zero-distance target wins,
    // earlier ordinals cannot improve either distance or the tie break.
    function scan(id:number):void {
      const dedup=multipleCells&&id!==cells;
      if(packed){
        const start=packed.offsets[id]!;
        for(let j=packed.offsets[id+1]!-1;j>=start;j--){
          const i=packed.ids[j]!;if(nearest===0&&i<=best)break;
          consider(i,dedup);
        }
      }else{
        const bucket=id===cells?ordinary!.spill:ordinary!.bins[id];
        if(bucket)for(let j=bucket.length-1;j>=0;j--){
          const i=bucket[j]!;if(nearest===0&&i<=best)break;
          consider(i,dedup);
        }
      }
    }
    // Spill and the query's central cell commonly contain zero-distance hits.
    // The remaining original tolerance window is still searched in full.
    scan(cells);
    const cx=cell(x,plot.x,plot.width),cy=cell(y,plot.y,plot.height);
    scan(cy*n+cx);
    for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)if(row!==cy||col!==cx)scan(row*n+col);
    return best<0?undefined:Object.freeze({...targets.at(best),distance:nearest});
  }});
}

function validateQuery(x:number,y:number,tolerance:number):void {
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid hit query');
}
/** Immutable published grid. A transition copies only modified buckets.
 * IDs are dense, monotonically increasing hit ordinals, not source indices. */
interface StreamGridBase {
  readonly source:ColumnarData;
  readonly base:number;
  readonly n:number;
  readonly targets:HitRange;
}
interface LineStreamGrid extends StreamGridBase {
  readonly kind:'line';
  readonly bins:readonly (readonly number[]|undefined)[];
  readonly spill:readonly number[];
}
interface ScatterStreamGrid extends StreamGridBase {
  readonly kind:'scatter';
  readonly bins:readonly (Uint32Array|undefined)[];
  readonly spill:Uint32Array;
}
type StreamGrid=LineStreamGrid|ScatterStreamGrid;
interface CachedGrid {readonly plot:PlotRect;readonly index:HitIndex;readonly stream?:StreamGrid}
export type HitGridCache=WeakMap<readonly unknown[],CachedGrid>;
const MIN_REUSABLE_TARGETS=128,MAX_REUSABLE_GRIDS=16;
function samePlot(a:PlotRect,b:PlotRect):boolean {
  return Object.is(a.x,b.x)&&Object.is(a.y,b.y)&&Object.is(a.width,b.width)&&Object.is(a.height,b.height);
}
// Use exactly the ordinary grid's clipping, cell calculation, and spill rule.
// A negative bucket ID represents the spill array.
function streamCells(g:HitGeometry,plot:PlotRect,n:number,visit:(id:number)=>void):void {
  const [x0,y0,x1,y1]=bounds(g),right=plot.x+plot.width,bottom=plot.y+plot.height;
  if(x1<plot.x||y1<plot.y||x0>right||y0>bottom)return;
  const cell=(value:number,start:number,span:number):number=>Math.min(n-1,Math.max(0,Math.floor(((value-start)/span)*n)));
  const l=cell(Math.max(x0,plot.x),plot.x,plot.width),r=cell(Math.min(x1,right),plot.x,plot.width);
  const t=cell(Math.max(y0,plot.y),plot.y,plot.height),b=cell(Math.min(y1,bottom),plot.y,plot.height);
  if((r-l+1)*(b-t+1)>64){visit(-1);return;}
  for(let y=t;y<=b;y++)for(let x=l;x<=r;x++)visit(y*n+x);
}
function streamRank(targets:HitRange,row:number):number {
  let lo=0,hi=targets.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);
    if(targets.rowAt(mid)<row)lo=mid+1;else hi=mid;
  }
  return lo;
}
function indexStream(source:ColumnarData,targets:HitRange,plot:PlotRect,old?:LineStreamGrid):CachedGrid {
  const ideal=gridResolution(targets.length);
  const overlap=old&&snapshotOverlap(old.source,source);
  let base=0,n=ideal,retained=0,removed=0;
  // Retain a stable resolution while the target count stays in a useful range.
  // A resize or ordinal overflow uses a full fresh grid.
  if(old&&overlap&&ideal<=old.n*2&&old.n<=ideal*2){
    removed=streamRank(old.targets,overlap.offset);
    retained=streamRank(targets,overlap.count);
    if(retained>0&&old.targets.length-removed===retained&&Number.isSafeInteger(old.base+removed+targets.length)&&
      removed+targets.length-retained<Math.max(old.targets.length,targets.length)/2){
      base=old.base+removed;n=old.n;
    }else old=undefined;
  }else old=undefined;
  let bins:(readonly number[]|undefined)[]=old?old.bins.slice():[];
  let spill:readonly number[]=old?.spill??[];
  if(old){
    // Collect edits first, then scan each affected bucket once. This avoids
    // repeatedly shifting a long bucket when many overlapping points expire.
    const edits=new Map<number,{remove:Set<number>;add:number[]}>();
    function edit(g:HitGeometry,ordinal:number,add:boolean):void {
      streamCells(g,plot,n,id=>{
        let changes=edits.get(id);
        if(!changes){changes={remove:new Set(),add:[]};edits.set(id,changes);}
        if(add)changes.add.push(ordinal);else changes.remove.add(ordinal);
      });
    }
    for(let i=0;i<removed;i++)edit(old.targets.geometryAt(i),old.base+i,false);
    // Only the first and last surviving run can change singleton status.
    // All interior retained rows have unchanged geometry under the same key.
    function boundary(i:number):void {
      const before=old!.targets.geometryAt(removed+i),after=targets.geometryAt(i);
      if(before.kind!==after.kind){edit(before,base+i,false);edit(after,base+i,true);}
    }
    boundary(0);if(retained>1)boundary(retained-1);
    for(let i=retained;i<targets.length;i++)edit(targets.geometryAt(i),base+i,true);
    for(const [id,{remove,add}] of edits){
      const previous=id===-1?spill:bins[id];
      const bucket=previous?.filter(value=>!remove.has(value))??[];
      for(const value of add)bucket.push(value);
      if(id===-1)spill=bucket;else bins[id]=bucket.length?bucket:undefined;
    }
  }else{
    ({bins,spill}=buildGridBuckets(targets,plot,n));
  }
  const stream:LineStreamGrid={kind:'line',source,targets,base,n,bins,spill};
  return {plot,index:streamIndex(stream,plot),stream};
}
/** Lower bound in a sorted, immutable ordinal bucket. */
function firstRetained(bucket:Uint32Array,base:number):number {
  let lo=0,hi=bucket.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(bucket[mid]!<base)lo=mid+1;else hi=mid;}
  return lo;
}
/** Native scatter and bubble disks retain their shape under a fixed geometry key.
 * FIFO deletion always removes a bucket prefix, and additions are ordered.
 * Each bucket owns its exact-size storage; no subview of a prior grid escapes. */
function indexScatterStream(source:ColumnarData,targets:HitRange,plot:PlotRect,old?:ScatterStreamGrid):CachedGrid {
  const ideal=gridResolution(targets.length),overlap=old&&snapshotOverlap(old.source,source);
  let base=0,n=ideal,retained=0,removed=0;
  if(old&&overlap&&ideal<=old.n*2&&old.n<=ideal*2){
    removed=streamRank(old.targets,overlap.offset);
    retained=streamRank(targets,overlap.count);
    // The exclusive end may be 2^32; every stored ordinal must fit uint32.
    if(retained>0&&old.targets.length-removed===retained&&old.base+removed+targets.length<=UINT32_MAX+1&&
      removed+targets.length-retained<Math.max(old.targets.length,targets.length)/2){
      base=old.base+removed;n=old.n;
    }else old=undefined;
  }else old=undefined;
  let bins:(Uint32Array|undefined)[],spill:Uint32Array;
  if(old){
    // Expiration affects only cells of expired visible hits. For each touched
    // cell, binary-search the expired prefix and append the new memberships.
    const edits=new Map<number,number[]>();
    for(let i=0;i<removed;i++)streamCells(old.targets.geometryAt(i),plot,n,id=>{
      if(!edits.has(id))edits.set(id,[]);
    });
    for(let i=retained;i<targets.length;i++)streamCells(targets.geometryAt(i),plot,n,id=>{
      let add=edits.get(id);
      if(!add){add=[];edits.set(id,add);}
      add.push(base+i);
    });
    bins=old.bins.slice();spill=old.spill;
    for(const [id,add] of edits){
      const previous=id===-1?spill:bins[id];
      const first=previous?firstRetained(previous,base):0;
      const count=(previous?.length??0)-first;
      if(first===0&&add.length===0)continue;
      const bucket=new Uint32Array(count+add.length);
      if(count)bucket.set(previous!.subarray(first));
      bucket.set(add,count);
      if(id===-1)spill=bucket;else bins[id]=bucket.length?bucket:undefined;
    }
  }else{
    const packed=buildPackedGrid(targets,plot,n);
    // Capacity fallback is a normal immutable grid, not a streaming seed.
    if(!packed)return {plot,index:indexTargets(targets,plot)};
    const cells=n*n,{ids,offsets}=packed;
    bins=new Array(cells);
    for(let id=0;id<cells;id++){
      const from=offsets[id]!,to=offsets[id+1]!;
      if(from!==to)bins[id]=ids.slice(from,to);
    }
    spill=ids.slice(offsets[cells]!,offsets[cells+1]!);
  }
  const stream:ScatterStreamGrid={kind:'scatter',source,targets,base,n,bins,spill};
  return {plot,index:streamIndex(stream,plot),stream};
}
// Do not close over the transition's previous grid or temporary bucket editors.
function streamIndex(stream:StreamGrid,plot:PlotRect):HitIndex {
  const {base,n,bins,spill,targets}=stream,sorted=stream.kind==='scatter';
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);if(!inside(x,y,plot))return undefined;
    const cell=(v:number,start:number,span:number)=>Math.min(n-1,Math.max(0,Math.floor(((v-start)/span)*n)));
    const l=cell(Math.max(x-tolerance,plot.x),plot.x,plot.width),r=cell(Math.min(x+tolerance,plot.x+plot.width),plot.x,plot.width);
    const t=cell(Math.max(y-tolerance,plot.y),plot.y,plot.height),b=cell(Math.min(y+tolerance,plot.y+plot.height),plot.y,plot.height);
    let best=-1,nearest=tolerance;
    let seen:Set<number>|undefined;
    const multipleCells=l!==r||t!==b;
    function consider(ordinal:number,mayRepeat:boolean):void {
      const i=ordinal-base,g=targets.geometryAt(i);
      // Line singleton dots and scatter disks may occupy multiple buckets.
      // Deduplicate lazily, never allocate a full-length stamp buffer per frame.
      if(mayRepeat&&multipleCells&&g.kind==='circle'){
        seen??=new Set();if(seen.has(ordinal))return;seen.add(ordinal);
      }
      const d=distance(x,y,g);
      if(d<nearest||(d===nearest&&i>best)){nearest=d;best=i;}
    }
    if(sorted){
      function scan(bucket:ArrayLike<number>|undefined,mayRepeat:boolean):void {
        if(!bucket)return;
        for(let j=bucket.length-1;j>=0;j--){
          const id=bucket[j]!;
          if(nearest===0&&id-base<=best)break;
          consider(id,mayRepeat);
        }
      }
      scan(spill,false);
      const cx=cell(x,plot.x,plot.width),cy=cell(y,plot.y,plot.height);
      scan(bins[cy*n+cx],true);
      for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)if(row!==cy||col!==cx)scan(bins[row*n+col],true);
    }else{
      // Line boundary shape changes may reinsert retained ordinals out of order.
      for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)for(const id of bins[row*n+col]??[])consider(id,true);
      for(const id of spill)consider(id,false);
    }
    return best<0?undefined:Object.freeze({...targets.at(best),distance:nearest});
  }});
}

/** Carry a weakly keyed seed to a candidate. Never change an existing grid;
 * a failed render cannot alter any committed query state. Unqueried commits
 * may carry the last indexed snapshot without retaining a history chain. */
export function carryStreamGrids(previous:CartesianBuild,next:CartesianBuild,cache:HitGridCache):void {
  if(!samePlot(previous.scene.plot,next.scene.plot))return;
  for(const [id,entry] of next.geometry){
    const before=previous.geometry.get(id);
    if(!entry.streamSource||!before?.streamSource||entry.key===before.key||entry.hitEnd-entry.hitStart<MIN_REUSABLE_TARGETS||!sameProjectionKey(entry.key,before.key))continue;
    const seed=cache.get(before.key);
    if(seed?.stream&&snapshotOverlap(before.streamSource,entry.streamSource)&&snapshotOverlap(seed.stream.source,entry.streamSource))cache.set(entry.key,seed);
  }
}

/** Internal lazy partitioning. Reuse only geometry proven identical by the committed build.
 * Small or noncacheable ranges share grids; bound query fan-out for many series. */
export function createCachedHitIndex(build:CartesianBuild,cache:HitGridCache):HitIndex {
  const {scene,geometry}=build,plot=scene.plot;
  const targets=build.hits??(scene.hitTargets===undefined?undefined:new HitList([arrayHits(scene.hitTargets)]));
  if(targets===undefined)throw new Error('Hit testing is disabled');
  const eligible=[];
  for(const entry of geometry.values())if(entry.hitEnd-entry.hitStart>=MIN_REUSABLE_TARGETS){
    eligible.push(entry);
    if(eligible.length>MAX_REUSABLE_GRIDS)return indexTargets(targets,plot);
  }
  if(eligible.length===0)return indexTargets(targets,plot);
  const grids:HitIndex[]=[];let cursor=0;
  for(const {key,hitStart,hitEnd,streamSource,streamKind} of eligible){
    if(cursor<hitStart)grids.push(indexTargets(targets.slice(cursor,hitStart),plot));
    let cached=cache.get(key);
    if(!cached||!samePlot(cached.plot,plot)||(streamSource!==undefined&&cached.stream!==undefined&&cached.stream.source!==streamSource)){
      // A slice retains only this range, not the previous scene's complete hit array.
      const slice=targets.slice(hitStart,hitEnd);
      const seed=cached&&samePlot(cached.plot,plot)?cached.stream:undefined;
      cached=streamSource
        ?streamKind==='scatter'
          ?indexScatterStream(streamSource,slice,plot,seed?.kind==='scatter'?seed:undefined)
          :indexStream(streamSource,slice,plot,seed?.kind==='line'?seed:undefined)
        :{plot,index:indexTargets(slice,plot)};
      cache.set(key,cached);
    }
    grids.push(cached.index);cursor=hitEnd;
  }
  if(cursor<targets.length)grids.push(indexTargets(targets.slice(cursor,targets.length),plot));
  if(grids.length===1)return grids[0]!;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);
    if(!inside(x,y,plot))return undefined;
    let best:HitResult|undefined;
    // Draw-order partitions preserve the original later-target tie break.
    for(const grid of grids){const hit=grid.hitTest(x,y,best?.distance??tolerance);if(hit)best=hit;}
    return best;
  }});
}
