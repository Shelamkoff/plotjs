import type {Chart,ChartFrame} from './engine.js';
import type {ChartTarget,PointerMapper,Position} from './pointer.js';
import type {Bounds} from './scales.js';
import {mapClientPoint} from './pointer.js';
import {panViewport,solveViewportPan,solveViewportZoom,zoomViewportAt} from './viewport.js';
import type {ViewportPanResult,ViewportZoomResult} from './viewport.js';

export interface DomBinding {destroy():void}
type LifecycleChart=Pick<Chart,'getFrame'|'on'>;
export interface ViewportRequest {readonly reason:'wheel'|'pan';readonly viewport:Bounds;readonly frame:ChartFrame;readonly zoom?:ViewportZoomResult;readonly pan?:ViewportPanResult}
export interface ViewportNavigationOptions {
  readonly onChange:(request:ViewportRequest)=>void;
  readonly mapPointer?:PointerMapper;
  readonly wheel?:boolean;
  readonly pan?:boolean;
  /** Exponential zoom sensitivity per wheel pixel; positive and finite. */
  readonly wheelSensitivity?:number;
  /** Predict the exact next logical-X range for a proposed viewport.
   * Optional; return undefined to cancel. Must not commit an update. */
  readonly previewZoomRange?:(viewport:Bounds,frame:ChartFrame)=>Bounds|undefined;
  /** Create one range predictor lazily for a wheel gesture. Mutually
   * exclusive with previewZoomRange; undefined cancels the proposal. */
  readonly prepareZoomRange?:(frame:ChartFrame)=>((viewport:Bounds)=>Bounds|undefined)|undefined;
  /** Optional synchronous prediction for one pointer-move proposal. */
  readonly previewPanRange?:(viewport:Bounds,frame:ChartFrame)=>Bounds|undefined;
  /** Create a predictor lazily for each changed pointer move; mutually
   * exclusive with previewPanRange. Undefined cancels the proposal. */
  readonly preparePanRange?:(frame:ChartFrame)=>((viewport:Bounds)=>Bounds|undefined)|undefined;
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
interface NavigationOwner {readonly chart:LifecycleChart;readonly target:ChartTarget;readonly mapper:PointerMapper;readonly onChange:ViewportNavigationOptions['onChange'];readonly sensitivity:number;readonly previewZoomRange:ViewportNavigationOptions['previewZoomRange'];readonly prepareZoomRange:ViewportNavigationOptions['prepareZoomRange'];readonly previewPanRange:ViewportNavigationOptions['previewPanRange'];readonly preparePanRange:ViewportNavigationOptions['preparePanRange']}
/** Controlled logical-X navigation. The caller owns the next spec and its application. */
export function attachViewportNavigation(chart:LifecycleChart,target:ChartTarget,options:ViewportNavigationOptions):DomBinding {
  const wheel=options.wheel??true,pan=options.pan??true,sensitivity=options.wheelSensitivity??.002;
  const onChange=options.onChange,mapper=options.mapPointer??((p,f,t)=>mapClientPoint(t,f,p));
  if(typeof wheel!=='boolean'||typeof pan!=='boolean'||typeof mapper!=='function'||typeof onChange!=='function'||!Number.isFinite(sensitivity)||sensitivity<=0)throw new TypeError('Invalid viewport navigation options');
  const preview=options.previewZoomRange,prepare=options.prepareZoomRange;
  if(preview!==undefined&&typeof preview!=='function'||prepare!==undefined&&typeof prepare!=='function')throw new TypeError('Invalid zoom range preview');
  if(preview!==undefined&&prepare!==undefined)throw new TypeError('Choose either a prepared or direct zoom range preview');
  const panPreview=options.previewPanRange,panPrepare=options.preparePanRange;
  if(panPreview!==undefined&&typeof panPreview!=='function'||panPrepare!==undefined&&typeof panPrepare!=='function')throw new TypeError('Invalid pan range preview');
  if(panPreview!==undefined&&panPrepare!==undefined)throw new TypeError('Choose either a prepared or direct pan range preview');
  if(!chart.getFrame().navigation)throw new TypeError('Viewport navigation requires a Cartesian chart');
  const previewZoomRange=preview===undefined?undefined:Function.prototype.bind.call(preview,options) as NonNullable<ViewportNavigationOptions['previewZoomRange']>;
  const prepareZoomRange=prepare===undefined?undefined:Function.prototype.bind.call(prepare,options) as NonNullable<ViewportNavigationOptions['prepareZoomRange']>;
  const previewPanRange=panPreview===undefined?undefined:Function.prototype.bind.call(panPreview,options) as NonNullable<ViewportNavigationOptions['previewPanRange']>;
  const preparePanRange=panPrepare===undefined?undefined:Function.prototype.bind.call(panPrepare,options) as NonNullable<ViewportNavigationOptions['preparePanRange']>;
  return bindNavigation({chart,target,mapper,onChange,sensitivity,previewZoomRange,prepareZoomRange,previewPanRange,preparePanRange},wheel,pan);
}
function bindNavigation(owner:NavigationOwner|undefined,wheel:boolean,pan:boolean):DomBinding {
  const cleanups:(()=>void)[]=[];
  let publishing=false,previewing=false,revision=0;
  let drag:{id:number;last:Position}|undefined;
  function endDrag(target:ChartTarget):void {
    const old=drag;drag=undefined;
    if(old&&target.hasPointerCapture(old.id))target.releasePointerCapture(old.id);
  }
  function position(owned:NavigationOwner,client:Position,frame:ChartFrame):Position|undefined {
    const p=owned.mapper(Object.freeze({...client}),frame,owned.target);
    if(!p)return undefined;
    const {x,y}=p;
    return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:undefined;
  }
  function current(owned:NavigationOwner,frame:ChartFrame,token:number):boolean{return owner===owned&&revision===token&&owned.chart.getFrame()===frame;}
  function along(p:Position,frame:ChartFrame):number{return frame.navigation!.orientation==='horizontal'?p.y:p.x;}
  /** Prediction is not publication: an external update during a pan
   * preview cancels capture, while an accepted onChange may keep it. */
  function withRangePreview<T>(owned:NavigationOwner,frame:ChartFrame,token:number,reason:'zoom'|'pan',valid:()=>boolean,
    preview:ViewportNavigationOptions['previewZoomRange'],prepare:ViewportNavigationOptions['prepareZoomRange'],
    solve:(predict:(viewport:Bounds)=>Bounds|undefined)=>T):T {
    let prepared:((viewport:Bounds)=>Bounds|undefined)|undefined;
    previewing=true;
    try{
      return solve(viewport=>{
        if(!current(owned,frame,token)||!valid())return undefined;
        if(prepare!==undefined&&prepared===undefined){
          prepared=prepare(frame);
          if(!current(owned,frame,token)||!valid()||prepared===undefined)return undefined;
          if(typeof prepared!=='function')throw new TypeError('Invalid prepared '+reason+' range predictor');
        }
        const range=prepared===undefined?preview!(viewport,frame):prepared(viewport);
        return current(owned,frame,token)&&valid()?range:undefined;
      });
    }finally{previewing=false;}
  }
  function publish(owned:NavigationOwner,reason:ViewportRequest['reason'],viewport:Bounds,frame:ChartFrame,event:Event,details?:Pick<ViewportRequest,'zoom'|'pan'>):void {
    const domain=frame.navigation!.x.domain;
    if(viewport[0]===domain[0]&&viewport[1]===domain[1])return;
    if(event.cancelable)event.preventDefault();
    publishing=true;
    try{if(owner===owned)owned.onChange(Object.freeze({reason,viewport,frame,...details}));}finally{publishing=false;}
  }
  function onWheel(e:Event):void {
    const event=e as WheelEvent,owned=owner;
    if(!owned||publishing||previewing||drag||event.defaultPrevented||!Number.isFinite(event.deltaY)||event.deltaY===0)return;
    const frame=owned.chart.getFrame(),axis=frame.navigation?.x;if(!axis)return;
    const token=++revision,p=position(owned,{x:event.clientX,y:event.clientY},frame);
    if(!p||!current(owned,frame,token)||!inside(p,frame))return;
    const range=axis.range,anchor=Math.max(0,Math.min(1,(along(p,frame)-range[0])/(range[1]-range[0])));
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?frame.height:1);
    const plot=frame.plot,horizontal=frame.navigation!.orientation==='horizontal';
    const nextStart=horizontal?plot.y:plot.x,nextSpan=horizontal?plot.height:plot.width;
    const factor=Math.exp(Math.max(-4,Math.min(4,-delta*owned.sensitivity)));
    const preview=owned.previewZoomRange,prepare=owned.prepareZoomRange;
    if(preview!==undefined||prepare!==undefined){
      const zoom=withRangePreview(owned,frame,token,'zoom',()=>true,preview,prepare,predict=>
        solveViewportZoom(axis,factor,{position:along(p,frame),nextRange:[nextStart,nextStart+nextSpan],previewRange:predict}));
      if(zoom!==undefined&&current(owned,frame,token))publish(owned,'wheel',zoom.viewport,frame,event,{zoom});
      return;
    }
    const nextAnchor=Math.max(0,Math.min(1,(along(p,frame)-nextStart)/nextSpan));
    publish(owned,'wheel',zoomViewportAt(axis,factor,anchor,nextAnchor),frame,event);
  }
  function onDown(e:Event):void {
    const event=e as PointerEvent,owned=owner;
    if(!owned||publishing||previewing||drag||event.defaultPrevented||event.isPrimary===false||event.button!==0||!Number.isInteger(event.pointerId))return;
    const frame=owned.chart.getFrame();if(!frame.navigation)return;
    const token=++revision,client={x:event.clientX,y:event.clientY},p=position(owned,client,frame);
    if(!p||!current(owned,frame,token)||!inside(p,frame))return;
    const target=owned.target,id=event.pointerId,candidate={id,last:client};
    drag=candidate;
    function releaseStale():void {
      if(drag===candidate)endDrag(target);
      else if(drag?.id!==id&&target.hasPointerCapture(id))target.releasePointerCapture(id);
    }
    try{target.setPointerCapture(id);}catch(error){
      try{releaseStale();}catch(cleanup){throw new AggregateError([error,cleanup],'Pointer capture and cleanup failed');}
      throw error;
    }
    // A custom host may reenter while setting capture. A stale down
    // event cannot leave capture attached after destruction or an update.
    if(drag!==candidate||!current(owned,frame,token)){
      releaseStale();return;
    }
    if(event.cancelable)event.preventDefault();
  }
  function onMove(e:Event):void {
    const event=e as PointerEvent,old=drag,owned=owner;
    if(!owned||publishing||previewing||!old||event.pointerId!==old.id)return;
    const frame=owned.chart.getFrame(),axis=frame.navigation?.x;if(!axis){endDrag(owned.target);return;}
    const token=++revision,client={x:event.clientX,y:event.clientY},before=position(owned,old.last,frame);
    if(!before||!current(owned,frame,token)||drag!==old)return;
    const after=position(owned,client,frame);
    if(!after||!current(owned,frame,token)||drag!==old)return;
    const sourcePosition=along(before,frame),targetPosition=along(after,frame);
    const delta=(sourcePosition-targetPosition)/(axis.range[1]-axis.range[0]);
    if(!Number.isFinite(delta))return;
    const preview=owned.previewPanRange,prepare=owned.preparePanRange;
    if(preview!==undefined||prepare!==undefined){
      if(delta===0){old.last=client;return;}
      const plot=frame.plot,horizontal=frame.navigation!.orientation==='horizontal';
      const start=horizontal?plot.y:plot.x,span=horizontal?plot.height:plot.width;
      const pan=withRangePreview(owned,frame,token,'pan',()=>drag===old,preview,prepare,predict=>
        solveViewportPan(axis,{sourcePosition,targetPosition,nextRange:[start,start+span],previewRange:predict}));
      if(pan===undefined||!current(owned,frame,token)||drag!==old)return;
      old.last=client;
      publish(owned,'pan',pan.viewport,frame,event,{pan});
      return;
    }
    old.last=client;
    publish(owned,'pan',panViewport(axis,delta),frame,event);
  }
  function onEnd(e:Event):void {if(owner&&drag?.id===(e as PointerEvent).pointerId){revision++;endDrag(owner.target);}}
  function destroy():void {
    const owned=owner;if(!owned)return;owner=undefined;revision++;
    cleanups.unshift(()=>endDrag(owned.target));cleanupAll(cleanups,'Viewport binding cleanup failed');
  }
  function listen(type:string,listener:EventListener,opts?:AddEventListenerOptions):void {
    const target=owner!.target;
    target.addEventListener(type,listener,opts);cleanups.push(()=>target.removeEventListener(type,listener,opts));
  }
  try{
    cleanups.push(owner!.chart.on('update',()=>{if(owner){revision++;if(!publishing)endDrag(owner.target);}}));
    cleanups.push(owner!.chart.on('destroy',destroy));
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
  return bindResize({chart,element,onResize,Observer});
}
interface ResizeOwner {readonly chart:LifecycleChart;readonly element:Element;readonly onResize:(size:SizeRequest)=>void;readonly Observer:typeof ResizeObserver}
function bindResize(owner:ResizeOwner|undefined):DomBinding {
  let last:SizeRequest|undefined;
  const cleanups:(()=>void)[]=[];
  function destroy():void {if(!owner)return;owner=undefined;last=undefined;cleanupAll(cleanups,'Resize binding cleanup failed');}
  function resized(entries:ResizeObserverEntry[]):void {
    const owned=owner;if(!owned)return;
    const entry=entries.find(e=>e.target===owned.element);if(!entry)return;
    const {width,height}=entry.contentRect;
    if(owner!==owned||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||(last?.width===width&&last.height===height))return;
    last=Object.freeze({width,height});owned.onResize(last);
  }
  try{
    const observer=new owner!.Observer(resized);
    cleanups.push(()=>observer.disconnect());cleanups.push(owner!.chart.on('destroy',destroy));observer.observe(owner!.element);
  }catch(error){rethrowSetup(error,destroy);}
  return Object.freeze({destroy});
}
