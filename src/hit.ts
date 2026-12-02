import {pointAt} from './data.js';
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
  return indexTargets(scene.hitTargets,scene.plot);
}
function indexTargets(targets:readonly HitTarget[],plot:PlotRect):HitIndex {
  const right=plot.x+plot.width,bottom=plot.y+plot.height;
  const n=Math.max(1,Math.min(128,Math.ceil(Math.sqrt(targets.length/16))));
  const bins: (number[]|undefined)[]=new Array(n*n),spill:number[]=[];
  const cell=(value:number,start:number,span:number):number=>Math.min(n-1,Math.max(0,Math.floor(((value-start)/span)*n)));
  for(let i=0;i<targets.length;i++){
    const [x0,y0,x1,y1]=bounds(targets[i]!.geometry);
    if(x1<plot.x||y1<plot.y||x0>right||y0>bottom)continue;
    const l=cell(Math.max(x0,plot.x),plot.x,plot.width),r=cell(Math.min(x1,right),plot.x,plot.width);
    const t=cell(Math.max(y0,plot.y),plot.y,plot.height),b=cell(Math.min(y1,bottom),plot.y,plot.height);
    if((r-l+1)*(b-t+1)>64){spill.push(i);continue;}
    for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const k=y*n+x;(bins[k]??=[]).push(i);}
  }
  const visited=new Uint32Array(targets.length);let stamp=0;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);
    if(!inside(x,y,plot))return undefined;
    if(stamp===0xffffffff){visited.fill(0);stamp=0;}stamp++;
    let best=-1,nearest=tolerance;
    function consider(i:number):void {
      if(visited[i]===stamp)return;visited[i]=stamp;
      const d=distance(x,y,targets[i]!.geometry);
      if(d<nearest||(d===nearest&&i>best)){nearest=d;best=i;}
    }
    const l=cell(Math.max(x-tolerance,plot.x),plot.x,plot.width),r=cell(Math.min(x+tolerance,right),plot.x,plot.width);
    const t=cell(Math.max(y-tolerance,plot.y),plot.y,plot.height),b=cell(Math.min(y+tolerance,bottom),plot.y,plot.height);
    for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)for(const i of bins[row*n+col]??[])consider(i);
    for(const i of spill)consider(i);
    return best<0?undefined:Object.freeze({...targets[best]!,distance:nearest});
  }});
}

function validateQuery(x:number,y:number,tolerance:number):void {
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid hit query');
}
interface CachedGrid {readonly plot:PlotRect;readonly index:HitIndex}
export type HitGridCache=WeakMap<readonly unknown[],CachedGrid>;
const MIN_REUSABLE_TARGETS=128,MAX_REUSABLE_GRIDS=16;
function samePlot(a:PlotRect,b:PlotRect):boolean {
  return Object.is(a.x,b.x)&&Object.is(a.y,b.y)&&Object.is(a.width,b.width)&&Object.is(a.height,b.height);
}
/** Internal lazy partitioning. Reuse only geometry proven identical by the committed build.
 * Small or noncacheable ranges share grids; bound query fan-out for many series. */
export function createCachedHitIndex(build:CartesianBuild,cache:HitGridCache):HitIndex {
  const {scene,geometry}=build,targets=scene.hitTargets,plot=scene.plot;
  if(targets===undefined)throw new Error('Hit testing is disabled');
  const eligible=[];
  for(const entry of geometry.values())if(entry.hitEnd-entry.hitStart>=MIN_REUSABLE_TARGETS){
    eligible.push(entry);
    if(eligible.length>MAX_REUSABLE_GRIDS)return indexTargets(targets,plot);
  }
  if(eligible.length===0)return indexTargets(targets,plot);
  const grids:HitIndex[]=[];let cursor=0;
  for(const {key,hitStart,hitEnd} of eligible){
    if(cursor<hitStart)grids.push(indexTargets(targets.slice(cursor,hitStart),plot));
    let cached=cache.get(key);
    if(!cached||!samePlot(cached.plot,plot)){
      // A slice retains only this range, not the previous scene's complete hit array.
      cached={plot,index:indexTargets(targets.slice(hitStart,hitEnd),plot)};
      cache.set(key,cached);
    }
    grids.push(cached.index);cursor=hitEnd;
  }
  if(cursor<targets.length)grids.push(indexTargets(targets.slice(cursor),plot));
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
