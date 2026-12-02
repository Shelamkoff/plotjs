import type {Chart,ChartFrame} from './engine.js';
import type {ChartTarget,PointerMapper,Position} from './pointer.js';
import type {Bounds} from './scales.js';
import {mapClientPoint} from './pointer.js';
import {panViewport,zoomViewportAt} from './viewport.js';

export interface DomBinding {destroy():void}
type LifecycleChart=Pick<Chart,'getFrame'|'on'>;
export interface ViewportRequest {readonly reason:'wheel'|'pan';readonly viewport:Bounds;readonly frame:ChartFrame}
export interface ViewportNavigationOptions {
  readonly onChange:(request:ViewportRequest)=>void;
  readonly mapPointer?:PointerMapper;
  readonly wheel?:boolean;
  readonly pan?:boolean;
  /** Exponential zoom sensitivity per wheel pixel; positive and finite. */
  readonly wheelSensitivity?:number;
}
function cleanupAll(cleanups:(()=>void)[],message:string):void {
  const errors:unknown[]=[];
  for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError(errors,message);
}
function rethrowSetup(error:unknown,destroy:()=>void):never {
  try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'DOM binding initialization and cleanup failed');}
  throw error;
}
function inside(p:Position,frame:ChartFrame):boolean {
  const r=frame.plot;return p.x>=r.x&&p.x<=r.x+r.width&&p.y>=r.y&&p.y<=r.y+r.height;
}
/** Controlled logical-X navigation. The caller owns the next spec and its application. */
export function attachViewportNavigation(chart:LifecycleChart,target:ChartTarget,options:ViewportNavigationOptions):DomBinding {
  const wheel=options.wheel??true,pan=options.pan??true,sensitivity=options.wheelSensitivity??.002;
  const onChange=options.onChange,mapper=options.mapPointer??((p,f,t)=>mapClientPoint(t,f,p));
  if(typeof wheel!=='boolean'||typeof pan!=='boolean'||typeof mapper!=='function'||typeof onChange!=='function'||!Number.isFinite(sensitivity)||sensitivity<=0)throw new TypeError('Invalid viewport navigation options');
  if(!chart.getFrame().navigation)throw new TypeError('Viewport navigation requires a Cartesian chart');
  const cleanups:(()=>void)[]=[];
  let active=true,publishing=false,revision=0;
  let drag:{id:number;last:Position}|undefined;
  function endDrag():void {
    const old=drag;drag=undefined;
    if(old&&target.hasPointerCapture(old.id))target.releasePointerCapture(old.id);
  }
  function position(client:Position,frame:ChartFrame):Position|undefined {
    const p=mapper(Object.freeze({...client}),frame,target);
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return undefined;
    return {x:p.x,y:p.y};
  }
  function current(frame:ChartFrame,token:number):boolean{return active&&revision===token&&chart.getFrame()===frame;}
  function along(p:Position,frame:ChartFrame):number{return frame.navigation!.orientation==='horizontal'?p.y:p.x;}
  function publish(reason:ViewportRequest['reason'],viewport:Bounds,frame:ChartFrame,event:Event):void {
    const domain=frame.navigation!.x.domain;
    if(viewport[0]===domain[0]&&viewport[1]===domain[1])return;
    if(event.cancelable)event.preventDefault();
    publishing=true;
    try{onChange(Object.freeze({reason,viewport,frame}));}finally{publishing=false;}
  }
  function onWheel(e:Event):void {
    const event=e as WheelEvent;
    if(!active||publishing||drag||event.defaultPrevented||!Number.isFinite(event.deltaY)||event.deltaY===0)return;
    const frame=chart.getFrame(),axis=frame.navigation?.x;if(!axis)return;
    const token=++revision,p=position({x:event.clientX,y:event.clientY},frame);
    if(!p||!current(frame,token)||!inside(p,frame))return;
    const range=axis.range,anchor=Math.max(0,Math.min(1,(along(p,frame)-range[0])/(range[1]-range[0])));
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?frame.height:1);
    const plot=frame.plot,horizontal=frame.navigation!.orientation==='horizontal';
    const nextAnchor=Math.max(0,Math.min(1,(along(p,frame)-(horizontal?plot.y:plot.x))/(horizontal?plot.height:plot.width)));
    publish('wheel',zoomViewportAt(axis,Math.exp(Math.max(-4,Math.min(4,-delta*sensitivity))),anchor,nextAnchor),frame,event);
  }
  function onDown(e:Event):void {
    const event=e as PointerEvent;
    if(!active||publishing||drag||event.defaultPrevented||event.isPrimary===false||event.button!==0||!Number.isInteger(event.pointerId))return;
    const frame=chart.getFrame();if(!frame.navigation)return;
    const token=++revision,client={x:event.clientX,y:event.clientY},p=position(client,frame);
    if(!p||!current(frame,token)||!inside(p,frame))return;
    target.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,last:client};
    if(event.cancelable)event.preventDefault();
  }
  function onMove(e:Event):void {
    const event=e as PointerEvent,old=drag;
    if(!active||publishing||!old||event.pointerId!==old.id)return;
    const frame=chart.getFrame(),axis=frame.navigation?.x;if(!axis){endDrag();return;}
    const token=++revision,client={x:event.clientX,y:event.clientY},before=position(old.last,frame);
    if(!before||!current(frame,token)||drag!==old)return;
    const after=position(client,frame);
    if(!after||!current(frame,token)||drag!==old)return;
    const delta=(along(before,frame)-along(after,frame))/(axis.range[1]-axis.range[0]);
    if(!Number.isFinite(delta))return;
    old.last=client;
    publish('pan',panViewport(axis,delta),frame,event);
  }
  function onEnd(e:Event):void {if(drag?.id===(e as PointerEvent).pointerId){revision++;endDrag();}}
  function destroy():void {
    if(!active)return;active=false;revision++;
    cleanups.unshift(endDrag);cleanupAll(cleanups,'Viewport binding cleanup failed');
  }
  function listen(type:string,listener:EventListener,opts?:AddEventListenerOptions):void {
    target.addEventListener(type,listener,opts);cleanups.push(()=>target.removeEventListener(type,listener,opts));
  }
  try{
    cleanups.push(chart.on('update',()=>{revision++;if(!publishing)endDrag();}));
    cleanups.push(chart.on('destroy',destroy));
    if(wheel)listen('wheel',onWheel,{passive:false});
    if(pan){listen('pointerdown',onDown);listen('pointermove',onMove);listen('pointerup',onEnd);listen('pointercancel',onEnd);listen('lostpointercapture',onEnd);}
  }catch(error){rethrowSetup(error,destroy);}
  return Object.freeze({destroy});
}

export interface SizeRequest {readonly width:number;readonly height:number}
/** Observe an independently sized content box; does not mutate the chart or element. */
export function observeChartSize(chart:LifecycleChart,element:Element,onResize:(size:SizeRequest)=>void):DomBinding {
  if(typeof onResize!=='function')throw new TypeError('Invalid resize callback');
  chart.getFrame();
  const view=element.ownerDocument.defaultView as (Window&{ResizeObserver?:typeof ResizeObserver})|null;
  const Observer=view?.ResizeObserver;
  if(typeof Observer!=='function')throw new Error('ResizeObserver is unavailable');
  let active=true,last:SizeRequest|undefined;
  const cleanups:(()=>void)[]=[];
  function destroy():void {if(!active)return;active=false;cleanupAll(cleanups,'Resize binding cleanup failed');}
  try{
    const observer=new Observer(entries=>{
      if(!active)return;
      const entry=entries.find(e=>e.target===element);if(!entry)return;
      const {width,height}=entry.contentRect;
      if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||(last?.width===width&&last.height===height))return;
      last=Object.freeze({width,height});onResize(last);
    });
    cleanups.push(()=>observer.disconnect());cleanups.push(chart.on('destroy',destroy));observer.observe(element);
  }catch(error){rethrowSetup(error,destroy);}
  return Object.freeze({destroy});
}
