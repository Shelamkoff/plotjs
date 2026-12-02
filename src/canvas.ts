import { createChartEngine, createRadialChartEngine } from './engine.js';
import type { Chart } from './engine.js';
import type { ChartSpec, Scene } from './scene.js';
import type { RadialChartSpec, RadialScene, RenderScene } from './radial.js';
import { createRegistry } from './series.js';
import type { Mark, SeriesRegistry } from './series.js';
import { positive } from './theme.js';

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
  for(const t of s.xTicks) ctx.fillText(t.label,t.position,bottom+s.theme.tickGap);
  ctx.textAlign='right';ctx.textBaseline='middle';
  for(const t of s.yTicks) ctx.fillText(t.label,x-s.theme.tickGap,t.position);
  for(const a of s.valueAxes.slice(1)) {
    if(a.side==='right') {
      ctx.textAlign='left';ctx.textBaseline='middle';
      for(const t of a.ticks)ctx.fillText(t.label,a.position+s.theme.tickGap,t.position);
    } else {
      ctx.textAlign='center';ctx.textBaseline='bottom';
      for(const t of a.ticks)ctx.fillText(t.label,t.position,a.position-s.theme.tickGap);
    }
  }
}
function renderMark(ctx: CanvasRenderingContext2D,mark:Mark):void {
  const coords=mark.coordinates;
  ctx.beginPath();
  if(mark.type==='polyline') {
    ctx.strokeStyle=mark.color;ctx.lineWidth=mark.lineWidth;
    ctx.moveTo(coords[0]!,coords[1]!);
    for(let i=2;i<coords.length;i+=2) ctx.lineTo(coords[i]!,coords[i+1]!);
    ctx.stroke();
  } else if(mark.type==='polygon') {
    ctx.fillStyle=mark.color;ctx.moveTo(coords[0]!,coords[1]!);
    for(let i=2;i<coords.length;i+=2) ctx.lineTo(coords[i]!,coords[i+1]!);
    ctx.closePath();ctx.fill();
  } else if(mark.type==='rects') {
    ctx.fillStyle=mark.color;
    // Draw independently; overlapping bars composite in source order.
    for(let i=0;i<coords.length;i+=4) ctx.fillRect(coords[i]!,coords[i+1]!,coords[i+2]!,coords[i+3]!);
  } else if(mark.type==='sector') {
    ctx.fillStyle=mark.color;
    const x=coords[0]!,y=coords[1]!,inner=coords[2]!,outer=coords[3]!,start=coords[4]!,sweep=coords[5]!,tau=2*Math.PI;
    if(sweep===tau){
      ctx.moveTo(x+outer,y);ctx.arc(x,y,outer,0,tau);ctx.closePath();
      if(inner>0){ctx.moveTo(x+inner,y);ctx.arc(x,y,inner,tau,0,true);ctx.closePath();}
    }else{
      const end=start+sweep;
      ctx.moveTo(x+outer*Math.cos(start),y+outer*Math.sin(start));ctx.arc(x,y,outer,start,end);
      if(inner>0){ctx.lineTo(x+inner*Math.cos(end),y+inner*Math.sin(end));ctx.arc(x,y,inner,end,start,true);}
      else ctx.lineTo(x,y);
      ctx.closePath();
    }
    ctx.fill();
  } else {
    ctx.fillStyle=mark.color;
    const stride=mark.type==='circles'?3:2;
    for(let i=0;i<coords.length;i+=stride){const x=coords[i]!,y=coords[i+1]!,r=mark.type==='circles'?coords[i+2]!:mark.radius;ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,Math.PI*2);}
    ctx.fill();
  }
}
function checkPaints(ctx:CanvasRenderingContext2D,s:RenderScene):void {
  const paints=new Set([s.theme.background,s.theme.foreground,s.theme.grid,s.theme.axis,...s.marks.map(m=>m.color)]);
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
    }
    ctx.font='10px sans-serif';const first=ctx.font;
    ctx.font=s.theme.font;
    if(ctx.font===first) {
      ctx.font='20px serif';const second=ctx.font;
      ctx.font=s.theme.font;
      if(ctx.font===second) throw new TypeError('Invalid Canvas font: '+s.theme.font);
    }
  } finally {ctx.restore();}
}
export function renderCanvas(canvas:HTMLCanvasElement,scene:RenderScene,pixelRatio=1):void {
  const [width,height]=backingSize(scene,pixelRatio);
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Canvas 2D context is unavailable');
  checkPaints(ctx,scene);
  if(canvas.width!==width||canvas.height!==height) {canvas.width=width;canvas.height=height;}
  else if(typeof ctx.reset==='function') ctx.reset();
  else canvas.width=width; // reset all state, including existing clipping

  ctx.save();
  try {
    ctx.setTransform(width/scene.width,0,0,height/scene.height,0,0);
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.setLineDash([]);ctx.lineCap='butt';ctx.lineJoin='round';
    ctx.clearRect(0,0,scene.width,scene.height);
    ctx.fillStyle=scene.theme.background;ctx.fillRect(0,0,scene.width,scene.height);
    if(scene.coordinateSystem==='cartesian')axes(ctx,scene);
    ctx.save();
    try {
      ctx.beginPath();ctx.rect(scene.plot.x,scene.plot.y,scene.plot.width,scene.plot.height);ctx.clip();
      for(const mark of scene.marks) renderMark(ctx,mark);
    } finally {ctx.restore();}
  } finally {ctx.restore();}
}
export interface CanvasChartOptions { readonly pixelRatio?:number; readonly registry?:SeriesRegistry }
const ownedCanvases=new WeakSet<HTMLCanvasElement>();
export function createChart(canvas:HTMLCanvasElement,spec:ChartSpec,options:CanvasChartOptions={}):Chart {
  if(ownedCanvases.has(canvas)) throw new Error('Canvas is already owned by a chart');
  const registry=options.registry??createRegistry(),ratio=options.pixelRatio??1;
  ownedCanvases.add(canvas);
  return createChartEngine(spec,{
    render(scene){renderCanvas(canvas,scene,ratio);},
    destroy(){ownedCanvases.delete(canvas);}
  },registry);
}
/** A single radial ring, using the same Canvas ownership as Cartesian charts. */
export function createRadialChart(canvas:HTMLCanvasElement,spec:RadialChartSpec,options:Pick<CanvasChartOptions,'pixelRatio'>={}):Chart<RadialChartSpec,RadialScene> {
  if(ownedCanvases.has(canvas))throw new Error('Canvas is already owned by a chart');
  const ratio=options.pixelRatio??1;
  ownedCanvases.add(canvas);
  return createRadialChartEngine(spec,{render(scene){renderCanvas(canvas,scene,ratio);},destroy(){ownedCanvases.delete(canvas);}});
}
export type { Chart } from './engine.js';
