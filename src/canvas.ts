import { createChartEngine, createRadialChartEngine } from './engine.js';
import type { InspectableChart } from './engine.js';
import type { ChartSpec, Scene, Tick } from './scene.js';
import type {AxisLabelMeasurer} from './axis-label-layout.js';
import type {AxisView} from './viewport.js';
import type { RadialChartSpec, RadialScene, RenderScene } from './radial.js';
import { createRegistry } from './series.js';
import type { Mark, Dots, Circles, Polyline, Polygon, SeriesRegistry } from './series.js';
import { positive } from './theme.js';
import {TAU,sectorPoint} from './radial-angle.js';
import {pathToken,pathTransition,pathReuse,PATH_REUSE_MIN_COORDINATES} from './path-transition.js';
import {assembleDiskPath,DISK_PATH_MIN_COORDINATES,diskMarkCount,isDiskMark,prepareDiskPath,traceDisks} from './canvas-disk-path.js';
import type {DiskBlocks,DiskMark} from './canvas-disk-path.js';
import {RasterFrameReuse} from './canvas-raster.js';
import type {RasterRevision} from './canvas-raster.js';
import {captureRasterPrefix,restoreRasterPrefix} from './canvas-raster-prefix.js';
import type {RasterPrefixDraw} from './canvas-raster-prefix.js';

const MAX_AXIS = 8192;
const MAX_PIXELS = 16_777_216;
function backingSize(scene: RenderScene, ratio: number): readonly [number,number] {
  positive(ratio);
  const width=Math.max(1,Math.round(scene.width*ratio)),height=Math.max(1,Math.round(scene.height*ratio));
  if(!Number.isFinite(width)||!Number.isFinite(height)||width>MAX_AXIS||height>MAX_AXIS||width*height>MAX_PIXELS) throw new RangeError('Canvas backing size exceeds allocation limit');
  if(!Number.isFinite(width/scene.width)||!Number.isFinite(height/scene.height)) throw new RangeError('Canvas transform is not finite');
  return [width,height];
}
function pathLine(ctx: CanvasRenderingContext2D,x1:number,y1:number,x2:number,y2:number):void {ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);}
function drawLabel(ctx:CanvasRenderingContext2D,tick:Tick,x:number,y:number):void {
  const placement=tick.labelPlacement,label=tick.displayLabel??tick.label;
  if(placement===undefined){ctx.fillText(label,x,y);return;}
  ctx.save();
  try{
    ctx.translate(placement.x,placement.y);ctx.rotate(placement.rotation*Math.PI/180);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,0,0);
  }finally{ctx.restore();}
}
function axes(ctx: CanvasRenderingContext2D,s:Scene):void {
  const {x,y,width,height}=s.plot, bottom=y+height, right=x+width;
  if(s.theme.gridWidth>0) {
    ctx.lineWidth=s.theme.gridWidth;ctx.strokeStyle=s.theme.grid;ctx.beginPath();
    for(const t of s.xTicks) pathLine(ctx,t.position,y,t.position,bottom);
    for(const t of s.yTicks) pathLine(ctx,x,t.position,right,t.position);
    ctx.stroke();
  }
  if(s.theme.axisWidth>0) {
    ctx.lineWidth=s.theme.axisWidth;ctx.strokeStyle=s.theme.axis;ctx.beginPath();pathLine(ctx,x,y,x,bottom);pathLine(ctx,x,bottom,right,bottom);
    for(const a of s.valueAxes.slice(1)) {
      if(a.side==='right')pathLine(ctx,a.position,y,a.position,bottom);
      else pathLine(ctx,x,a.position,right,a.position);
    }
    ctx.stroke();
  }
  ctx.fillStyle=s.theme.foreground;ctx.font=s.theme.font;ctx.textAlign='center';ctx.textBaseline='top';
  for(const t of s.xTicks)if(t.labelVisible!==false)drawLabel(ctx,t,t.position,bottom+s.theme.tickGap);
  ctx.textAlign='right';ctx.textBaseline='middle';
  for(const t of s.yTicks)if(t.labelVisible!==false)drawLabel(ctx,t,x-s.theme.tickGap,t.position);
  for(const a of s.valueAxes.slice(1)) {
    if(a.side==='right') {
      ctx.textAlign='left';ctx.textBaseline='middle';
      for(const t of a.ticks)if(t.labelVisible!==false)drawLabel(ctx,t,a.position+s.theme.tickGap,t.position);
    } else {
      ctx.textAlign='center';ctx.textBaseline='bottom';
      for(const t of a.ticks)if(t.labelVisible!==false)drawLabel(ctx,t,t.position,a.position-s.theme.tickGap);
    }
  }
}
type PathSink=Pick<CanvasRenderingContext2D,'moveTo'|'lineTo'|'arc'|'closePath'>;
function separatedSides(x:number,y:number,margin:number,clip:RenderClip):number {
  const l=x-margin,r=x+margin,t=y-margin,b=y+margin;
  if(!(margin>=0&&l>=-clip.limitX&&r<=clip.limitX&&t>=-clip.limitY&&b<=clip.limitY))return 0;
  return (r<clip.left?1:0)|(l>clip.right?2:0)|(b<clip.top?4:0)|(t>clip.bottom?8:0);
}
/** Endpoint probes only reject the culling candidate. Every interior vertex
 * still has to satisfy the same separated half-plane and numeric bounds. */
function outsideContour(mark:Polyline|Polygon,clip:RenderClip):boolean {
  const c=mark.coordinates,last=c.length-2,margin=mark.type==='polyline'?mark.lineWidth/2:0;
  let sides=separatedSides(c[0]!,c[1]!,margin,clip);
  if(!sides)return false;
  sides&=separatedSides(c[last]!,c[last+1]!,margin,clip);
  if(!sides)return false;
  for(let i=2;i<last;i+=2){
    sides&=separatedSides(c[i]!,c[i+1]!,margin,clip);
    if(!sides)return false;
  }
  return true;
}
function diskSides(mark:Dots|Circles,i:number,clip:RenderClip):number {
  const c=mark.coordinates,radius=mark.type==='circles'?c[i+2]!:mark.radius;
  return radius>0?separatedSides(c[i]!,c[i+1]!,radius,clip):0;
}
/** Never remove individual subpaths from a partially visible compound
 * fill: even mathematically disjoint disks can affect native antialiasing.
 * A whole disk mark may be omitted only in one separated half-plane. */
function outsideDisks(mark:Dots|Circles,clip:RenderClip):boolean {
  const stride=mark.type==='circles'?3:2,last=mark.coordinates.length-stride;
  let sides=diskSides(mark,0,clip);
  if(!sides)return false;
  if(last===0)return true;
  sides&=diskSides(mark,last,clip);
  if(!sides)return false;
  for(let i=stride;i<last;i+=stride){
    sides&=diskSides(mark,i,clip);
    if(!sides)return false;
  }
  return true;
}
function traceMark(path:PathSink,mark:Exclude<Mark,{type:'rects'}>,clip?:RenderClip):boolean {
  const coords=mark.coordinates;
  if(mark.type==='polyline'||mark.type==='polygon') {
    if(clip&&outsideContour(mark,clip))return false;
    path.moveTo(coords[0]!,coords[1]!);
    for(let i=2;i<coords.length;i+=2)path.lineTo(coords[i]!,coords[i+1]!);
    if(mark.type==='polygon')path.closePath();
  } else if(mark.type==='sector') {
    const x=coords[0]!,y=coords[1]!,inner=coords[2]!,outer=coords[3]!,start=coords[4]!,sweep=coords[5]!,tau=TAU;
    if(sweep===tau){
      path.moveTo(x+outer,y);path.arc(x,y,outer,0,tau);path.closePath();
      if(inner>0){path.moveTo(x+inner,y);path.arc(x,y,inner,tau,0,true);path.closePath();}
    }else{
      const end=start+sweep;
      // A partial sweep can reconstruct absolute endpoints whose rounded
      // difference is TAU. Canvas arc() would then take the full-circle
      // branch even though the stored sweep is not the full-ring sentinel.
      // Split only that exceptional partial path at the SVG midpoint.
      const split=end-start>=tau,mid=split?start+sweep/2:start;
      path.moveTo(...sectorPoint(x,y,outer,start));
      if(split)path.arc(x,y,outer,start,mid);
      path.arc(x,y,outer,mid,end);
      if(inner>0){
        path.lineTo(...sectorPoint(x,y,inner,end));
        if(split)path.arc(x,y,inner,end,mid,true);
        path.arc(x,y,inner,split?mid:end,start,true);
      }else path.lineTo(x,y);
      path.closePath();
    }
  } else {
    const stride=mark.type==='circles'?3:2;
    if(clip&&outsideDisks(mark,clip))return false;
    // Keep the established immediate-mode command loop. Chunk tracing
    // specializes the disk range separately, without affecting this path.
    for(let i=0;i<coords.length;i+=stride){const x=coords[i]!,y=coords[i+1]!,r=mark.type==='circles'?coords[i+2]!:mark.radius;path.moveTo(x+r,y);path.arc(x,y,r,0,Math.PI*2);}
  }
  return true;
}
interface RenderClip {
  readonly left:number;readonly right:number;readonly top:number;readonly bottom:number;
  readonly limitX:number;readonly limitY:number;
}
/** Only zoomed views use the clipping fast path. Four backing pixels
 * separate culled primitives from the native clip, and extreme projected
 * coordinates are left to the host. Surviving geometry is never rounded,
 * merged, batched, reordered or otherwise modified. */
function renderClip(scene:RenderScene,sx:number,sy:number):RenderClip|undefined {
  if(scene.coordinateSystem!=='cartesian')return undefined;
  const zoomed=(v:AxisView)=>v.domain[0]!==v.fullDomain[0]||v.domain[1]!==v.fullDomain[1];
  if(!zoomed(scene.navigation.x)&&!scene.navigation.yAxes.some(zoomed))return undefined;
  // Native implementations may narrow user-space coordinates as well as
  // device-space coordinates. Never infer clipping at exotic scales or
  // outside a conservative range in either space.
  if(sx<2**-20||sy<2**-20||sx>2**20||sy>2**20)return undefined;
  const {x,y,width,height}=scene.plot,gx=4/sx,gy=4/sy,limitX=Math.min(2**20,2**20/sx),limitY=Math.min(2**20,2**20/sy);
  const left=x-gx,right=x+width+gx,top=y-gy,bottom=y+height+gy;
  // The four-pixel guard exceeds ordinary float32 endpoint rounding in
  // the bounded logical and device ranges. Exotic transforms fall back.
  if(!Number.isFinite(limitX)||!Number.isFinite(limitY)||!Number.isFinite(left)||!Number.isFinite(right)||
    !Number.isFinite(top)||!Number.isFinite(bottom)||left< -limitX||right>limitX||top< -limitY||bottom>limitY||
    !(gx>0&&gy>0))return undefined;
  return {left,right,top,bottom,limitX,limitY};
}
function renderMark(ctx: CanvasRenderingContext2D,mark:Mark,path?:Path2D|null,clip?:RenderClip):void {
  const coords=mark.coordinates;
  if(mark.type==='rects') {
    ctx.fillStyle=mark.color;
    // Draw independently; overlapping bars composite in source order.
    if(!clip){
      for(let i=0;i<coords.length;i+=4)ctx.fillRect(coords[i]!,coords[i+1]!,coords[i+2]!,coords[i+3]!);
    }else{
      const {left,right,top,bottom,limitX,limitY}=clip;
      for(let i=0;i<coords.length;i+=4){
        const x=coords[i]!,y=coords[i+1]!,w=coords[i+2]!,h=coords[i+3]!,r=x+w,b=y+h;
        if((x>right||r<left||y>bottom||b<top)&&x>=-limitX&&r<=limitX&&y>=-limitY&&b<=limitY)continue;
        ctx.fillRect(x,y,w,h);
      }
    }
    return;
  }
  if(path===null)return;
  if(path===undefined){ctx.beginPath();if(!traceMark(ctx,mark,clip))return;}
  if(mark.type==='polyline') {
    ctx.strokeStyle=mark.color;ctx.lineWidth=mark.lineWidth;
    if(path)ctx.stroke(path);else ctx.stroke();
  }else{
    ctx.fillStyle=mark.color;
    if(path)ctx.fill(path);else ctx.fill();
  }
}
// Limit native path storage by the count of coordinate scalars, not an
// unverifiable estimate of browser-native bytes. Small marks use immediate mode.
const PATH_MAX_COORDINATES=2_000_000;
// null records a completely invisible mark, not a missing cache entry.
interface DiskCacheEntry {
  readonly blocks:DiskBlocks;
  // One successful unchanged frame is not enough to distinguish a
  // paused stream from an interleaved ingestion/display workload.
  readonly unchanged:boolean;
}
type PathCache={readonly pathConstructor:typeof Path2D;readonly clip:RenderClip|undefined;readonly paths:ReadonlyMap<Mark,Path2D|null>;readonly disks:ReadonlyMap<DiskMark,DiskCacheEntry>};
interface PreparedPaths {readonly cache:PathCache;readonly transient:ReadonlyMap<Mark,Path2D|null>|undefined}
function sameClip(a:RenderClip|undefined,b:RenderClip|undefined):boolean {
  return a===b||a!==undefined&&b!==undefined&&a.left===b.left&&a.right===b.right&&a.top===b.top&&a.bottom===b.bottom&&a.limitX===b.limitX&&a.limitY===b.limitY;
}
function preparePaths(canvas:HTMLCanvasElement,scene:RenderScene,previous:PathCache|undefined,clip:RenderClip|undefined):PreparedPaths|undefined {
  const Constructor=canvas.ownerDocument?.defaultView?.Path2D;
  if(typeof Constructor!=='function')return undefined;
  const compatible=previous?.pathConstructor===Constructor&&sameClip(previous.clip,clip)?previous:undefined;
  const paths=new Map<Mark,Path2D|null>(),disks=new Map<DiskMark,DiskCacheEntry>();
  let transient:Map<Mark,Path2D|null>|undefined,sources:Map<object,DiskBlocks>|undefined,remaining=PATH_MAX_COORDINATES;
  let fullSources:Map<object,{mark:DiskMark;path:Path2D}>|undefined;
  function drawOnce(mark:Mark,path:Path2D|null):void {
    (transient??=new Map()).set(mark,path);
  }
  const supportsBlocks=typeof Constructor.prototype.addPath==='function';
  for(const mark of scene.marks){
    const length=mark.coordinates.length;
    if(mark.type==='rects'||length<PATH_REUSE_MIN_COORDINATES||length>remaining)continue;
    const admission=pathReuse(mark);
    let path=compatible?.paths.get(mark);
    if(path===undefined&&admission==='fifo'&&supportsBlocks&&isDiskMark(mark)&&length>=DISK_PATH_MIN_COORDINATES){
      const same=compatible?.disks.get(mark);
      if(same){
        // Promote only after two consecutive committed identity reuses.
        // Keep chunks through a single unchanged frame so interleaved
        // ingestion does not repeatedly rebuild the whole compound path.
        const assembled=assembleDiskPath(Constructor,same.blocks);
        if(same.unchanged)paths.set(mark,assembled);
        else{drawOnce(mark,assembled);disks.set(mark,{blocks:same.blocks,unchanged:true});}
        remaining-=length;continue;
      }
      const proof=pathTransition(mark);
      if(proof&&proof.retained>=diskMarkCount(mark)/2){
        if(clip&&outsideDisks(mark,clip))path=null;
        else{
          // Before eviction begins, a complete previous native path
          // can supply the entire retained prefix. Clone, never mutate,
          // then append only the newly projected independent subpaths.
          if(proof.expired===0&&proof.retained<diskMarkCount(mark)){
            if(!fullSources){
              fullSources=new Map();
              for(const [prior,oldPath] of compatible?.paths??[]){
                if(!isDiskMark(prior)||oldPath===null)continue;
                const token=pathToken(prior);
                if(token)fullSources.set(token,{mark:prior,path:oldPath});
              }
            }
            const old=fullSources.get(proof.previous);
            if(old&&old.mark.type===mark.type&&diskMarkCount(old.mark)===proof.retained){
              const candidate=new Constructor(old.path);
              traceDisks(candidate,mark,proof.retained);
              path=candidate;
            }
          }
          if(path===undefined){
            if(!sources){
              sources=new Map();
              for(const [prior,entry] of compatible?.disks??[]){
                const token=pathToken(prior);if(token)sources.set(token,entry.blocks);
              }
            }
            // Eviction or a missing full prefix primes the chunk cache.
            const prepared=prepareDiskPath(Constructor,mark,sources.get(proof.previous),proof);
            if(prepared){
              drawOnce(mark,prepared.path);disks.set(mark,{blocks:prepared.blocks,unchanged:false});remaining-=length;continue;
            }
          }
        }
      }
    }
    if(path===undefined){const candidate=new Constructor();path=traceMark(candidate,mark,clip)?candidate:null;}
    // Preserve Path2D vs immediate-mode selection even for rebuilt
    // geometry, but do not retain a path with no possible next-frame reuse.
    if(admission)paths.set(mark,path);else drawOnce(mark,path);
    remaining-=length;
  }
  return {cache:{pathConstructor:Constructor,clip,paths,disks},transient};
}
function setFont(ctx:Pick<CanvasRenderingContext2D,'font'>,font:string):void {
  ctx.font='10px sans-serif';const first=ctx.font;
  ctx.font=font;
  if(ctx.font===first) {
    ctx.font='20px serif';const second=ctx.font;
    ctx.font=font;
    if(ctx.font===second)throw new TypeError('Invalid Canvas font: '+font);
  }
}
/** Browser text measurement in logical pixels; no drawing or resize.
 * Prefer an application-owned measurement context separate from charts. */
export function createCanvasTextMeasurer(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D):AxisLabelMeasurer {
  return (label,font)=>{
    ctx.save();
    try{
      setFont(ctx,font);ctx.textAlign='center';ctx.textBaseline='middle';
      const m=ctx.measureText(label);
      const {width,actualBoundingBoxLeft:left,actualBoundingBoxRight:right,actualBoundingBoxAscent:ascent,actualBoundingBoxDescent:descent}=m;
      if(![width,left,right,ascent,descent].every(Number.isFinite)||width<0)throw new RangeError('Invalid Canvas axis label metrics');
      // Envelope includes glyph overhang, advance and font box where
      // available; symmetric along each possible physical axis.
      const fontAscent=m.fontBoundingBoxAscent,fontDescent=m.fontBoundingBoxDescent;
      const w=2*Math.max(width/2,Math.abs(left),Math.abs(right));
      const h=2*Math.max(Math.abs(ascent),Math.abs(descent),Number.isFinite(fontAscent)?Math.abs(fontAscent):0,Number.isFinite(fontDescent)?Math.abs(fontDescent):0);
      if(!Number.isFinite(w)||!Number.isFinite(h))throw new RangeError('Invalid Canvas axis label metrics');
      return {width:w,height:h};
    }finally{ctx.restore();}
  };
}
function checkPaints(ctx:CanvasRenderingContext2D,s:RenderScene,resolved?:unknown[]):void {
  const paints=new Set([s.theme.background,s.theme.foreground,s.theme.grid,s.theme.axis]);
  for(const mark of s.marks)paints.add(mark.color);
  ctx.save();
  try {
    // Canvas silently ignores unsupported values; two sentinels disambiguate
    // a valid color/font equal to either sentinel.
    for(const paint of paints) {
      ctx.fillStyle='#010203';const first=ctx.fillStyle;
      ctx.fillStyle=paint;
      if(ctx.fillStyle===first) {
        ctx.fillStyle='#040506';const second=ctx.fillStyle;
        ctx.fillStyle=paint;
        if(ctx.fillStyle===second) throw new TypeError('Invalid or unresolved Canvas paint: '+paint);
      }
      resolved?.push(ctx.fillStyle);
    }
    setFont(ctx,s.theme.font);
    resolved?.push(ctx.font);
  } finally {ctx.restore();}
}
function render(canvas:HTMLCanvasElement,scene:RenderScene,pixelRatio:number,cachePaths:boolean,previous?:PathCache,prefix?:RasterPrefixDraw):PathCache|undefined {
  const [width,height]=backingSize(scene,pixelRatio);
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Canvas 2D context is unavailable');
  checkPaints(ctx,scene);
  const sx=width/scene.width,sy=height/scene.height,clip=renderClip(scene,sx,sy);
  const candidate=cachePaths?preparePaths(canvas,scene,previous,clip):undefined;
  if(canvas.width!==width||canvas.height!==height) {canvas.width=width;canvas.height=height;}
  else if(typeof ctx.reset==='function') ctx.reset();
  else canvas.width=width; // reset all state, including existing clipping

  let start=0;
  if(prefix?.image){
    if(restoreRasterPrefix(ctx,prefix.image,width,height)){
      start=prefix.end;prefix.captured=prefix.image;
    }else{
      // A host transfer might fail after touching the backing. Discard
      // the checkpoint and start the ordinary complete draw from reset.
      if(typeof ctx.reset==='function')ctx.reset();else canvas.width=width;
    }
  }
  ctx.save();
  try {
    ctx.setTransform(sx,0,0,sy,0,0);
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.setLineDash([]);ctx.lineCap='butt';ctx.lineJoin='round';
    // Resizing, reset(), and the width-reset fallback all clear the
    // entire backing bitmap. A transformed clearRect here is redundant.
    if(start===0){
    ctx.fillStyle=scene.theme.background;ctx.fillRect(0,0,scene.width,scene.height);
    if(scene.coordinateSystem==='cartesian')axes(ctx,scene);
    }
    ctx.save();
    try {
      ctx.beginPath();ctx.rect(scene.plot.x,scene.plot.y,scene.plot.width,scene.plot.height);ctx.clip();
      for(let i=start;i<scene.marks.length;i++){
        const mark=scene.marks[i]!,path=candidate?.transient?.get(mark);
        renderMark(ctx,mark,path===undefined?candidate?.cache.paths.get(mark):path,clip);
        if(prefix&&!prefix.image&&i+1===prefix.end){
          const image=captureRasterPrefix(ctx,width,height);
          if(image)prefix.captured=image;
        }
      }
    } finally {ctx.restore();}
  } finally {
    // The current path is NOT part of Canvas save/restore state. Release
    // the transient immediate-mode path (or plot clip path) even when
    // drawing failed, without touching the last rendered pixels.
    try{ctx.beginPath();}finally{ctx.restore();}
  }
  return candidate?.cache;
}
export function renderCanvas(canvas:HTMLCanvasElement,scene:RenderScene,pixelRatio=1):void {render(canvas,scene,pixelRatio,false);}
export interface CanvasChartOptions {
  readonly pixelRatio?:number;
  readonly registry?:SeriesRegistry;
  readonly cachePaths?:boolean;
  /** Opt-in same-target raster reuse. Change the token for external visual
   * dependencies (fonts, host state); return undefined to force full draw.
   * The callback must be synchronous and must not mutate the target. */
  readonly rasterRevision?:RasterRevision;
  /** Opt-in opaque sRGB prefix checkpoint, at most 4 MiB per chart.
   * Requires rasterRevision. Unsupported scenes render completely. */
  readonly cacheRasterPrefix?:boolean;
}
const ownedCanvases=new WeakSet<HTMLCanvasElement>();
function chartRenderer(canvas:HTMLCanvasElement,ratio:number,cachePaths:boolean|undefined,rasterRevision?:RasterRevision,cacheRasterPrefix?:boolean):{render(scene:RenderScene):void;destroy():void} {
  if(cachePaths!==undefined&&typeof cachePaths!=='boolean')throw new TypeError('Invalid cachePaths option');
  if(rasterRevision!==undefined&&typeof rasterRevision!=='function')throw new TypeError('Invalid rasterRevision option');
  if(cacheRasterPrefix!==undefined&&typeof cacheRasterPrefix!=='boolean')throw new TypeError('Invalid cacheRasterPrefix option');
  if(cacheRasterPrefix&&rasterRevision===undefined)throw new TypeError('cacheRasterPrefix requires rasterRevision');
  // Option access can synchronously create another owner after the public
  // factory's early check. Acquire here, before host raster setup.
  if(ownedCanvases.has(canvas))throw new Error('Canvas is already owned by a chart');
  ownedCanvases.add(canvas);
  let committed:PathCache|undefined,raster:RasterFrameReuse|undefined;
  try {
    raster=rasterRevision===undefined?undefined:new RasterFrameReuse(canvas,ratio,rasterRevision,checkPaints,cacheRasterPrefix??false);
  } catch(error) {
    ownedCanvases.delete(canvas);throw error;
  }
  const draw=(scene:RenderScene,prefix?:RasterPrefixDraw):void=>{committed=render(canvas,scene,ratio,cachePaths??false,committed,prefix);};
  return {
    render(scene){if(raster)raster.render(scene,prefix=>draw(scene,prefix));else draw(scene);},
    destroy(){committed=undefined;try{raster?.destroy();}finally{ownedCanvases.delete(canvas);}}
  };
}
export function createChart(canvas:HTMLCanvasElement,spec:ChartSpec,options:CanvasChartOptions={}):InspectableChart {
  if(ownedCanvases.has(canvas))throw new Error('Canvas is already owned by a chart');
  const registry=options.registry??createRegistry(),ratio=options.pixelRatio??1;
  return createChartEngine(spec,chartRenderer(canvas,ratio,options.cachePaths,options.rasterRevision,options.cacheRasterPrefix),registry);
}
/** A single radial ring, using the same Canvas ownership as Cartesian charts. */
export function createRadialChart(canvas:HTMLCanvasElement,spec:RadialChartSpec,options:Pick<CanvasChartOptions,'pixelRatio'|'cachePaths'>={}):InspectableChart<RadialChartSpec,RadialScene> {
  if(ownedCanvases.has(canvas))throw new Error('Canvas is already owned by a chart');
  return createRadialChartEngine(spec,chartRenderer(canvas,options.pixelRatio??1,options.cachePaths));
}
export type { Chart, InspectableChart } from './engine.js';
export type {RasterRevision} from './canvas-raster.js';
