import type { Chart, ChartFrame } from './engine.js';
import type { HitResult } from './hit.js';
import { EventHub } from './events.js';

export type ChartTarget=HTMLCanvasElement|SVGSVGElement;
export interface Position {readonly x:number;readonly y:number}
export type InteractionChart=Pick<Chart,'getFrame'|'hitTest'|'on'>;
export type PointerMapper=(client:Position,frame:ChartFrame,target:ChartTarget)=>Position|undefined;
export interface InteractionOptions {readonly tolerance?:number;readonly mapPointer?:PointerMapper}
export interface PointerChartEvent {readonly type:'move'|'select';readonly position:Position;readonly frame:ChartFrame;readonly hit:HitResult|undefined}
export interface InteractionEvents {
  readonly move:PointerChartEvent & {readonly type:'move'};
  readonly select:PointerChartEvent & {readonly type:'select'};
  readonly leave:{readonly type:'leave';readonly reason:'pointer'|'outside'|'update'|'destroy'};
  readonly destroy:{readonly type:'destroy'};
}
export interface InteractionController {
  on<K extends keyof InteractionEvents>(type:K,listener:(event:InteractionEvents[K])=>void):()=>void;
  destroy():void;
}
function point(x:number,y:number):Position|undefined {return Number.isFinite(x)&&Number.isFinite(y)?Object.freeze({x,y}):undefined;}
/** Maps client coordinates to the chart's physical logical pixel coordinates. */
export function mapClientPoint(target:ChartTarget,frame:ChartFrame,client:Position):Position|undefined {
  if(!Number.isFinite(client.x)||!Number.isFinite(client.y))return undefined;
  if(target.localName==='svg'){
    const rect=target.getBoundingClientRect();
    if(!(rect.width>0&&rect.height>0))return undefined;
    const matrix=(target as SVGSVGElement).getScreenCTM();
    if(!matrix||matrix.is2D===false)return undefined;
    try{const m=matrix.inverse();return point(m.a*client.x+m.c*client.y+m.e,m.b*client.x+m.d*client.y+m.f);}catch{return undefined;}
  }
  const style=target.ownerDocument.defaultView?.getComputedStyle(target);
  if(!style)return undefined;
  const rect=target.getBoundingClientRect();
  if(!(rect.width>0&&rect.height>0))return undefined;
  const px=(value:string):number=>Number.parseFloat(value);
  const left=px(style.paddingLeft)+px(style.borderLeftWidth),right=px(style.paddingRight)+px(style.borderRightWidth);
  const top=px(style.paddingTop)+px(style.borderTopWidth),bottom=px(style.paddingBottom)+px(style.borderBottomWidth);
  const borderBox=style.boxSizing==='border-box';
  const w=px(style.width)+(borderBox?0:left+right),h=px(style.height)+(borderBox?0:top+bottom);
  const contentWidth=w-left-right,contentHeight=h-top-bottom;
  if(!(Number.isFinite(w)&&Number.isFinite(h)&&contentWidth>0&&contentHeight>0))return undefined;
  return point((((client.x-rect.left)/rect.width)*w-left)/contentWidth*frame.width,(((client.y-rect.top)/rect.height)*h-top)/contentHeight*frame.height);
}
function throwErrors(errors:readonly unknown[],message:string):void {if(errors.length)throw new AggregateError(errors,message);}

/** Optional DOM events; owns no chart or target, and never redraws a scene. */
export function attachInteractions(chart:InteractionChart,target:ChartTarget,options:InteractionOptions={}):InteractionController {
  const tolerance=options.tolerance??6,mapper=options.mapPointer??((client,frame,element)=>mapClientPoint(element,frame,client));
  if(!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid interaction tolerance');
  if(typeof mapper!=='function')throw new TypeError('Invalid pointer mapper');
  if(!chart.getFrame().hitTesting)throw new Error('Hit testing must be enabled');
  const events=new EventHub<InteractionEvents>(),cleanups:(()=>void)[]=[];
  let active=true,inside=false,generation=0;
  function leave(reason:InteractionEvents['leave']['reason']):unknown[]{
    generation++;if(!inside)return [];inside=false;return events.emit('leave',Object.freeze({type:'leave',reason}));
  }
  function handle(type:'move'|'select',event:MouseEvent):void {
    if(!active)return;
    const revision=++generation,frame=chart.getFrame();
    if(!frame.hitTesting)return;
    const mapped=mapper(Object.freeze({x:event.clientX,y:event.clientY}),frame,target);
    // A user mapper may synchronously update or destroy the chart. Discard its stale result.
    if(!active||generation!==revision||chart.getFrame()!==frame)return;
    const position=mapped&&point(mapped.x,mapped.y),p=frame.plot;
    if(!position||position.x<p.x||position.x>p.x+p.width||position.y<p.y||position.y>p.y+p.height){
      if(type==='move')throwErrors(leave('outside'),'Pointer leave listeners failed');return;
    }
    const hit=chart.hitTest(position.x,position.y,tolerance);
    if(type==='move'){
      inside=true;throwErrors(events.emit('move',Object.freeze({type:'move',position,frame,hit})),'Pointer move listeners failed');
    }else throwErrors(events.emit('select',Object.freeze({type:'select',position,frame,hit})),'Pointer select listeners failed');
  }
  function move(e:Event):void {const event=e as PointerEvent;if(event.isPrimary!==false)handle('move',event);}
  function exit(e:Event):void {if((e as PointerEvent).isPrimary!==false)throwErrors(leave('pointer'),'Pointer leave listeners failed');}
  function select(e:Event):void {const event=e as MouseEvent;if(event.button===0&&(event as PointerEvent).isPrimary!==false)handle('select',event);}
  function destroy():void {
    if(!active)return;active=false;
    const errors:unknown[]=[];
    try{
      for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
      errors.push(...leave('destroy'),...events.emit('destroy',Object.freeze({type:'destroy'})));
    }finally{events.clear();}
    throwErrors(errors,'Interaction cleanup failed');
  }
  try {
    cleanups.push(chart.on('update',()=>throwErrors(leave('update'),'Pointer leave listeners failed')));
    cleanups.push(chart.on('destroy',destroy));
    for(const [type,listener] of [['pointermove',move],['pointerleave',exit],['pointercancel',exit],['click',select]] as const){
      target.addEventListener(type,listener);cleanups.push(()=>target.removeEventListener(type,listener));
    }
  }catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Interaction initialization and cleanup failed');}throw error;}
  return Object.freeze({on<K extends keyof InteractionEvents>(type:K,listener:(event:InteractionEvents[K])=>void):()=>void {
    if(!active)throw new Error('Interaction has been destroyed');
    if(type!=='move'&&type!=='select'&&type!=='leave'&&type!=='destroy')throw new TypeError('Unknown interaction event');
    return events.on(type,listener);
  },destroy});
}

export interface OverlayOptions extends InteractionOptions {
  readonly crosshair?:'none'|'x'|'y'|'both';
  readonly tooltip?:boolean;
  readonly formatTooltip?:(hit:HitResult)=>string;
}
function defaultTooltip(hit:HitResult):string {
  const s=hit.source;
  if(s.kind==='radial')return `${s.datum.label??s.datum.id}: ${s.datum.value}`;
  return `${s.seriesId}\nx: ${s.point.x}\ny: ${s.point.y}${s.point.size===undefined?'':`\nsize: ${s.point.size}`}`;
}
/** Requires an aligned, positioned root; use raw events for custom layouts. */
export function mountChartOverlay(chart:InteractionChart,target:ChartTarget,root:HTMLElement,options:OverlayOptions={}):InteractionController {
  const crosshair=options.crosshair??'both',showTooltip=options.tooltip??true,format=options.formatTooltip??defaultTooltip;
  if(!['none','x','y','both'].includes(crosshair)||typeof showTooltip!=='boolean'||typeof format!=='function')throw new TypeError('Invalid overlay options');
  const doc=root.ownerDocument,overlay=doc.createElement('div'),vertical=doc.createElement('div'),horizontal=doc.createElement('div'),tip=doc.createElement('div');
  overlay.setAttribute('data-plotjs-role','overlay');overlay.setAttribute('aria-hidden','true');
  Object.assign(overlay.style,{position:'absolute',inset:'0',pointerEvents:'none',overflow:'hidden'});
  const line={position:'absolute',pointerEvents:'none'};
  Object.assign(vertical.style,line,{width:'0',borderLeft:'1px dashed var(--plotjs-crosshair-color, #64748b)'});
  Object.assign(horizontal.style,line,{height:'0',borderTop:'1px dashed var(--plotjs-crosshair-color, #64748b)'});
  Object.assign(tip.style,{position:'absolute',padding:'8px 10px',border:'1px solid var(--plotjs-tooltip-border, #64748b)',borderRadius:'4px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxWidth:'calc(50% - 20px)',boxSizing:'border-box',font:'var(--plotjs-tooltip-font, 12px system-ui, sans-serif)'});
  overlay.append(vertical,horizontal,tip);
  let revision=0;
  function hide():void {revision++;vertical.hidden=true;horizontal.hidden=true;tip.hidden=true;tip.textContent='';}
  hide();
  const binding=attachInteractions(chart,target,options);
  try {
    root.append(overlay);
    binding.on('leave',hide);binding.on('destroy',()=>{hide();overlay.remove();});
    binding.on('move',({position,frame,hit})=>{
      const token=++revision,p=frame.plot,x=position.x/frame.width*100,y=position.y/frame.height*100;
      const cart=frame.coordinateSystem==='cartesian';
      vertical.hidden=!cart||(crosshair!=='x'&&crosshair!=='both');
      horizontal.hidden=!cart||(crosshair!=='y'&&crosshair!=='both');
      Object.assign(vertical.style,{left:`${x}%`,top:`${p.y/frame.height*100}%`,height:`${p.height/frame.height*100}%`});
      Object.assign(horizontal.style,{top:`${y}%`,left:`${p.x/frame.width*100}%`,width:`${p.width/frame.width*100}%`});
      tip.hidden=true;tip.textContent='';
      if(!showTooltip||!hit)return;
      const content=format(hit);
      if(typeof content!=='string')throw new TypeError('Tooltip formatter must return a string');
      // The formatter may destroy/update the chart. Never show a stale tooltip.
      if(token!==revision)return;
      try{if(chart.getFrame()!==frame)return;}catch{return;}
      tip.textContent=content;
      Object.assign(tip.style,{left:`${x}%`,top:`${y}%`,transform:`translate(${x>50?'calc(-100% - 8px)':'8px'}, ${y>50?'calc(-100% - 8px)':'8px'})`,backgroundColor:`var(--plotjs-tooltip-background, ${frame.theme.background})`,color:`var(--plotjs-tooltip-color, ${frame.theme.foreground})`});
      tip.hidden=false;
    });
    return binding;
  }catch(error){
    try{binding.destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Overlay initialization and cleanup failed');}finally{overlay.remove();}
    throw error;
  }
}

export interface LegendController {destroy():void}
/** Read-only legend; owns only its appended list. */
export function mountLegend(chart:Pick<Chart,'getFrame'|'on'>,root:HTMLElement):LegendController {
  const doc=root.ownerDocument,list=doc.createElement('ul');
  list.setAttribute('data-plotjs-role','legend');
  Object.assign(list.style,{display:'flex',flexWrap:'wrap',gap:'var(--plotjs-legend-gap, 12px)',margin:'0',padding:'0',listStyle:'none',font:'var(--plotjs-legend-font, 12px system-ui, sans-serif)'});
  function render(frame:ChartFrame):void {
    const fragment=doc.createDocumentFragment();
    for(const item of frame.legend){
      const li=doc.createElement('li'),swatch=doc.createElement('span'),label=doc.createElement('span');
      Object.assign(li.style,{display:'inline-flex',alignItems:'center',gap:'6px'});
      Object.assign(swatch.style,{display:'inline-block',width:'10px',height:'10px',borderRadius:'2px',backgroundColor:item.color});
      swatch.setAttribute('aria-hidden','true');label.textContent=item.label;li.append(swatch,label);fragment.append(li);
    }
    list.replaceChildren(fragment);
  }
  render(chart.getFrame());
  let active=true;const cleanups:(()=>void)[]=[];
  function destroy():void {
    if(!active)return;active=false;const errors:unknown[]=[];
    for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
    try{list.remove();}catch(error){errors.push(error);}
    throwErrors(errors,'Legend cleanup failed');
  }
  try{root.append(list);cleanups.push(chart.on('update',e=>render(e.frame)));cleanups.push(chart.on('destroy',destroy));}
  catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Legend initialization and cleanup failed');}throw error;}
  return Object.freeze({destroy});
}
