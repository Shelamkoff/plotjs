import {pointAt,columnarSummary,isUint32Array} from './data.js';
import {exactRadialGap,exactRectGap,exactRaySide,exactSectorEdgeGap,sumResidual} from './affine-fallback.js';
import {TAU,sectorRay} from './radial-angle.js';
import type {Direction} from './radial-angle.js';
import {arrayHits,HitList,rankHitRows} from './hit-storage.js';
import type {HitRange} from './hit-storage.js';
import type {ColumnarData,DataRun} from './data.js';
import {snapshotOverlap,snapshotPosition,positionOverlap} from './ring-buffer.js';
import type {SnapshotPosition} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import {DIRECTORY_BLOCK,buildBucketDirectory,refreshBucketDirectory,visitExpiredBuckets} from './hit-directory.js';
import {DuplicateRunBuilder,createDuplicateSkipper,resumeDuplicateRuns,MIN_DUPLICATE_RUN} from './hit-runs.js';
import type {DuplicateRuns} from './hit-runs.js';
import {DenseCells,DENSE_CELL_MIN,DENSE_CELL_MAX} from './hit-dense.js';
import {ContourShapes} from './hit-contour.js';
import type {ContourShapeCollector} from './hit-contour.js';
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
  if(!isUint32Array(mapping)||mapping.length!==c.length/stride)throw new TypeError('Invalid pointIndices');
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
const MIN_NORMAL=2**-1022,NEAR_BOUNDARY=2**-26;
function compareCoordinate(a:number,b:number):-1|0|1{return a<b?-1:a>b?1:0;}
function raySide(x:number,y:number,cx:number,cy:number,ray:Direction,dx=x-cx,dy=y-cy):number {
  const [u,v]=ray;
  // Cardinal directions need no products, angle normalization or
  // subtraction, even when the displacement itself overflows.
  if(v===0)return Math.sign(u)*compareCoordinate(y,cy);
  if(u===0)return -Math.sign(v)*compareCoordinate(x,cx);
  const left=u*dy,right=v*dx,cross=left-right,bound=Math.abs(left)+Math.abs(right);
  // Conservative error filter: finite normal product sum and ample
  // separation relative to rounding of the differences and products.
  if(Number.isFinite(bound)&&bound>=MIN_NORMAL&&Math.abs(cross)>bound*2**-40)return Math.sign(cross);
  return exactRaySide(x,y,cx,cy,u,v);
}
function onForwardRay(x:number,y:number,cx:number,cy:number,ray:Direction):boolean {
  const [u,v]=ray;
  return u!==0?compareCoordinate(x,cx)*Math.sign(u)>=0:compareCoordinate(y,cy)*Math.sign(v)>=0;
}
function sectorContainsAngle(x:number,y:number,g:Extract<HitGeometry,{kind:'sector'}>,start:Direction,end:Direction,dx:number,dy:number):boolean {
  const first=raySide(x,y,g.x,g.y,start,dx,dy);
  const last=raySide(x,y,g.x,g.y,end,dx,dy);
  if(start[0]===end[0]&&start[1]===end[1]){
    // Rounded endpoints can coincide for a nearly full revolution.
    // A collapsed minor interval is one forward ray, not two antipodal rays.
    return g.sweep>Math.PI||(first===0&&onForwardRay(x,y,g.x,g.y,start));
  }
  // Near a half-circle, the rounded end angle may move to either
  // side of the antipodal ray. Use the actual observed directions.
  // Very small or almost complete sweeps keep their minor/major intent.
  const major=g.sweep<=Math.PI/2?false:g.sweep>=3*Math.PI/2?true:
    raySide(end[0],end[1],0,0,start)<0;
  return major?first>=0||last<=0:first>=0&&last<=0;
}
function sectorEdgeDistance(x:number,y:number,g:Extract<HitGeometry,{kind:'sector'}>,ray:Direction,dx:number,dy:number):number {
  const [u,v]=ray,scale=Math.max(Math.abs(dx),Math.abs(dy),g.outerRadius);
  if(Number.isFinite(scale)&&scale>=MIN_NORMAL){
    const sx=dx/scale,sy=dy/scale,norm=u*u+v*v;
    const t=Math.max(g.innerRadius/scale,Math.min(g.outerRadius/scale,(sx*u+sy*v)/norm));
    const gap=Math.hypot(sx-t*u,sy-t*v),d=gap*scale;
    // Near a segment, subtraction of projected components can erase
    // a strictly positive gap. Recover also from scaled underflow and
    // overflowing displacements/outputs.
    if(gap>NEAR_BOUNDARY&&Number.isFinite(d)&&d>=MIN_NORMAL)return d;
  }
  return exactSectorEdgeGap(x,y,g.x,g.y,u,v,g.innerRadius,g.outerRadius);
}
function outsideBox(g:HitGeometry,box:Box,plot:PlotRect,right:number,bottom:number):boolean {
  const [x0,y0,x1,y1]=box;
  if(x1<plot.x||y1<plot.y||x0>right||y0>bottom)return true;
  if(g.kind==='point')return false;
  const w=g.kind==='rect'?g.width:g.kind==='circle'?g.radius:g.outerRadius;
  const h=g.kind==='rect'?g.height:w;
  // Round-to-nearest is monotone. Only equality with a rounded edge
  // can conceal a nonintersecting exact box.
  if((x1===plot.x&&sumResidual(g.x,w,x1)<0)||(y1===plot.y&&sumResidual(g.y,h,y1)<0))return true;
  return g.kind!=='rect'&&((x0===right&&sumResidual(g.x,-w,x0)>0)||(y0===bottom&&sumResidual(g.y,-h,y0)>0));
}
function radialGap(x:number,y:number,cx:number,cy:number,r:number,d:number,inner:boolean):number {
  if(d===0)return inner?r:0;
  if(inner&&!Number.isFinite(d))return 0;
  const gap=inner?r-d:d-r;
  if(Number.isFinite(d)&&d>=MIN_NORMAL&&Math.abs(gap)>Math.max(d,r)*NEAR_BOUNDARY)return Math.max(0,gap);
  return exactRadialGap(x,y,cx,cy,r,inner);
}
function circleDistance(x:number,y:number,cx:number,cy:number,r:number):number {
  return radialGap(x,y,cx,cy,r,Math.hypot(x-cx,y-cy),false);
}
/** Keep the ordinary endpoint expression away from cancellation. Near
 * the far edge, measure against the exact origin+extent instead. */
function rectGap(position:number,origin:number,extent:number):number {
  if(position<origin)return origin-position;
  const end=origin+extent,gap=position-end;
  if(gap<0)return 0;
  if(gap===0)return Math.max(0,-sumResidual(origin,extent,end));
  if(!Number.isFinite(gap)||gap<=Math.abs(end)*NEAR_BOUNDARY)return exactRectGap(position,origin,extent);
  return gap;
}
/** Common radial-band distance, preserving the original operation order. */
function sectorBandDistance(x:number,y:number,g:Extract<HitGeometry,{kind:'sector'}>,d:number):number {
  const outer=radialGap(x,y,g.x,g.y,g.outerRadius,d,false);
  return outer>0||g.innerRadius===0?outer:radialGap(x,y,g.x,g.y,g.innerRadius,d,true);
}
/** Internal primitive query, also used to validate decorative sector anchors. */
export function sectorDistance(x:number,y:number,g:Extract<HitGeometry,{kind:'sector'}>):number {
  const dx=x-g.x,dy=y-g.y,d=Math.hypot(dx,dy);
  return sectorDistanceFromDelta(x,y,g,dx,dy,d);
}
/** The common ring shares exactly these original rounded displacements
 * and center distance. Keep all primitive calculations unchanged. */
function sectorDistanceFromDelta(x:number,y:number,g:Extract<HitGeometry,{kind:'sector'}>,dx:number,dy:number,d:number):number {
  if(d===0)return g.innerRadius;
  const start=g.sweep===TAU?undefined:sectorRay(g.startAngle),end=start===undefined?undefined:sectorRay(g.startAngle+g.sweep);
  if(start===undefined||sectorContainsAngle(x,y,g,start,end!,dx,dy)){
    return sectorBandDistance(x,y,g,d);
  }
  return Math.min(sectorEdgeDistance(x,y,g,start,dx,dy),sectorEdgeDistance(x,y,g,end!,dx,dy));
}
function distance(x:number,y:number,g:HitGeometry):number {
  switch(g.kind){
    case 'point':return Math.hypot(x-g.x,y-g.y);
    case 'circle':return circleDistance(x,y,g.x,g.y,g.radius);
    case 'rect':return Math.hypot(rectGap(x,g.x,g.width),rectGap(y,g.y,g.height));
    case 'sector':return sectorDistance(x,y,g);
  }
}
export function insidePlot(x:number,y:number,p:PlotRect):boolean{return x>=p.x&&y>=p.y&&x<=p.x+p.width&&y<=p.y+p.height;}

type SectorGeometry=Extract<HitGeometry,{kind:'sector'}>;
/** A half-turn relative to the chosen origin ray, using the original
 * coordinates. The opposite ray starts the second half; the origin
 * itself starts the first. No rounded atan2 angle participates. */
function relativeRayHalf(x:number,y:number,cx:number,cy:number,origin:Direction,dx=x-cx,dy=y-cy):0|1 {
  const side=raySide(x,y,cx,cy,origin,dx,dy);
  return side>0||(side===0&&onForwardRay(x,y,cx,cy,origin))?0:1;
}
/** Observe the ray lengths rather than assuming exact unit sin/cos.
 * The annular rejection guard is enabled only for certified near-unit
 * components, including the two independently treated terminal rays. */
function nearUnitRay([u,v]:Direction):boolean {
  return Math.abs(u*u+v*v-1)<=2**-40;
}
/** A deliberately loose absolute radial lower bound, not a new
 * distance kernel. The finite normal-scale gate leaves ample room
 * for underflow/overflow and the margin covers observed ray-norm
 * variation plus ordinary scaled coordinate and hypot rounding.
 * Near the tolerance boundary, or at extreme scales, do not prune. */
function radialBandMiss(g:SectorGeometry,dx:number,dy:number,d:number,tolerance:number):boolean {
  // A nominal in-band or within-tolerance query cannot be rejected.
  // Avoid the scale calculation on this ordinary hot path.
  const gap=d<g.innerRadius?g.innerRadius-d:d-g.outerRadius;
  if(!(gap>tolerance))return false;
  const scale=Math.max(Math.abs(dx),Math.abs(dy),g.outerRadius);
  if(!(scale>=2**-970&&scale<=2**970&&Number.isFinite(d)))return false;
  return gap-tolerance>scale*2**-20;
}
function sameSectorRing(g:HitGeometry,first:SectorGeometry):g is SectorGeometry {
  return g.kind==='sector'&&Object.is(g.x,first.x)&&Object.is(g.y,first.y)&&
    Object.is(g.innerRadius,first.innerRadius)&&Object.is(g.outerRadius,first.outerRadius)&&
    g.startAngle>=0&&g.startAngle<2*TAU&&g.sweep>0&&g.sweep<=TAU&&g.startAngle+g.sweep>g.startAngle;
}
/** Certify a single, strictly ordered run of minor sectors. Its two
 * terminal neighbors are checked separately at query time so a rounded
 * closing seam, large terminal sector or a collapsed ray cannot hide a
 * later zero-distance tie. No per-sector index buffers are retained. */
export function indexRadialTargets(targets:HitRange,plot:PlotRect):HitIndex|undefined {
  const n=targets.length;
  if(n<64)return undefined;
  const first=targets.geometryAt(0);
  if(first.kind!=='sector'||!sameSectorRing(first,first)||!Number.isFinite(first.x)||!Number.isFinite(first.y)||
    !(first.innerRadius>=0&&first.outerRadius>first.innerRadius&&Number.isFinite(first.outerRadius)))return undefined;
  const box=bounds(first);
  if(!box.every(Number.isFinite)||outsideBox(first,box,plot,plot.x+plot.width,plot.y+plot.height))return undefined;
  const last=targets.geometryAt(n-1);
  if(!sameSectorRing(last,first))return undefined;
  let boundary=first.startAngle+first.sweep;
  const origin=sectorRay(boundary);
  let boundedRays=nearUnitRay(origin)&&nearUnitRay(sectorRay(first.startAngle))&&nearUnitRay(sectorRay(last.startAngle+last.sweep));
  let previousRay=origin,previousHalf:0|1=0;
  for(let i=1;i<n-1;i++){
    const g=targets.geometryAt(i);
    if(!sameSectorRing(g,first)||g.startAngle!==boundary||g.sweep>Math.PI/2)return undefined;
    boundary=g.startAngle+g.sweep;
    const end=sectorRay(boundary),half=relativeRayHalf(end[0],end[1],0,0,origin);
    // A positive exact cross sign proves a strictly minor observed
    // interval. The nondecreasing half-turn prevents a full wrap.
    if(half<previousHalf||raySide(end[0],end[1],0,0,previousRay)<=0)return undefined;
    boundedRays=boundedRays&&nearUnitRay(end);
    previousRay=end;previousHalf=half;
  }
  if(last.startAngle!==boundary)return undefined;
  return certifiedRadialIndex(targets,plot,first,last,origin,boundedRays);
}
/** Complete reverse sweep, or conservative angular branch-and-bound.
 * The two boundary rays of a range enclose all its interior rays in
 * the certified order. Outside that angular interval, the nearest
 * point of an ideal unit-direction annular sector lies on one of its
 * boundary segments. The near-unit ray certificate and normal-scale
 * error margin cover observed segment and distance rounding. */
function scanRadialEdges(targets:HitRange,first:SectorGeometry,last:SectorGeometry,x:number,y:number,
  dx:number,dy:number,centerDistance:number,tolerance:number,firstDistance:number,lastDistance:number,
  candidate:number,candidateDistance:number,boundedRays:boolean,origin:Direction):HitResult|undefined {
  const n=targets.length,cx=first.x,cy=first.y;
  let winner=-1,nearest=tolerance,band:number|undefined;
  function consider(i:number,value:number):void {
    // The angular candidate may seed a nonzero result before the
    // reverse traversal. Use the actual ordinal for every tie.
    if(value<nearest||(value===nearest&&i>winner)){nearest=value;winner=i;}
  }
  consider(n-1,lastDistance);
  const lastRay=sectorRay(last.startAngle);
  function scanRange(lo:number,hi:number,rightRay:Direction,rightDistance:number|undefined):void {
    let rightSide=raySide(x,y,cx,cy,rightRay,dx,dy);
    for(let i=hi-1;i>=lo;i--){
      const g=targets.geometryAt(i) as SectorGeometry;
      const leftRay=sectorRay(g.startAngle),leftSide=raySide(x,y,cx,cy,leftRay,dx,dy);
      let value:number,leftDistance:number|undefined;
      // The certificate excludes coincident rays and major interior
      // sweeps. This is exactly sectorContainsAngle's minor predicate.
      if(leftSide>=0&&rightSide<=0){
        band??=sectorBandDistance(x,y,first,centerDistance);
        value=band;
      }else{
        const right=rightDistance??sectorEdgeDistance(x,y,first,rightRay,dx,dy);
        leftDistance=sectorEdgeDistance(x,y,first,leftRay,dx,dy);
        value=Math.min(leftDistance,right);
      }
      consider(i,value);
      if(nearest===0)break;
      // An angularly admitted interval did not evaluate its left edge:
      // clear the cached gap rather than reuse an unrelated segment.
      rightRay=leftRay;rightSide=leftSide;rightDistance=leftDistance;
    }
  }
  const scale=Math.max(Math.abs(dx),Math.abs(dy),first.outerRadius);
  // Very small displacements can give nonadjacent rounded ties. A
  // linear shared-edge sweep is cheaper when the angular lower bound
  // is uninformative. Extreme scales and uncertified norms also fall
  // back without attempting numerical pruning.
  if(boundedRays&&n>=512&&scale>=2**-970&&scale<=2**970&&Number.isFinite(centerDistance)&&centerDistance>scale*2**-10){
    consider(candidate,candidateDistance);
    consider(0,firstDistance);
    const margin=scale*2**-20;
    const edge=(ray:Direction):number=>sectorEdgeDistance(x,y,first,ray,dx,dy);
    function walk(lo:number,hi:number,leftDistance:number,rightRay:Direction,rightDistance:number):void {
      if(nearest===0)return;
      // The upper-bound candidate and its previous ordinal cover
      // every possible admitted interior sector, including closed
      // shared rays. Never prune a range containing either ordinal.
      if((hi<=candidate-1||lo>candidate)&&Math.min(leftDistance,rightDistance)-nearest>margin)return;
      if(hi-lo<=32){scanRange(lo,hi,rightRay,rightDistance);return;}
      const mid=lo+Math.floor((hi-lo)/2),g=targets.geometryAt(mid) as SectorGeometry;
      const midRay=sectorRay(g.startAngle),midDistance=edge(midRay);
      // Visit higher draw ordinals first. Each split computes its
      // shared boundary distance once, without persistent tree data.
      walk(mid,hi,midDistance,rightRay,rightDistance);
      walk(lo,mid,leftDistance,midRay,midDistance);
    }
    walk(1,n-1,edge(origin),lastRay,edge(lastRay));
  }else{
    scanRange(1,n-1,lastRay,undefined);
    consider(0,firstDistance);
  }
  return winner<0?undefined:Object.freeze({...targets.at(winner),distance:nearest});
}
function certifiedRadialIndex(targets:HitRange,plot:PlotRect,first:SectorGeometry,last:SectorGeometry,origin:Direction,boundedRays:boolean):HitIndex {
  const n=targets.length,cx=first.x,cy=first.y;
  const result=(i:number,d:number):HitResult=>Object.freeze({...targets.at(i),distance:d});
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);if(!insidePlot(x,y,plot))return undefined;
    const dx=x-cx,dy=y-cy;
    if(dx===0&&dy===0)return last.innerRadius<=tolerance?result(n-1,last.innerRadius):undefined;
    const centerDistance=Math.hypot(dx,dy);
    if(boundedRays&&radialBandMiss(first,dx,dy,centerDistance,tolerance))return undefined;
    // The latest terminal target takes precedence, including at the seam.
    const lastDistance=sectorDistanceFromDelta(x,y,last,dx,dy,centerDistance);
    if(lastDistance===0)return result(n-1,0);
    const queryHalf=relativeRayHalf(x,y,cx,cy,origin,dx,dy);
    // Upper bound of the interior start rays in the certified order.
    // Equality advances to the later closed interval at a shared edge.
    let lo=1,hi=n-1;
    while(lo<hi){
      const mid=lo+Math.floor((hi-lo)/2),g=targets.geometryAt(mid) as SectorGeometry;
      const ray=sectorRay(g.startAngle),half=relativeRayHalf(ray[0],ray[1],0,0,origin);
      const order=queryHalf===half?raySide(x,y,cx,cy,ray,dx,dy):queryHalf-half;
      if(order>=0)lo=mid+1;else hi=mid;
    }
    const candidate=Math.max(1,lo-1);
    // A strictly minor, ordered interval admits both forward boundary
    // rays. Outside it, the existing segment kernels cannot report
    // zero unless the query lies on one of those admitted rays.
    // Thus no other interior interval can beat this zero-distance hit.
    const candidateDistance=sectorDistanceFromDelta(x,y,targets.geometryAt(candidate) as SectorGeometry,dx,dy,centerDistance);
    if(candidateDistance===0)return result(candidate,0);
    const firstDistance=sectorDistanceFromDelta(x,y,first,dx,dy,centerDistance);
    if(firstDistance===0)return result(0,0);
    // Nonzero distances can tie after rounding even at remote angles.
    // Only reject ranges with a strictly separated lower bound.
    return tolerance===0?undefined:scanRadialEdges(targets,first,last,x,y,dx,dy,centerDistance,tolerance,firstDistance,lastDistance,candidate,candidateDistance,boundedRays,origin);
  }});
}
/** A certified radial index or the ordinary bounded uniform grid. */
export function createHitIndex(scene:RenderScene):HitIndex {
  if(scene.hitTargets===undefined)throw new Error('Hit testing is disabled');
  const targets=arrayHits(scene.hitTargets);
  return (scene.coordinateSystem==='radial'?indexRadialTargets(targets,scene.plot):undefined)??indexTargets(targets,scene.plot);
}
function buildGridBuckets(targets:HitRange,plot:PlotRect,n:number,duplicates?:DuplicateRunBuilder):{bins:(number[]|undefined)[];spill:number[];hasMultiCell:boolean} {
  const right=plot.x+plot.width,bottom=plot.y+plot.height;
  const bins: (number[]|undefined)[]=new Array(n*n),spill:number[]=[];
  let hasMultiCell=false;
  const cell=(value:number,start:number,span:number):number=>Math.min(n-1,Math.max(0,Math.floor(((value-start)/span)*n)));
  for(let i=0;i<targets.length;i++){
    const g=targets.geometryAt(i);
    duplicates?.add(i,g);
    const box=bounds(g);
    if(outsideBox(g,box,plot,right,bottom))continue;
    const [x0,y0,x1,y1]=box;
    const l=cell(Math.max(x0,plot.x),plot.x,plot.width),r=cell(Math.min(x1,right),plot.x,plot.width);
    const t=cell(Math.max(y0,plot.y),plot.y,plot.height),b=cell(Math.min(y1,bottom),plot.y,plot.height);
    if((r-l+1)*(b-t+1)>64){spill.push(i);continue;}
    if(l!==r||t!==b)hasMultiCell=true;
    for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const k=y*n+x;(bins[k]??=[]).push(i);}
  }
  return {bins,spill,hasMultiCell};
}
function gridResolution(count:number):number{return Math.max(1,Math.min(128,Math.ceil(Math.sqrt(count/16))));}
// Compact ordinary grids use one contiguous ordinal buffer, with an extra
// bucket for spill. Streaming grids keep their independently copyable arrays.
interface PackedGrid {readonly offsets:Uint32Array;readonly ids:Uint32Array;readonly hasMultiCell:boolean}
const PACKED_GRID_MIN=4096,UINT32_MAX=0xffffffff;
// Internal allocation policy, not a limit on accepted data or hit records.
// Both the coverage scratch array and packed ordinal storage are bounded
// per grid. A lower resolution or exact scan is used when necessary.
export const MAX_GRID_MEMBERSHIPS=16*1024*1024;
const MAX_STREAM_QUERY_DEDUP=65536,MAX_STREAM_TAIL_MEMBERSHIPS=1024*1024;
interface MeasuredGrid {readonly codes:Uint32Array;readonly counts:Uint32Array;readonly total:number;readonly hasMultiCell:boolean}
function membershipCount(code:number):number {
  if(code<=1)return code;
  const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
  return (r-l+1)*(b-t+1);
}
function gridBudget(limit:number):number {
  if(!Number.isSafeInteger(limit)||limit<0||limit>MAX_GRID_MEMBERSHIPS)throw new RangeError('Invalid internal grid budget');
  return limit;
}
const cellIndex=(value:number,start:number,span:number,n:number):number=>Math.min(n-1,Math.max(0,Math.floor(((value-start)/span)*n)));
// The broad phase must admit every candidate accepted by the rounded
// distance kernels, not just those inside the mathematical tolerance.
// A rounded subtraction can lose a half ULP at the search endpoint;
// the filtered disk/sector paths can lose more relative to their gap
// (ordinary binary64 error amplified by the 2^-26 recovery threshold).
// Reserve a conservative relative margin plus a subnormal quantum.
// This only changes candidate cells: the original tolerance is still
// used for every distance comparison, including zero and ties.
function queryWindowTolerance(tolerance:number):number {
  return tolerance===0?0:tolerance*(1+2**-20)+Number.MIN_VALUE;
}
// 0 = clipped out, 1 = spill, otherwise four inclusive 7-bit cell indices + 2.
// The grid resolution is at most 128, so every code fits in a uint32.
function coverage(g:HitGeometry,plot:PlotRect,n:number,right:number,bottom:number):number {
  const box=bounds(g);
  if(outsideBox(g,box,plot,right,bottom))return 0;
  const [x0,y0,x1,y1]=box;
  const l=cellIndex(Math.max(x0,plot.x),plot.x,plot.width,n),r=cellIndex(Math.min(x1,right),plot.x,plot.width,n);
  const t=cellIndex(Math.max(y0,plot.y),plot.y,plot.height,n),b=cellIndex(Math.min(y1,bottom),plot.y,plot.height,n);
  if((r-l+1)*(b-t+1)>64)return 1;
  return 2+(l|(r<<7)|(t<<14)|(b<<21));
}
/** Count memberships and record clipped coverage exactly once per target.
 * Both contiguous and independently owned grids use the same clipping proof. */
function measureGrid(targets:HitRange,plot:PlotRect,n:number,duplicates:DuplicateRunBuilder|undefined,limit:number,scratch?:Uint32Array,shapes?:ContourShapeCollector):MeasuredGrid|undefined {
  if(targets.length>limit||n<1||n>128||!Number.isInteger(n))return undefined;
  const cells=n*n,right=plot.x+plot.width,bottom=plot.y+plot.height;
  const codes=scratch??new Uint32Array(targets.length),counts=new Uint32Array(cells+1);
  let total=0,hasMultiCell=false;
  for(let i=0;i<targets.length;i++){
    const g=targets.geometryAt(i);
    duplicates?.add(i,g);
    shapes?.add(i,g);
    const code=coverage(g,plot,n,right,bottom);codes[i]=code;
    if(code===0)continue;
    if(code===1){
      if(++total>limit)return undefined;
      counts[cells]=counts[cells]!+1;
    }else{
      const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
      const memberships=(r-l+1)*(b-t+1);
      if(memberships>1)hasMultiCell=true;
      total+=memberships;
      if(total>limit)return undefined;
      for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const id=y*n+x;counts[id]=counts[id]!+1;}
    }
  }
  return {codes,counts,total,hasMultiCell};
}
/** Retry with a coarser exact grid, reusing one scratch coverage array.
 * No oversized ordinal buffer or ordinary JS membership arrays are built
 * during retries. The one-cell grid succeeds whenever length fits. */
function chooseGrid(targets:HitRange,plot:PlotRect,n:number,limit:number,captureShapes=false):{n:number;measured:MeasuredGrid;duplicates:DuplicateRunBuilder;contourShapes?:ContourShapes}|undefined {
  if(targets.length>limit)return undefined;
  const scratch=new Uint32Array(targets.length);
  for(;;){
    // Each resolution attempt gets a separate ordered proof collector.
    // Failed partial scans are discarded along with duplicate metadata.
    const duplicates=new DuplicateRunBuilder(),shapes=captureShapes?ContourShapes.builder(targets.length):undefined;
    const measured=measureGrid(targets,plot,n,duplicates,limit,scratch,shapes);
    if(measured){
      const contourShapes=shapes?.finish();
      return {n,measured,duplicates,...(contourShapes?{contourShapes}:{})};
    }
    if(n===1)return undefined;
    n=Math.max(1,Math.floor(n/2));
  }
}
/** Internal immutable-by-ownership packed grid; undefined means the
 * requested resolution exceeds the construction budget. */
export function buildPackedGrid(targets:HitRange,plot:PlotRect,n:number,duplicates?:DuplicateRunBuilder,limit=MAX_GRID_MEMBERSHIPS):PackedGrid|undefined {
  const measured=measureGrid(targets,plot,n,duplicates,gridBudget(limit));
  return measured?packMeasured(measured,n):undefined;
}
function packMeasured(measured:MeasuredGrid,n:number):PackedGrid {
  const {codes,counts,total}=measured,cells=n*n;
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
  return {offsets,ids,hasMultiCell:measured.hasMultiCell};
}
/** Exact reverse scan, shared by budget fallback and expensive grid windows.
 * Equal distances preserve paint order; entirely clipped shapes are excluded. */
function scanTargets(targets:HitRange,plot:PlotRect,right:number,bottom:number,x:number,y:number,tolerance:number):HitResult|undefined {
  let best=-1,nearest=tolerance;
  for(let i=targets.length-1;i>=0;i--){
    const g=targets.geometryAt(i);
    if(outsideBox(g,bounds(g),plot,right,bottom))continue;
    const d=distance(x,y,g);
    if(d<nearest||(d===nearest&&best<0)){
      best=i;nearest=d;
      if(d===0)break;
    }
  }
  return best<0?undefined:Object.freeze({...targets.at(best),distance:nearest});
}
function scanIndex(targets:HitRange,plot:PlotRect):HitIndex {
  const right=plot.x+plot.width,bottom=plot.y+plot.height;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);if(!insidePlot(x,y,plot))return undefined;
    return scanTargets(targets,plot,right,bottom,x,y,tolerance);
  }});
}
const DIRECT_SCAN_MIN=4096,DIRECT_SCAN_FACTOR=3;
/** Internal cost heuristic. The central cell and spill were already
 * searched, so only count outstanding, unrefined cell memberships.
 * Never use this count to reject a candidate or approximate distance. */
export function preferDirectScan(length:number,n:number,l:number,r:number,t:number,b:number,center:number,sizeAt:(id:number)=>number,refined?:(id:number)=>boolean):boolean {
  const threshold=DIRECT_SCAN_FACTOR*length;
  let work=0;
  for(let row=t;row<=b;row++)for(let col=l;col<=r;col++){
    const id=row*n+col;
    if(id===center||refined?.(id))continue;
    work+=sizeAt(id);
    if(work>=threshold)return true;
  }
  return false;
}
export function indexTargets(targets:HitRange,plot:PlotRect,limit=MAX_GRID_MEMBERSHIPS):HitIndex {
  limit=gridBudget(limit);
  if(targets.length>limit)return scanIndex(targets,plot);
  const ideal=gridResolution(targets.length);
  let n=ideal,packed:PackedGrid|undefined,ordinary:ReturnType<typeof buildGridBuckets>|undefined,duplicates:DuplicateRunBuilder|undefined;
  if(targets.length>=PACKED_GRID_MIN||targets.length*64>limit){
    const chosen=chooseGrid(targets,plot,ideal,limit);
    if(!chosen)return scanIndex(targets,plot);
    n=chosen.n;duplicates=chosen.duplicates;packed=packMeasured(chosen.measured,n);
  }else{
    duplicates=targets.length>=MIN_DUPLICATE_RUN?new DuplicateRunBuilder():undefined;
    ordinary=buildGridBuckets(targets,plot,n,duplicates);
  }
  return gridIndex(targets,plot,n,packed,ordinary,duplicates?.finish(targets.length).ranges??[]);
}
// Keep temporary coverage/count arrays and the duplicate builder outside
// the returned query closure, even on engines with conservative closures.
function gridIndex(targets:HitRange,plot:PlotRect,n:number,packed:PackedGrid|undefined,ordinary:ReturnType<typeof buildGridBuckets>|undefined,equalRuns:readonly number[]):HitIndex {
  const right=plot.x+plot.width,bottom=plot.y+plot.height,cells=n*n;
  const cell=(value:number,start:number,span:number):number=>cellIndex(value,start,span,n);
  const hasMultiCell=packed?.hasMultiCell??ordinary!.hasMultiCell;
  const replicated=packed!==undefined&&hasMultiCell&&targets.length>=DIRECT_SCAN_MIN&&
    packed.ids.length>=DIRECT_SCAN_FACTOR*targets.length&&equalRuns.length===0;
  let visited:Uint32Array|undefined,stamp=0,dense:DenseCells|undefined;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);
    if(!insidePlot(x,y,plot))return undefined;
    const cx=cell(x,plot.x,plot.width),cy=cell(y,plot.y,plot.height),center=cy*n+cx;
    let probed=-1,probeDistance=0;
    // At distance zero, the established grid admission rule needs only
    // spill and the central cell. Probe their greatest paint ordinal
    // before allocating query scratch or visiting earlier candidates.
    if(replicated&&packed){
      const ce=packed.offsets[center+1]!,se=packed.offsets[cells+1]!;
      const centerTop=ce>packed.offsets[center]!?packed.ids[ce-1]!:-1;
      const spillTop=se>packed.offsets[cells]!?packed.ids[se-1]!:-1;
      probed=Math.max(centerTop,spillTop);
      if(probed>=0){
        probeDistance=distance(x,y,targets.geometryAt(probed));
        if(probeDistance===0)return Object.freeze({...targets.at(probed),distance:0});
      }
    }
    if(probed<0&&replicated&&packed){
      // The probe established that both spill and center are empty.
      // An entirely central query cannot admit any other bucket.
      const extent=queryWindowTolerance(tolerance);
      if(cell(Math.max(x-extent,plot.x),plot.x,plot.width)===cx&&
        cell(Math.min(x+extent,right),plot.x,plot.width)===cx&&
        cell(Math.max(y-extent,plot.y),plot.y,plot.height)===cy&&
        cell(Math.min(y+extent,bottom),plot.y,plot.height)===cy)return undefined;
    }
    return search(x,y,tolerance,cx,cy,center,probed,probeDistance);
  }});
  // Keep the expensive per-query closures out of the exact-hit path.
  // This function shares only index-owned state with the public wrapper.
  function search(x:number,y:number,tolerance:number,cx:number,cy:number,center:number,probed:number,probeDistance:number):HitResult|undefined {
    let extent=queryWindowTolerance(tolerance);
    let l=cell(Math.max(x-extent,plot.x),plot.x,plot.width),r=cell(Math.min(x+extent,right),plot.x,plot.width);
    let t=cell(Math.max(y-extent,plot.y),plot.y,plot.height),b=cell(Math.min(y+extent,bottom),plot.y,plot.height);
    const multipleCells=l!==r||t!==b;
    const dedupCells=multipleCells&&hasMultiCell;
    // Prepare the stamp only when a nonempty repeated-membership cell
    // is actually scanned. A direct fallback can otherwise avoid it.
    let dedupReady=false;
    function prepareStamp():void {
      visited??=new Uint32Array(targets.length);
      if(stamp===UINT32_MAX){visited.fill(0);stamp=0;}stamp++;
      dedupReady=true;
    }
    let best=-1,nearest=tolerance;
    const skip=equalRuns.length?createDuplicateSkipper(equalRuns):undefined;
    function consider(i:number,dedup:boolean):void {
      if(dedup&&visited){if(visited[i]===stamp)return;visited[i]=stamp;}
      const d=i===probed?probeDistance:distance(x,y,targets.geometryAt(i));
      if(d<nearest||(d===nearest&&i>best)){nearest=d;best=i;}
    }
    // Buckets are in ascending draw order. Once a zero-distance target wins,
    // earlier ordinals cannot improve either distance or the tie break.
    function scan(id:number):void {
      const dedup=dedupCells&&id!==cells;
      if(packed){
        const start=packed.offsets[id]!,end=packed.offsets[id+1]!,count=end-start;
        if(dedup&&count>0&&!dedupReady)prepareStamp();
        const eligible=id!==cells&&!skip&&count>=DENSE_CELL_MIN&&count<=DENSE_CELL_MAX;
        const tree=eligible?dense?.get(id):undefined;
        if(tree){
          const treeDedup=dedup&&!tree.pointOnly;
          if(nearest!==0||packed.ids[end-1]!>best)tree.visit(x,y,nearest,queryWindowTolerance,i=>{
            if(nearest!==0||i>best)consider(i,treeDedup);
            return nearest;
          });
          return;
        }
        let j=end-1;
        for(;j>=start;j--){
          const i=packed.ids[j]!;if(nearest===0&&i<=best)break;
          consider(i,dedup);
          if(skip)j-=skip(i);
        }
        if(eligible&&end-1-j>=DENSE_CELL_MIN)(dense??=new DenseCells()).record(id,packed.ids,start,end,0,targets);
      }else{
        const bucket=id===cells?ordinary!.spill:ordinary!.bins[id];
        if(dedup&&bucket?.length&&!dedupReady)prepareStamp();
        if(bucket)for(let j=bucket.length-1;j>=0;j--){
          const i=bucket[j]!;if(nearest===0&&i<=best)break;
          consider(i,dedup);
          if(skip)j-=skip(i);
        }
      }
    }
    // Spill and the central cell commonly establish a close incumbent.
    // Remaining candidates need only beat or tie that distance. Reuse
    // the same padded admission window, including its rounded ties.
    scan(cells);
    scan(center);
    if(nearest===0)return best<0?undefined:Object.freeze({...targets.at(best),distance:0});
    if(multipleCells&&nearest<tolerance){
      extent=queryWindowTolerance(nearest);
      l=cell(Math.max(x-extent,plot.x),plot.x,plot.width);r=cell(Math.min(x+extent,right),plot.x,plot.width);
      t=cell(Math.max(y-extent,plot.y),plot.y,plot.height);b=cell(Math.min(y+extent,bottom),plot.y,plot.height);
    }
    // High replication can make a wide grid scan more expensive than
    // reading each source once. Keep narrow, zero-distance and duplicate
    // run queries on the existing path. The estimate reads metadata only.
    if(packed&&replicated&&dedupCells&&nearest>0&&
      preferDirectScan(targets.length,n,l,r,t,b,center,id=>packed.offsets[id+1]!-packed.offsets[id]!,dense?id=>dense!.get(id)!==undefined:undefined)){
      return scanTargets(targets,plot,right,bottom,x,y,nearest);
    }
    for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)if(row!==cy||col!==cx)scan(row*n+col);
    return best<0?undefined:Object.freeze({...targets.at(best),distance:nearest});
  }
}

export function validateQuery(x:number,y:number,tolerance:number):void {
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid hit query');
}
/** Immutable published grid. A transition copies only modified buckets.
 * IDs are dense, monotonically increasing hit ordinals, not source indices. */
interface StreamGrid {
  /** Contours can change singleton shapes; disks remain invariant. */
  readonly kind:'line'|'scatter';
  readonly source:ColumnarData;
  readonly base:number;
  readonly n:number;
  readonly resolutionReference:number;
  readonly memberships:number;
  /** False certifies that each ordinal occupies at most one cell. */
  readonly hasMultiCell:boolean;
  readonly targets:HitRange;
  readonly bins:readonly (Uint32Array|undefined)[];
  readonly spill:Uint32Array;
  readonly duplicates:DuplicateRuns;
  readonly directory?:Uint32Array;
  readonly contourShapes?:ContourShapes;
}
/** Detached memberships need no old source, range, geometry or query
 * closure. Contours need run metadata or a compact ordinal shape bitmap
 * for retained boundaries that may change between a point and a disk. */
interface DetachedMemberships {
  readonly position:SnapshotPosition;
  readonly length:number;
  readonly base:number;
  readonly n:number;
  readonly resolutionReference:number;
  readonly memberships:number;
  readonly hasMultiCell:boolean;
  readonly bins:readonly (Uint32Array|undefined)[];
  readonly spill:Uint32Array;
  readonly duplicates:DuplicateRuns;
  readonly directory?:Uint32Array;
}
type DetachedStreamSeed=DetachedMemberships&(
  {readonly kind:'scatter'}|
  {readonly kind:'line';readonly runs:readonly DataRun[];readonly singletonRadius:number}|
  {readonly kind:'line';readonly shapes:ContourShapes}
);
interface IndexedGrid {readonly plot:PlotRect;readonly index:HitIndex;readonly stream?:StreamGrid;readonly seed?:never}
interface SeedGrid {readonly plot:PlotRect;readonly seed:DetachedStreamSeed;readonly index?:never;readonly stream?:never}
type CachedGrid=IndexedGrid|SeedGrid;
export type HitGridCache=WeakMap<readonly unknown[],CachedGrid>;
const MIN_REUSABLE_TARGETS=128,MAX_REUSABLE_GRIDS=16;
// Preserve the cheap removed-geometry path for small ranges. At this
// threshold a stale rectangle/source pair alone can exceed 3 MiB.
const DETACH_STREAM_MIN=65536;
function detachStream(stream:StreamGrid,plot:PlotRect):SeedGrid|undefined {
  const position=snapshotPosition(stream.source);
  if(!position)throw new Error('Invalid detached stream seed');
  const shared:DetachedMemberships={position,length:stream.targets.length,base:stream.base,n:stream.n,resolutionReference:stream.resolutionReference,memberships:stream.memberships,hasMultiCell:stream.hasMultiCell,bins:stream.bins,spill:stream.spill,duplicates:stream.duplicates,...(stream.directory?{directory:stream.directory}:{})};
  if(stream.kind==='scatter')return {plot,seed:{kind:'scatter',...shared}};
  const runs=columnarSummary(stream.source).runs;
  // Highly fragmented contours use a detached ordinal shape proof.
  // Non-native/incompatible geometry without a proof keeps its live seed.
  if(runs===undefined)return stream.contourShapes?{plot,seed:{kind:'line',...shared,shapes:stream.contourShapes}}:undefined;
  let singletonRadius=0;
  const singleton=runs.find(run=>run.end-run.start===1);
  if(singleton){
    const ordinal=rankHitRows(stream.targets,singleton.start);
    const g=stream.targets.geometryAt(ordinal);
    if(stream.targets.rowAt(ordinal)!==singleton.start||g.kind!=='circle')return undefined;
    singletonRadius=g.radius;
  }
  return {plot,seed:{kind:'line',...shared,runs,singletonRadius}};
}
/** In a proven overlap, native original vertex coordinates are invariant.
 * Only their shape may change: a singleton is the original-radius disk,
 * otherwise the vertex is a point. Recover the old shape by source row. */
function priorContourGeometry(seed:Extract<DetachedStreamSeed,{kind:'line'}>,row:number,ordinal:number,after:HitGeometry):HitGeometry {
  if(after.kind!=='point'&&after.kind!=='circle')throw new Error('Invalid detached contour boundary');
  if('shapes' in seed){
    const singleton=seed.shapes.isSingleton(ordinal);
    if(singleton)return after.kind==='circle'?after:{kind:'circle',x:after.x,y:after.y,radius:seed.shapes.singletonRadius!};
    return after.kind==='point'?after:{kind:'point',x:after.x,y:after.y};
  }
  const {runs}=seed;
  let lo=0,hi=runs.length;
  while(lo<hi){
    const mid=lo+Math.floor((hi-lo)/2);
    if(runs[mid]!.end<=row)lo=mid+1;else hi=mid;
  }
  const run=runs[lo];
  if(!run||row<run.start)throw new Error('Invalid detached contour boundary');
  const singleton=run.end-run.start===1;
  if(singleton)return after.kind==='circle'?after:{kind:'circle',x:after.x,y:after.y,radius:seed.singletonRadius};
  return after.kind==='point'?after:{kind:'point',x:after.x,y:after.y};
}
function samePlot(a:PlotRect,b:PlotRect):boolean {
  return Object.is(a.x,b.x)&&Object.is(a.y,b.y)&&Object.is(a.width,b.width)&&Object.is(a.height,b.height);
}
// Negative bucket ID represents spill. Codes use the same clipped coverage
// as ordinary grids, including the exact >64-cell spill rule.
function visitCoverage(code:number,n:number,visit:(id:number)=>void):void {
  if(code===0)return;
  if(code===1){visit(-1);return;}
  const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
  for(let y=t;y<=b;y++)for(let x=l;x<=r;x++)visit(y*n+x);
}
/** Internal direct construction: no contiguous membership buffer to split.
 * Every nonempty bucket owns independent exact-size storage. */
export function buildStreamBuckets(targets:HitRange,plot:PlotRect,n:number,duplicates?:DuplicateRunBuilder,limit=MAX_GRID_MEMBERSHIPS):{bins:(Uint32Array|undefined)[];spill:Uint32Array}|undefined {
  const measured=measureGrid(targets,plot,n,duplicates,gridBudget(limit));
  return measured?streamBucketsFromMeasurement(measured,n):undefined;
}
function streamBucketsFromMeasurement(measured:MeasuredGrid,n:number):{bins:(Uint32Array|undefined)[];spill:Uint32Array} {
  const {codes,counts}=measured,cells=n*n;
  const bins:(Uint32Array|undefined)[]=new Array(cells);
  for(let id=0;id<cells;id++)if(counts[id]!)bins[id]=new Uint32Array(counts[id]!);
  const spill=new Uint32Array(counts[cells]!);
  counts.fill(0);
  for(let i=0;i<codes.length;i++){
    const code=codes[i]!;
    if(code===0)continue;
    if(code===1){const j=counts[cells]!;spill[j]=i;counts[cells]=j+1;}
    else{
      const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
      for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){const id=y*n+x,j=counts[id]!;bins[id]![j]=i;counts[id]=j+1;}
    }
  }
  return {bins,spill};
}
/** Lower bound in a sorted immutable ordinal bucket. */
function lowerBound(bucket:Uint32Array,value:number,start=0):number {
  let lo=start,hi=bucket.length;
  while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(bucket[mid]!<value)lo=mid+1;else hi=mid;}
  return lo;
}
interface BoundaryEdit {readonly ordinal:number;readonly add:boolean}
interface BucketEdit {expired?:number;boundary?:BoundaryEdit[];tail?:number|number[]}
/** A single appended ordinal requires no temporary list. Promote only
 * when another ordinal reaches the same bucket, preserving tail order. */
function appendBucketTail(edits:Map<number,BucketEdit>,id:number,ordinal:number):void {
  const edit=edits.get(id);
  if(!edit){edits.set(id,{tail:ordinal});return;}
  const tail=edit.tail;
  if(tail===undefined)edit.tail=ordinal;
  else if(typeof tail==='number')edit.tail=[tail,ordinal];
  else tail.push(ordinal);
}
/** Append from the already computed coverage code, without allocating
 * a per-primitive callback or loading geometry again. */
function appendTailCoverage(edits:Map<number,BucketEdit>,code:number,n:number,ordinal:number):void {
  if(code===0)return;
  if(code===1){appendBucketTail(edits,-1,ordinal);return;}
  const k=code-2,l=k&127,r=(k>>>7)&127,t=(k>>>14)&127,b=(k>>>21)&127;
  for(let y=t;y<=b;y++)for(let x=l;x<=r;x++)appendBucketTail(edits,y*n+x,ordinal);
}
/** Expired IDs form a prefix. At most two retained boundaries may change
 * membership, in ascending ordinal order. New tail IDs are also sorted.
 * Copy surviving spans in bulk, never sort or mutate an old bucket. */
function replaceBucket(previous:Uint32Array|undefined,edit:BucketEdit):Uint32Array|undefined {
  // The budget preflight already counted this exact immutable prefix.
  // Tail-only edits were not present in the expiry discovery pass.
  const first=edit.expired??0;
  const boundaries=edit.boundary,tail=edit.tail,tailLength=typeof tail==='number'?1:tail?.length??0;
  if(first===0&&!boundaries?.length&&!tailLength)return previous;
  let length=(previous?.length??0)-first+tailLength;
  if(boundaries)for(const change of boundaries)length+=change.add?1:-1;
  if(length<0)throw new Error('Invalid streaming bucket edit');
  if(length===0&&!boundaries?.length)return undefined;
  const next=new Uint32Array(length);
  let from=first,out=0;
  if(boundaries)for(const {ordinal,add} of boundaries){
    const at=previous?lowerBound(previous,ordinal,from):0;
    const present=previous!==undefined&&previous[at]===ordinal;
    if(present===add)throw new Error('Invalid streaming boundary membership');
    if(at>from){next.set(previous!.subarray(from,at),out);out+=at-from;}
    if(add){next[out++]=ordinal;from=at;}else from=at+1;
  }
  if(previous&&from<previous.length){next.set(from===0?previous:previous.subarray(from),out);out+=previous.length-from;}
  if(typeof tail==='number')next[out]=tail;
  else if(tailLength)next.set(tail!,out);
  return length?next:undefined;
}
/** Cold construction can choose a lower resolution without dropping any
 * hits. A coarsened stream retains its reference resolution separately so
 * ordinary FIFO hysteresis still applies to future compatible windows. */
function coldStream(kind:StreamGrid['kind'],source:ColumnarData,targets:HitRange,plot:PlotRect,ideal:number,startResolution:number,limit:number):IndexedGrid {
  const captureShapes=kind==='line'&&targets.length>=DETACH_STREAM_MIN&&columnarSummary(source).runs===undefined;
  const chosen=chooseGrid(targets,plot,startResolution,limit,captureShapes);
  if(!chosen)return {plot,index:scanIndex(targets,plot)};
  const {n,measured,duplicates,contourShapes}=chosen,{bins,spill}=streamBucketsFromMeasurement(measured,n);
  const directory=targets.length>=DETACH_STREAM_MIN?buildBucketDirectory(bins):undefined;
  const stream:StreamGrid={kind,source,targets,base:0,n,resolutionReference:ideal,memberships:measured.total,hasMultiCell:measured.hasMultiCell,bins,spill,duplicates:duplicates.finish(targets.length),...(directory?{directory}:{}),...(contourShapes?{contourShapes}:{})};
  return {plot,index:streamIndex(stream,plot),stream};
}
/** One packed FIFO grid strategy for invariant disks and contour vertices.
 * Only actual singleton coverage differences require retained-ID edits. */
export function indexStream(kind:StreamGrid['kind'],source:ColumnarData,targets:HitRange,plot:PlotRect,old?:StreamGrid|DetachedStreamSeed,limit=MAX_GRID_MEMBERSHIPS):IndexedGrid {
  limit=gridBudget(limit);
  if(targets.length>limit)return {plot,index:scanIndex(targets,plot)};
  const ideal=gridResolution(targets.length);
  const overlap=old&&('position' in old?positionOverlap(old.position,source):snapshotOverlap(old.source,source));
  let base=0,n=ideal,retained=0,removed=0;
  if(old&&old.kind===kind&&overlap&&ideal<=old.resolutionReference*2&&old.resolutionReference<=ideal*2){
    retained=rankHitRows(targets,overlap.count);
    const oldLength='position' in old?old.length:old.targets.length;
    // Native original vertices and invariant primitives have exactly the
    // same retained visibility with identical projection keys. A contour
    // singleton may change shape but never creates/removes a hit ordinal.
    removed='position' in old?oldLength-retained:rankHitRows(old.targets,overlap.offset);
    // Exclusive end may be 2^32, but every stored ordinal must fit uint32.
    if(retained>0&&retained<=overlap.count&&removed>=0&&removed<=overlap.offset&&oldLength-removed===retained&&targets.length-retained<=source.length-overlap.count&&old.base+removed+targets.length<=UINT32_MAX+1&&
      removed+targets.length-retained<Math.max(oldLength,targets.length)/2){
      base=old.base+removed;n=old.n;
    }else old=undefined;
  }else old=undefined;
  if(!old)return coldStream(kind,source,targets,plot,ideal,ideal,limit);
  let bins:readonly (Uint32Array|undefined)[],spill:Uint32Array,duplicateRuns:DuplicateRuns,directory:Uint32Array|undefined,contourShapes:ContourShapes|undefined;
  // Once true, conservatively retain the flag until a cold rebuild.
  // Expiration alone cannot introduce repeated cell memberships.
  let memberships=old.memberships,hasMultiCell=old.hasMultiCell;
  {
    const edits=new Map<number,BucketEdit>(),right=plot.x+plot.width,bottom=plot.y+plot.height;
    const code=(g:HitGeometry)=>coverage(g,plot,n,right,bottom);
    function editFor(id:number):BucketEdit {
      let edit=edits.get(id);
      if(!edit){edit={};edits.set(id,edit);}
      return edit;
    }
    if('position' in old||removed>=Math.max(32,old.bins.length)){
      // For detached seeds and large live expirations, discover edits
      // from existing sorted memberships instead of projecting expired
      // geometry again. Exact block minima skip unaffected ranges.
      if(removed>0){
        visitExpiredBuckets(old.bins,old.directory,base,id=>{editFor(id);});
        if(old.spill.length&&old.spill[0]!<base)editFor(-1);
      }
    }else{
      if(removed>0){
        const markExpired=(id:number):void=>{editFor(id);};
        for(let i=0;i<removed;i++)visitCoverage(code(old.targets.geometryAt(i)),n,markExpired);
      }
    }
    let firstChanged=false,lastChanged=false;
    if(old.kind==='line'){
      const prior=old,offset=overlap!.offset;
      // Interior retained geometry is unchanged. The two boundary rows may
      // switch between singleton disk and polyline point.
      function boundary(i:number):void {
        const after=targets.geometryAt(i);
        const before='position' in prior
          ?priorContourGeometry(prior,'shapes' in prior?0:offset+targets.rowAt(i),removed+i,after)
          :prior.targets.geometryAt(removed+i);
        if(before.kind===after.kind)return;
        if(i===0)firstChanged=true;
        if(i===retained-1)lastChanged=true;
        const a=code(before),b=code(after);
        if(membershipCount(b)>1)hasMultiCell=true;
        if(a===b)return;
        const former=new Set<number>(),ordinal=base+i;
        visitCoverage(a,n,id=>former.add(id));
        visitCoverage(b,n,id=>{
          if(!former.delete(id))(editFor(id).boundary??=[]).push({ordinal,add:true});
        });
        for(const id of former)(editFor(id).boundary??=[]).push({ordinal,add:false});
      }
      boundary(0);if(retained>1)boundary(retained-1);
    }
    // Account for expired prefixes and shape changes before allocating
    // tail membership lists or replacing any native bucket. This is exact
    // for both live and detached streaming seeds.
    for(const [id,edit] of edits){
      const bucket=id===-1?old.spill:old.bins[id];
      if(bucket?.length&&bucket[0]!<base){
        const expired=bucket[bucket.length-1]!<base?bucket.length:lowerBound(bucket,base);
        edit.expired=expired;memberships-=expired;
      }
      for(const change of edit.boundary??[])memberships+=change.add?1:-1;
    }
    if(memberships>limit)return coldStream(kind,source,targets,plot,ideal,Math.max(1,Math.floor(n/2)),limit);
    // A gap-only edit can rebase logical source rows without changing
    // any hit ordinal or shape. Share duplicate metadata only under
    // that stronger proof, not merely when cell coverage is unchanged.
    if(removed===0&&retained===targets.length&&!firstChanged&&!lastChanged)duplicateRuns=old.duplicates;
    else{
      const duplicates=resumeDuplicateRuns(old.duplicates,base,retained,firstChanged,lastChanged,targets.geometryAt(retained-1));
      let tailMemberships=0;
      for(let i=retained;i<targets.length;i++){
        const g=targets.geometryAt(i),ordinal=base+i,k=code(g),added=membershipCount(k);
        if(added>1)hasMultiCell=true;
        memberships+=added;tailMemberships+=added;
        if(memberships>limit)return coldStream(kind,source,targets,plot,ideal,Math.max(1,Math.floor(n/2)),limit);
        // Large JS tail lists are more expensive than direct typed cold
        // construction. Rebuild before retaining more than this scratch cap.
        if(tailMemberships>MAX_STREAM_TAIL_MEMBERSHIPS)return coldStream(kind,source,targets,plot,ideal,n,limit);
        duplicates.add(ordinal,g);
        appendTailCoverage(edits,k,n,ordinal);
      }
      duplicateRuns=duplicates.finish(base+targets.length);
    }
    // Copy the immutable cell table only on a real cell edit.
    // Spill-only and fully clipped transitions can share the entire table.
    let writableBins:(Uint32Array|undefined)[]|undefined;
    spill=old.spill;
    const dirty=targets.length>=DETACH_STREAM_MIN?new Set<number>():undefined;
    for(const [id,edit] of edits){
      const previous=id===-1?spill:old.bins[id],bucket=replaceBucket(previous,edit);
      if(id===-1)spill=bucket??new Uint32Array(0);
      else if(bucket!==previous){
        (writableBins??=old.bins.slice())[id]=bucket;
        dirty?.add(Math.floor(id/DIRECTORY_BLOCK));
      }
    }
    bins=writableBins??old.bins;
    if(dirty)directory=refreshBucketDirectory(old.directory,bins,dirty);
    if(kind==='line'&&targets.length>=DETACH_STREAM_MIN&&columnarSummary(source).runs===undefined){
      const priorShapes='position' in old?('shapes' in old?old.shapes:undefined):old.contourShapes;
      contourShapes=priorShapes?priorShapes.advance(removed,retained,targets,firstChanged,lastChanged):ContourShapes.collect(targets);
    }
  }
  const stream:StreamGrid={kind,source,targets,base,n,resolutionReference:old.resolutionReference,memberships,hasMultiCell,bins,spill,duplicates:duplicateRuns,...(directory?{directory}:{}),...(contourShapes?{contourShapes}:{})};
  return {plot,index:streamIndex(stream,plot),stream};
}
// Do not close over the transition's previous grid or temporary bucket editors.
function streamIndex(stream:StreamGrid,plot:PlotRect):HitIndex {
  const {base,n,bins,spill,targets}=stream,equalRuns=stream.duplicates.ranges;
  const right=plot.x+plot.width,bottom=plot.y+plot.height;
  const cell=(v:number,start:number,span:number)=>cellIndex(v,start,span,n);
  const replicated=stream.hasMultiCell&&targets.length>=DIRECT_SCAN_MIN&&
    stream.memberships>=DIRECT_SCAN_FACTOR*targets.length&&equalRuns.length===0;
  let dense:DenseCells|undefined;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);if(!insidePlot(x,y,plot))return undefined;
    const cx=cell(x,plot.x,plot.width),cy=cell(y,plot.y,plot.height),center=cy*n+cx;
    let probe=-1,probeDistance=0,probedGeometry:HitGeometry|undefined;
    if(replicated){
      const bucket=bins[center];
      const centerTop=bucket?.[bucket.length-1]??-1,spillTop=spill[spill.length-1]??-1;
      probe=Math.max(centerTop,spillTop);
      if(probe>=base){
        probedGeometry=targets.geometryAt(probe-base);
        probeDistance=distance(x,y,probedGeometry);
        if(probeDistance===0)return Object.freeze({...targets.at(probe-base),distance:0});
      }
    }
    let extent=queryWindowTolerance(tolerance);
    let l=cell(Math.max(x-extent,plot.x),plot.x,plot.width),r=cell(Math.min(x+extent,plot.x+plot.width),plot.x,plot.width);
    let t=cell(Math.max(y-extent,plot.y),plot.y,plot.height),b=cell(Math.min(y+extent,plot.y+plot.height),plot.y,plot.height);
    let best=-1,nearest=tolerance;
    let seen:Set<number>|undefined;
    const skip=equalRuns.length?createDuplicateSkipper(equalRuns):undefined;
    const multipleCells=l!==r||t!==b;
    const dedupCells=multipleCells&&stream.hasMultiCell;
    function consider(ordinal:number,mayRepeat:boolean):void {
      const dedup=mayRepeat&&dedupCells;
      if(dedup&&seen?.has(ordinal))return;
      const i=ordinal-base,g=ordinal===probe?probedGeometry!:targets.geometryAt(i);
      // Disks and rectangles may occupy multiple buckets. A point cannot.
      // Deduplicate before repeated geometry reads; no full-length stamp array.
      if(dedup&&g.kind!=='point'){
        // A broad tolerance must not turn a streaming query into an
        // unbounded Set allocation. Rechecking an unstored ordinal is
        // exact, and each target still has at most 64 memberships.
        seen??=new Set();if(seen.size<MAX_STREAM_QUERY_DEDUP)seen.add(ordinal);
      }
      const d=ordinal===probe?probeDistance:distance(x,y,g);
      if(d<nearest||(d===nearest&&i>best)){nearest=d;best=i;}
    }
    function scan(bucket:Uint32Array|undefined,mayRepeat:boolean,cellId:number):void {
      if(!bucket)return;
      const count=bucket.length,eligible=mayRepeat&&!skip&&count>=DENSE_CELL_MIN&&count<=DENSE_CELL_MAX;
      const tree=eligible?dense?.get(cellId):undefined;
      if(tree){
        const treeRepeat=mayRepeat&&!tree.pointOnly;
        if(nearest!==0||bucket[count-1]!-base>best)tree.visit(x,y,nearest,queryWindowTolerance,id=>{
          if(nearest!==0||id-base>best)consider(id,treeRepeat);
          return nearest;
        });
        return;
      }
      let j=count-1;
      for(;j>=0;j--){
        const id=bucket[j]!;
        if(nearest===0&&id-base<=best)break;
        consider(id,mayRepeat);
        if(skip)j-=skip(id);
      }
      if(eligible&&count-1-j>=DENSE_CELL_MIN)(dense??=new DenseCells()).record(cellId,bucket,0,count,base,targets);
    }
    scan(spill,false,-1);
    scan(bins[center],true,center);
    if(nearest===0)return best<0?undefined:Object.freeze({...targets.at(best),distance:0});
    // Keep the same conservative broad-phase bound after improvement.
    if(nearest<tolerance&&multipleCells){
      extent=queryWindowTolerance(nearest);
      l=cell(Math.max(x-extent,plot.x),plot.x,plot.width);r=cell(Math.min(x+extent,plot.x+plot.width),plot.x,plot.width);
      t=cell(Math.max(y-extent,plot.y),plot.y,plot.height);b=cell(Math.min(y+extent,plot.y+plot.height),plot.y,plot.height);
    }
    if(replicated&&dedupCells&&nearest>0&&
      preferDirectScan(targets.length,n,l,r,t,b,center,id=>bins[id]?.length??0,dense?id=>dense!.get(id)!==undefined:undefined)){
      return scanTargets(targets,plot,right,bottom,x,y,nearest);
    }
    for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)if(row!==cy||col!==cx)scan(bins[row*n+col],true,row*n+col);
    return best<0?undefined:Object.freeze({...targets.at(best),distance:nearest});
  }});
}

/** Carry a weakly keyed seed to a candidate. Never change an existing grid;
 * a failed render cannot alter any committed query state. Unqueried commits
 * may carry the last indexed snapshot without retaining a history chain. */
export function carryStreamGrids(previous:CartesianBuild,next:CartesianBuild,cache:HitGridCache,destination:HitGridCache=cache):void {
  if(!samePlot(previous.scene.plot,next.scene.plot))return;
  for(const [id,entry] of next.geometry){
    const before=previous.geometry.get(id);
    if(!before||entry.hitEnd-entry.hitStart<MIN_REUSABLE_TARGETS)continue;
    const cached=cache.get(before.key);
    if(!cached||!samePlot(cached.plot,next.scene.plot))continue;
    if(entry.key===before.key){
      if(destination!==cache)destination.set(entry.key,cached);
      continue;
    }
    if(!entry.streamSource||!before.streamSource||!sameProjectionKey(entry.key,before.key)||!snapshotOverlap(before.streamSource,entry.streamSource))continue;
    if(cached.seed){
      if(positionOverlap(cached.seed.position,entry.streamSource))destination.set(entry.key,cached);
    }else if(cached.stream&&snapshotOverlap(cached.stream.source,entry.streamSource)){
      const stream=cached.stream;
      destination.set(entry.key,stream.targets.length>=DETACH_STREAM_MIN?detachStream(stream,cached.plot)??cached:cached);
    }
  }
}
/** Commit-scoped cache ownership. Even an externally retained old
 * geometry key cannot make the active cache retain historical entries.
 * Carrying a grid never mutates its previously published memberships. */
export function advanceHitGridCache(previous:CartesianBuild,next:CartesianBuild,cache:HitGridCache):HitGridCache {
  const destination:HitGridCache=new WeakMap();
  carryStreamGrids(previous,next,cache,destination);
  return destination;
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
    if(!cached?.index||!samePlot(cached.plot,plot)||(streamSource!==undefined&&cached.stream!==undefined&&cached.stream.source!==streamSource)){
      // A slice retains only this range, not the previous scene's complete hit array.
      const slice=targets.slice(hitStart,hitEnd);
      const seed=cached&&samePlot(cached.plot,plot)?cached.seed??cached.stream:undefined;
      cached=streamSource
        ?indexStream(streamKind??'line',streamSource,slice,plot,seed)
        :{plot,index:indexTargets(slice,plot)};
      cache.set(key,cached);
    }
    grids.push(cached.index);cursor=hitEnd;
  }
  if(cursor<targets.length)grids.push(indexTargets(targets.slice(cursor,targets.length),plot));
  if(grids.length===1)return grids[0]!;
  return Object.freeze({hitTest(x:number,y:number,tolerance=6):HitResult|undefined {
    validateQuery(x,y,tolerance);
    if(!insidePlot(x,y,plot))return undefined;
    let best:HitResult|undefined;
    // Draw-order partitions preserve the original later-target tie break.
    for(const grid of grids){const hit=grid.hitTest(x,y,best?.distance??tolerance);if(hit)best=hit;}
    return best;
  }});
}
