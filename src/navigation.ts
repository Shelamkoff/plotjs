import type {Chart,ChartFrame} from './engine.js';
import type {ChartTarget,PointerMapper,Position} from './pointer.js';
import type {Bounds} from './scales.js';
import {mapClientPoint} from './pointer.js';
import {installOwnedResource,subscribeOwned} from './dom-lifecycle.js';
import {panViewport,solveViewportPan,solveViewportPinch,solveViewportZoom,zoomViewportAt} from './viewport.js';
import type {ViewportPanResult,ViewportPinchResult,ViewportZoomResult} from './viewport.js';

export interface DomBinding {destroy():void}
type LifecycleChart=Pick<Chart,'getFrame'|'on'>;
export interface ViewportRequest {readonly reason:'wheel'|'pan'|'pinch';readonly viewport:Bounds;readonly frame:ChartFrame;readonly zoom?:ViewportZoomResult;readonly pan?:ViewportPanResult;readonly pinch?:ViewportPinchResult}
export interface ViewportNavigationOptions {
  readonly onChange:(request:ViewportRequest)=>void;
  readonly mapPointer?:PointerMapper;
  readonly wheel?:boolean;
  readonly pan?:boolean;
  /** Opt-in two-touch logical-X navigation (default false). */
  readonly pinch?:boolean;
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
  /** Optional synchronous final-range prediction for pinch moves. */
  readonly previewPinchRange?:(viewport:Bounds,frame:ChartFrame)=>Bounds|undefined;
  /** Lazy predictor per changed pinch move; mutually exclusive with
   * previewPinchRange. Undefined cancels the proposal. */
  readonly preparePinchRange?:(frame:ChartFrame)=>((viewport:Bounds)=>Bounds|undefined)|undefined;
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
interface NavigationOwner {readonly chart:LifecycleChart;readonly target:ChartTarget;readonly mapper:PointerMapper;readonly onChange:ViewportNavigationOptions['onChange'];readonly sensitivity:number;readonly previewZoomRange:ViewportNavigationOptions['previewZoomRange'];readonly prepareZoomRange:ViewportNavigationOptions['prepareZoomRange'];readonly previewPanRange:ViewportNavigationOptions['previewPanRange'];readonly preparePanRange:ViewportNavigationOptions['preparePanRange'];readonly previewPinchRange:ViewportNavigationOptions['previewPinchRange'];readonly preparePinchRange:ViewportNavigationOptions['preparePinchRange']}
interface Contact {readonly id:number;readonly touch:boolean;last:Position;current:Position}
interface PointerGesture {readonly first:Contact;readonly second:Contact|undefined}
function contacts(gesture:PointerGesture):readonly Contact[] {return gesture.second===undefined?[gesture.first]:[gesture.first,gesture.second];}
function contactFor(gesture:PointerGesture|undefined,id:number):Contact|undefined {
  if(gesture===undefined)return undefined;
  return gesture.first.id===id?gesture.first:gesture.second?.id===id?gesture.second:undefined;
}
function rebase(gesture:PointerGesture):void {for(const contact of contacts(gesture))contact.last=contact.current;}
const MIN_PINCH_DISTANCE=1;
function pinchDistance(a:Position,b:Position):number {return Math.hypot(a.x-b.x,a.y-b.y);}
function midpoint(a:number,b:number):number {return a/2+b/2;}
/** Controlled logical-X navigation. The caller owns the next spec and its application. */
export function attachViewportNavigation(chart:LifecycleChart,target:ChartTarget,options:ViewportNavigationOptions):DomBinding {
  const wheel=options.wheel??true,pan=options.pan??true,pinch=options.pinch===undefined?false:options.pinch,sensitivity=options.wheelSensitivity??.002;
  const onChange=options.onChange,mapper=options.mapPointer??((p,f,t)=>mapClientPoint(t,f,p));
  if(typeof wheel!=='boolean'||typeof pan!=='boolean'||typeof pinch!=='boolean'||typeof mapper!=='function'||typeof onChange!=='function'||!Number.isFinite(sensitivity)||sensitivity<=0)throw new TypeError('Invalid viewport navigation options');
  const preview=options.previewZoomRange,prepare=options.prepareZoomRange;
  if(preview!==undefined&&typeof preview!=='function'||prepare!==undefined&&typeof prepare!=='function')throw new TypeError('Invalid zoom range preview');
  if(preview!==undefined&&prepare!==undefined)throw new TypeError('Choose either a prepared or direct zoom range preview');
  const panPreview=options.previewPanRange,panPrepare=options.preparePanRange;
  if(panPreview!==undefined&&typeof panPreview!=='function'||panPrepare!==undefined&&typeof panPrepare!=='function')throw new TypeError('Invalid pan range preview');
  if(panPreview!==undefined&&panPrepare!==undefined)throw new TypeError('Choose either a prepared or direct pan range preview');
  const pinchPreview=options.previewPinchRange,pinchPrepare=options.preparePinchRange;
  if(pinchPreview!==undefined&&typeof pinchPreview!=='function'||pinchPrepare!==undefined&&typeof pinchPrepare!=='function')throw new TypeError('Invalid pinch range preview');
  if(pinchPreview!==undefined&&pinchPrepare!==undefined)throw new TypeError('Choose either a prepared or direct pinch range preview');
  if(!chart.getFrame().navigation)throw new TypeError('Viewport navigation requires a Cartesian chart');
  const previewZoomRange=preview===undefined?undefined:Function.prototype.bind.call(preview,options) as NonNullable<ViewportNavigationOptions['previewZoomRange']>;
  const prepareZoomRange=prepare===undefined?undefined:Function.prototype.bind.call(prepare,options) as NonNullable<ViewportNavigationOptions['prepareZoomRange']>;
  const previewPanRange=panPreview===undefined?undefined:Function.prototype.bind.call(panPreview,options) as NonNullable<ViewportNavigationOptions['previewPanRange']>;
  const preparePanRange=panPrepare===undefined?undefined:Function.prototype.bind.call(panPrepare,options) as NonNullable<ViewportNavigationOptions['preparePanRange']>;
  const previewPinchRange=pinchPreview===undefined?undefined:Function.prototype.bind.call(pinchPreview,options) as NonNullable<ViewportNavigationOptions['previewPinchRange']>;
  const preparePinchRange=pinchPrepare===undefined?undefined:Function.prototype.bind.call(pinchPrepare,options) as NonNullable<ViewportNavigationOptions['preparePinchRange']>;
  return bindNavigation({chart,target,mapper,onChange,sensitivity,previewZoomRange,prepareZoomRange,previewPanRange,preparePanRange,previewPinchRange,preparePinchRange},wheel,pan,pinch);
}
function bindNavigation(owner:NavigationOwner|undefined,wheel:boolean,pan:boolean,pinch:boolean):DomBinding {
  const cleanups:(()=>void)[]=[];
  let publishing=false,previewing=false,captureBusy=false,revision=0;
  let gesture:PointerGesture|undefined;
  function releaseContacts(target:ChartTarget,items:readonly Contact[]):void {
    const before=captureBusy;captureBusy=true;
    try{cleanupAll(items.map(({id})=>()=>{if(target.hasPointerCapture(id))target.releasePointerCapture(id);}), 'Pointer capture cleanup failed');}
    finally{captureBusy=before;}
  }
  function endGesture(target:ChartTarget):void {
    const old=gesture;gesture=undefined;
    if(old)releaseContacts(target,contacts(old));
  }
  function position(owned:NavigationOwner,client:Position,frame:ChartFrame):Position|undefined {
    const p=owned.mapper(Object.freeze({...client}),frame,owned.target);
    if(!p)return undefined;
    const {x,y}=p;
    return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:undefined;
  }
  function current(owned:NavigationOwner,frame:ChartFrame,token:number):boolean {
    if(owner!==owned||revision!==token)return false;
    // A structural chart can publish an update or destroy the binding during this read.
    const activeFrame=owned.chart.getFrame();
    return activeFrame===frame&&owner===owned&&revision===token;
  }
  function along(p:Position,frame:ChartFrame):number{return frame.navigation!.orientation==='horizontal'?p.y:p.x;}
  /** Prediction is not publication: an external update during a pan
   * preview cancels capture, while an accepted onChange may keep it. */
  function withRangePreview<T>(owned:NavigationOwner,frame:ChartFrame,token:number,reason:'zoom'|'pan'|'pinch',valid:()=>boolean,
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
  function publish(owned:NavigationOwner,reason:ViewportRequest['reason'],viewport:Bounds,frame:ChartFrame,event:Event,details?:Pick<ViewportRequest,'zoom'|'pan'|'pinch'>):void {
    const domain=frame.navigation!.x.domain;
    if(viewport[0]===domain[0]&&viewport[1]===domain[1])return;
    if(event.cancelable)event.preventDefault();
    publishing=true;
    try{if(owner===owned)owned.onChange(Object.freeze({reason,viewport,frame,...details}));}finally{publishing=false;}
  }
  function onWheel(e:Event):void {
    const event=e as WheelEvent,owned=owner;
    if(!owned||publishing||previewing||captureBusy||gesture||event.defaultPrevented)return;
    const frame=owned.chart.getFrame(),axis=frame.navigation?.x;if(!axis)return;
    // Some browsers expose compatibility pixels until deltaMode is read.
    const unit=event.deltaMode===1?16:event.deltaMode===2?frame.height:1;
    const deltaY=event.deltaY;
    if(!Number.isFinite(deltaY)||deltaY===0)return;
    const token=++revision,p=position(owned,{x:event.clientX,y:event.clientY},frame);
    if(!p||!current(owned,frame,token)||!inside(p,frame))return;
    const range=axis.range,anchor=Math.max(0,Math.min(1,(along(p,frame)-range[0])/(range[1]-range[0])));
    const delta=deltaY*unit;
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
    const event=e as PointerEvent,owned=owner,old=gesture;
    if(!owned||publishing||previewing||captureBusy||event.defaultPrevented||event.button!==0||!Number.isInteger(event.pointerId))return;
    const touch=event.pointerType==='touch';
    if(old){
      // A second touch is deliberately allowed to be nonprimary. Never
      // mix mouse/pen with touch or acquire a third pointer.
      if(!pinch||!touch||!old.first.touch||old.second!==undefined||old.first.id===event.pointerId)return;
    }else if(event.isPrimary===false||(!pan&&!(pinch&&touch)))return;
    const frame=owned.chart.getFrame();if(!frame.navigation)return;
    const token=++revision,client={x:event.clientX,y:event.clientY},p=position(owned,client,frame);
    if(!p||!current(owned,frame,token)||gesture!==old||!inside(p,frame))return;
    const target=owned.target,id=event.pointerId,contact:Contact={id,touch,last:client,current:client};
    const candidate:PointerGesture=old?{first:{...old.first,last:old.first.current},second:contact}:{first:contact,second:undefined};
    gesture=candidate;
    function releaseStale():void {
      if(gesture===candidate)endGesture(target);
      else if(contactFor(gesture,id)===undefined)releaseContacts(target,[contact]);
    }
    captureBusy=true;
    try{
      target.setPointerCapture(id);
      // A host may update/destroy/cancel before acquisition returns.
      if(gesture!==candidate||!current(owned,frame,token)){releaseStale();return;}
    }catch(error){
      try{releaseStale();}catch(cleanup){throw new AggregateError([error,cleanup],'Pointer capture and cleanup failed');}
      throw error;
    }finally{captureBusy=false;}
    if(event.cancelable)event.preventDefault();
  }
  function onPinchMove(owned:NavigationOwner,old:PointerGesture,moved:Contact,client:Position,frame:ChartFrame,token:number,event:PointerEvent):void {
    const axis=frame.navigation!.x,second=old.second!;
    const captured=()=>gesture===old&&stillCaptured(owned,old);
    const valid=()=>current(owned,frame,token)&&captured();
    function map(clientPoint:Position):Position|undefined {
      if(!valid())return undefined;
      const p=position(owned,clientPoint,frame);
      return valid()?p:undefined;
    }
    const a=map(old.first.last);if(!a)return;
    const b=map(second.last);if(!b)return;
    const c=map(moved===old.first?client:old.first.current);if(!c)return;
    const d=map(moved===second?client:second.current);if(!d)return;
    // Keep observed contacts even when the candidate is cancelled. Their
    // accepted baselines remain unchanged until successful evaluation.
    moved.current=client;
    const before=pinchDistance(a,b),after=pinchDistance(c,d);
    if(!Number.isFinite(before)||!Number.isFinite(after)||before<MIN_PINCH_DISTANCE||after<MIN_PINCH_DISTANCE){rebase(old);return;}
    const sourcePosition=midpoint(along(a,frame),along(b,frame)),targetPosition=midpoint(along(c,frame),along(d,frame));
    const factor=Math.max(Math.exp(-4),Math.min(Math.exp(4),after/before));
    if(factor===1&&sourcePosition===targetPosition){rebase(old);return;}
    const plot=frame.plot,horizontal=frame.navigation!.orientation==='horizontal';
    const start=horizontal?plot.y:plot.x,span=horizontal?plot.height:plot.width,nextRange:Bounds=[start,start+span];
    const preview=owned.previewPinchRange,prepare=owned.preparePinchRange;
    const solve=(predict:(viewport:Bounds)=>Bounds|undefined)=>solveViewportPinch(axis,factor,{sourcePosition,targetPosition,nextRange,previewRange:predict});
    const result=preview!==undefined||prepare!==undefined
      ?withRangePreview(owned,frame,token,'pinch',captured,preview,prepare,solve)
      :solve(()=>nextRange);
    if(result===undefined||!valid())return;
    rebase(old);
    publish(owned,'pinch',result.viewport,frame,event,{pinch:result});
  }
  function stillCaptured(owned:NavigationOwner,old:PointerGesture):boolean {
    // Capture can be released before its native acquisition is processed
    // or within a synchronous mapper/predictor. The loss notification can
    // be absent or arrive after the current move. If a host cannot answer
    // the query, keep the existing event policy.
    captureBusy=true;
    try{
      for(const {id} of contacts(old)){
        let captured:boolean|undefined;
        try{captured=owned.target.hasPointerCapture(id);}catch{/* Unavailable native capture query. */}
        if(owner!==owned||gesture!==old)return false;
        if(captured===false){revision++;endGesture(owned.target);return false;}
      }
      return true;
    }finally{captureBusy=false;}
  }
  function onMove(e:Event):void {
    const event=e as PointerEvent,old=gesture,owned=owner;
    if(!owned||publishing||previewing||captureBusy||!old)return;
    const moved=contactFor(old,event.pointerId);if(!moved||!stillCaptured(owned,old))return;
    const frame=owned.chart.getFrame(),axis=frame.navigation?.x;if(!axis){endGesture(owned.target);return;}
    const token=++revision,client={x:event.clientX,y:event.clientY};
    if(old.second){onPinchMove(owned,old,moved,client,frame,token,event);return;}
    const captured=()=>gesture===old&&stillCaptured(owned,old);
    const valid=()=>current(owned,frame,token)&&captured();
    const before=position(owned,moved.last,frame);
    if(!valid()||!before)return;
    const after=position(owned,client,frame);
    if(!valid()||!after)return;
    moved.current=client;
    if(!pan){moved.last=client;return;}
    const sourcePosition=along(before,frame),targetPosition=along(after,frame);
    const delta=(sourcePosition-targetPosition)/(axis.range[1]-axis.range[0]);
    if(!Number.isFinite(delta))return;
    const preview=owned.previewPanRange,prepare=owned.preparePanRange;
    if(preview!==undefined||prepare!==undefined){
      if(delta===0){moved.last=client;return;}
      const plot=frame.plot,horizontal=frame.navigation!.orientation==='horizontal';
      const start=horizontal?plot.y:plot.x,span=horizontal?plot.height:plot.width;
      const result=withRangePreview(owned,frame,token,'pan',captured,preview,prepare,predict=>
        solveViewportPan(axis,{sourcePosition,targetPosition,nextRange:[start,start+span],previewRange:predict}));
      if(result===undefined||!valid())return;
      moved.last=client;
      publish(owned,'pan',result.viewport,frame,event,{pan:result});
      return;
    }
    moved.last=client;
    publish(owned,'pan',panViewport(axis,delta),frame,event);
  }
  function onUp(e:Event):void {
    const owned=owner,old=gesture;
    if(!owned||!old)return;
    const ended=contactFor(old,(e as PointerEvent).pointerId);if(!ended)return;
    revision++;
    if(old.second===undefined||previewing||captureBusy){endGesture(owned.target);return;}
    const remaining=ended===old.first?old.second:old.first;
    // Remove the released contact before host cleanup: a synchronous
    // lostpointercapture for it is now stale. Rebase the survivor.
    gesture={first:{...remaining,last:remaining.current},second:undefined};
    try{releaseContacts(owned.target,[ended]);}catch(error){
      try{endGesture(owned.target);}catch(cleanup){throw new AggregateError([error,cleanup],'Pointer transition cleanup failed');}
      throw error;
    }
  }
  function onCancel(e:Event):void {
    if(owner&&contactFor(gesture,(e as PointerEvent).pointerId)!==undefined){revision++;endGesture(owner.target);}
  }
  function destroy():void {
    const owned=owner;if(!owned)return;owner=undefined;revision++;
    cleanups.unshift(()=>endGesture(owned.target));cleanupAll(cleanups,'Viewport binding cleanup failed');
  }
  function listen(type:string,listener:EventListener,opts?:AddEventListenerOptions):void {
    const owned=owner!,target=owned.target;
    installOwnedResource(cleanups,()=>owner===owned,()=>target.addEventListener(type,listener,opts),()=>target.removeEventListener(type,listener,opts),'Viewport binding destroyed during initialization');
  }
  try{
    const owned=owner!,current=()=>owner===owned,message='Viewport binding destroyed during initialization';
    subscribeOwned(cleanups,current,()=>owned.chart.on('update',()=>{if(owner){revision++;if(!publishing)endGesture(owner.target);}}),message);
    subscribeOwned(cleanups,current,()=>owned.chart.on('destroy',destroy),message);
    if(wheel)listen('wheel',onWheel,{passive:false});
    if(pan||pinch){listen('pointerdown',onDown);listen('pointermove',onMove);listen('pointerup',onUp);listen('pointercancel',onCancel);listen('lostpointercapture',onCancel);}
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
    const owned=owner!,current=()=>owner===owned,message='Resize binding destroyed during initialization';
    const observer=new owned.Observer(resized);
    cleanups.push(()=>observer.disconnect());
    subscribeOwned(cleanups,current,()=>owned.chart.on('destroy',destroy),message);
    // Disconnect was registered above even if subscription fails.
    // Reentrant destruction during observe may precede host registration.
    try{observer.observe(owned.element);}
    catch(error){
      if(!current())try{observer.disconnect();}catch(cleanup){throw new AggregateError([error,cleanup],message+'; rollback failed');}
      throw error;
    }
    if(!current()){observer.disconnect();throw new Error(message);}
  }catch(error){rethrowSetup(error,destroy);}
  return Object.freeze({destroy});
}
