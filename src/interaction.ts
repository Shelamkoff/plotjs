import type { Chart, ChartFrame } from './engine.js';
import type { HitResult } from './hit.js';
import { EventHub } from './events.js';
import {activeElementOf,installOwnedResource,subscribeOwned} from './dom-lifecycle.js';

import {point,mapClientPoint} from './pointer.js';
import type {ChartTarget,Position,PointerMapper} from './pointer.js';
export {mapClientPoint} from './pointer.js';
export type {ChartTarget,Position,PointerMapper} from './pointer.js';
export type InteractionChart=Pick<Chart,'getFrame'|'hitTest'|'on'>;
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
function throwErrors(errors:readonly unknown[],message:string):void {if(errors.length)throw new AggregateError(errors,message);}

interface InteractionOwner {readonly chart:InteractionChart;readonly target:ChartTarget;readonly mapper:PointerMapper;readonly tolerance:number}
/** Optional DOM events; owns no chart or target, and never redraws a scene. */
export function attachInteractions(chart:InteractionChart,target:ChartTarget,options:InteractionOptions={}):InteractionController {
  const tolerance=options.tolerance??6,mapper=options.mapPointer??((client,frame,element)=>mapClientPoint(element,frame,client));
  if(!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid interaction tolerance');
  if(typeof mapper!=='function')throw new TypeError('Invalid pointer mapper');
  if(!chart.getFrame().hitTesting)throw new Error('Hit testing must be enabled');
  return bindInteractions({chart,target,mapper,tolerance});
}
function bindInteractions(owner:InteractionOwner|undefined):InteractionController {
  const events=new EventHub<InteractionEvents>(),cleanups:(()=>void)[]=[];
  let inside=false,generation=0,lastMove=0;
  let releaseRevision=0;
  let primaryRelease:{id:number;type:string;trusted:boolean}|undefined;
  function clearRelease():void {releaseRevision++;primaryRelease=undefined;}
  function leave(reason:InteractionEvents['leave']['reason']):unknown[]{
    generation++;
    if(!inside)return [];
    inside=false;
    // Only re-entry supersedes this exit. A redraw while already outside
    // invalidates pending hit tests but does not publish another leave.
    const previousMove=lastMove;
    return events.emit('leave',Object.freeze({type:'leave',reason}),()=>lastMove===previousMove);
  }
  function handle(type:'move'|'select',event:MouseEvent):void {
    const owned=owner;if(!owned)return;
    const {chart,target,mapper,tolerance}=owned;
    const revision=++generation,frame=chart.getFrame();
    const alive=()=>owner===owned&&generation===revision;
    // A structural chart read can itself update or destroy the chart.
    // Recheck ownership after the read, not only before it.
    const current=()=>alive()&&chart.getFrame()===frame&&alive();
    if(!alive()||!frame.hitTesting)return;
    const mapped=mapper(Object.freeze({x:event.clientX,y:event.clientY}),frame,target);
    // A user mapper may synchronously update or destroy the chart. Discard its stale result.
    if(!current())return;
    const position=mapped&&point(mapped.x,mapped.y),p=frame.plot;
    if(!current())return;
    if(!position||position.x<p.x||position.x>p.x+p.width||position.y<p.y||position.y>p.y+p.height){
      if(type==='move')throwErrors(leave('outside'),'Pointer leave listeners failed');return;
    }
    const hit=chart.hitTest(position.x,position.y,tolerance);
    if(!current())return;
    if(type==='move'){
      // A listener can synchronously publish a new frame or pointer event.
      inside=true;lastMove=revision;
      throwErrors(events.emit('move',Object.freeze({type:'move',position,frame,hit}),()=>generation===revision),'Pointer move listeners failed');
    }else throwErrors(events.emit('select',Object.freeze({type:'select',position,frame,hit}),()=>generation===revision),'Pointer select listeners failed');
  }
  function move(e:Event):void {const event=e as PointerEvent;if(event.isPrimary!==false)handle('move',event);}
  function exit(e:Event):void {if(owner&&(e as PointerEvent).isPrimary!==false)throwErrors(leave('pointer'),'Pointer leave listeners failed');}
  function release(e:Event):void {
    const owned=owner;
    clearRelease();
    const revision=releaseRevision;
    const {button,isPrimary,pointerId,pointerType,isTrusted}=e as PointerEvent;
    if(owned&&owner===owned&&releaseRevision===revision&&button===0&&isPrimary===true&&
      Number.isInteger(pointerId)&&pointerType)primaryRelease={id:pointerId,type:pointerType,trusted:isTrusted};
  }
  function cancel(e:Event):void {clearRelease();exit(e);}
  function select(e:Event):void {
    const event=e as PointerEvent,previous=primaryRelease;
    clearRelease();
    const revision=releaseRevision;
    const {button,isPrimary,pointerId,pointerType,isTrusted}=event;
    // Some browsers report false primary status on a native click generated
    // by a primary pointer. Accept that click only with a matching release.
    if(button!==0||releaseRevision!==revision||isPrimary===false&&
      (!previous||previous.id!==pointerId||previous.type!==pointerType||previous.trusted!==isTrusted))return;
    handle('select',event);
  }
  function destroy():void {
    clearRelease();
    if(!owner)return;owner=undefined;
    const errors:unknown[]=[];
    try{
      for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
      errors.push(...leave('destroy'),...events.emit('destroy',Object.freeze({type:'destroy'})));
    }finally{events.clear();}
    throwErrors(errors,'Interaction cleanup failed');
  }
  try {
    const owned=owner!,{chart,target}=owned,current=()=>owner===owned,message='Interaction destroyed during initialization';
    subscribeOwned(cleanups,current,()=>chart.on('update',()=>{if(owner)throwErrors(leave('update'),'Pointer leave listeners failed');}),message);
    subscribeOwned(cleanups,current,()=>chart.on('destroy',destroy),message);
    for(const [type,listener] of [['pointermove',move],['pointerleave',exit],['pointercancel',cancel],['click',select],
      ['pointerdown',clearRelease],['pointerup',release]] as const){
      installOwnedResource(cleanups,current,()=>target.addEventListener(type,listener),()=>target.removeEventListener(type,listener),message);
    }
  }catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Interaction initialization and cleanup failed');}throw error;}
  return Object.freeze({on<K extends keyof InteractionEvents>(type:K,listener:(event:InteractionEvents[K])=>void):()=>void {
    if(!owner)throw new Error('Interaction has been destroyed');
    if(type!=='move'&&type!=='select'&&type!=='leave'&&type!=='destroy')throw new TypeError('Unknown interaction event');
    return events.on(type,listener);
  },destroy});
}

export interface OverlayOptions extends InteractionOptions {
  readonly crosshair?:'none'|'x'|'y'|'both';
  readonly tooltip?:boolean;
  readonly formatTooltip?:(hit:HitResult)=>string;
}
function tooltipNumber(value:number|null):string {return Object.is(value,-0)?'-0':String(value);}
function defaultTooltip(hit:HitResult):string {
  const s=hit.source;
  if(s.kind==='radial')return `${s.datum.label??s.datum.id}: ${tooltipNumber(s.datum.value)}`;
  return `${s.seriesId}\nx: ${tooltipNumber(s.point.x)}\ny: ${tooltipNumber(s.point.y)}${s.point.size===undefined?'':`\nsize: ${tooltipNumber(s.point.size)}`}`;
}
/** Requires an aligned, positioned root; use raw events for custom layouts. */
export function mountChartOverlay(chart:InteractionChart,target:ChartTarget,root:HTMLElement,options:OverlayOptions={}):InteractionController {
  const crosshair=options.crosshair??'both',showTooltip=options.tooltip??true,format=options.formatTooltip??defaultTooltip;
  if(!['none','x','y','both'].includes(crosshair)||typeof showTooltip!=='boolean'||typeof format!=='function')throw new TypeError('Invalid overlay options');
  const doc=root.ownerDocument,overlay=doc.createElement('div'),vertical=doc.createElement('div'),horizontal=doc.createElement('div'),tip=doc.createElement('div');
  overlay.setAttribute('data-plotjs-role','overlay');overlay.setAttribute('aria-hidden','true');
  Object.assign(overlay.style,{position:'absolute',inset:'0',pointerEvents:'none',overflow:'hidden',display:'grid',gridTemplateColumns:'minmax(0, 1fr)'});
  const line={position:'absolute',pointerEvents:'none'};
  Object.assign(vertical.style,line,{width:'0',borderLeft:'1px dashed var(--plotjs-crosshair-color, #64748b)'});
  Object.assign(horizontal.style,line,{height:'0',borderTop:'1px dashed var(--plotjs-crosshair-color, #64748b)'});
  Object.assign(tip.style,{position:'relative',gridRow:'2',gridColumn:'1',justifySelf:'left',alignSelf:'start',padding:'8px 10px',border:'1px solid var(--plotjs-tooltip-border, #64748b)',borderRadius:'4px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxWidth:'calc(50% - 20px)',boxSizing:'border-box',font:'var(--plotjs-tooltip-font, 12px system-ui, sans-serif)'});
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
      try{if(chart.getFrame()!==frame||token!==revision)return;}catch{return;}
      tip.textContent=content;
      // The tooltip is the only in-flow grid item. Reserve its preferred
      // pointer-side gap, then let that track shrink if the text needs more
      // vertical space. This clamps fitting text without synchronous layout
      // reads; oversized content still clips at the overlay's boundary.
      overlay.style.gridTemplateRows=y>50?`minmax(0, 1fr) max-content minmax(0, calc(${100-y}% + 8px))`:`minmax(0, calc(${y}% + 8px)) max-content minmax(0, 1fr)`;
      // A physical margin retains the absolute tooltip's previous
      // shrink-to-fit horizontal space and its pointer-side translation.
      Object.assign(tip.style,{marginLeft:`${x}%`,transform:`translateX(${x>50?'calc(-100% - 8px)':'8px'})`,backgroundColor:`var(--plotjs-tooltip-background, ${frame.theme.background})`,color:`var(--plotjs-tooltip-color, ${frame.theme.foreground})`});
      tip.hidden=false;
    });
    return binding;
  }catch(error){
    try{binding.destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Overlay initialization and cleanup failed');}finally{overlay.remove();}
    throw error;
  }
}

export interface LegendController {destroy():void}
export interface LegendVisibilityRequest {readonly id:string;readonly visible:boolean}
export interface LegendOptions {readonly onToggle?:(request:LegendVisibilityRequest)=>void}
interface LegendOwner {readonly chart:Pick<Chart,'getFrame'|'on'>;readonly list:HTMLUListElement;readonly toggle:LegendOptions['onToggle']}
interface LegendClick {invoke:(()=>void)|undefined}
interface LegendButton {readonly node:HTMLButtonElement;readonly click:LegendClick}
function clickCallback(ticket:LegendClick):()=>void{return ()=>ticket.invoke?.();}
/** Controlled legend; owns only its appended list. */
export function mountLegend(chart:Pick<Chart,'getFrame'|'on'>,root:HTMLElement,options:LegendOptions={}):LegendController {
  const toggle=options.onToggle;
  if(toggle!==undefined&&typeof toggle!=='function')throw new TypeError('Invalid legend onToggle');
  const doc=root.ownerDocument,list=doc.createElement('ul');
  list.setAttribute('data-plotjs-role','legend');
  Object.assign(list.style,{display:'flex',flexWrap:'wrap',gap:'var(--plotjs-legend-gap, 12px)',margin:'0',padding:'0',listStyle:'none',font:'var(--plotjs-legend-font, 12px system-ui, sans-serif)'});
  return bindLegend({chart,list,toggle},root);
}
function clearLegendButtons(buttons:ReadonlyMap<string,LegendButton>):void {
  const errors:unknown[]=[];
  // Sever every callback before invoking any potentially throwing host setter.
  for(const {click} of buttons.values())click.invoke=undefined;
  for(const {node} of buttons.values())try{node.onclick=null;}catch(error){errors.push(error);}
  throwErrors(errors,'Legend button cleanup failed');
}
function bindLegend(owner:LegendOwner|undefined,root:HTMLElement):LegendController {
  const cleanups:(()=>void)[]=[];
  let buttons=new Map<string,LegendButton>(),generation=0;
  function detachButtons():void {
    generation++;
    const old=buttons;buttons=new Map();
    clearLegendButtons(old);
  }
  function render(frame:ChartFrame):void {
    const owned=owner;if(!owned)return;
    const {chart,list,toggle}=owned,doc=list.ownerDocument;
    const revision=generation+1,fragment=doc.createDocumentFragment(),nextButtons=new Map<string,LegendButton>();
    const activeElement=activeElementOf(list);
    const focused=[...buttons].find(([,button])=>button.node===activeElement)?.[0];
    const hadDocumentFocus=focused!==undefined&&doc.hasFocus?.()!==false;
    let published=false;
    try{
    for(const item of frame.legend){
      const li=doc.createElement('li'),swatch=doc.createElement('span'),label=doc.createElement('span');
      Object.assign(li.style,{display:'inline-flex',alignItems:'center',gap:'6px',opacity:item.visible?'1':'var(--plotjs-legend-hidden-opacity, .55)'});
      Object.assign(swatch.style,{display:'inline-block',width:'10px',height:'10px',borderRadius:'2px',backgroundColor:item.color});
      swatch.setAttribute('aria-hidden','true');label.textContent=item.label;
      if(toggle){
        const button=doc.createElement('button');button.type='button';button.setAttribute('aria-pressed',String(item.visible));
        Object.assign(button.style,{display:'inline-flex',alignItems:'center',gap:'6px',font:'inherit',color:'inherit',background:'none',border:'0',padding:'2px',cursor:'pointer'});
        button.append(swatch,label);li.append(button);
        const click:LegendClick={invoke:()=>{
          if(owner!==owned||revision!==generation)return;
          const current=chart.getFrame();
          // A structural chart read can synchronously render or destroy this
          // legend before returning the original frame observation.
          if(owner===owned&&revision===generation&&current===frame)toggle(Object.freeze({id:item.id,visible:!item.visible}));
        }};
        nextButtons.set(item.id,{node:button,click});button.onclick=clickCallback(click);
      }else li.append(swatch,label);
      fragment.append(li);
    }
    // Invalidate all old click dispatchers even if removing a native
    // handler fails. Newly published handlers remain tracked for cleanup.
    list.replaceChildren(fragment);
    if(owner!==owned||generation!==revision-1){
      clearLegendButtons(nextButtons);return;
    }
    const previous=buttons;
    generation=revision;buttons=nextButtons;published=true;
    clearLegendButtons(previous);
    if(focused!==undefined&&hadDocumentFocus&&doc.hasFocus?.()!==false&&owner===owned&&generation===revision){
      // Native removal can dispatch blur and the host can move focus to a
      // different document. A local body fallback is not focus ownership.
      // Look outside the shadow root too when its active element is gone.
      const current=activeElementOf(list)??doc.activeElement;
      if(current==null||current===activeElement||current===doc.body||current===doc.documentElement)
        buttons.get(focused)?.node.focus({preventScroll:true});
    }
    }catch(error){
      if(!published){
        try{clearLegendButtons(nextButtons);}catch(cleanup){throw new AggregateError([error,cleanup],'Legend render and cleanup failed');}
      }
      throw error;
    }
  }
  function destroy():void {
    const owned=owner;if(!owned)return;owner=undefined;
    const errors:unknown[]=[];
    try{detachButtons();}catch(error){errors.push(error);}
    for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
    try{owned.list.remove();}catch(error){errors.push(error);}
    throwErrors(errors,'Legend cleanup failed');
  }
  try{
    const {chart,list}=owner!,initial=chart.getFrame();
    render(initial);root.append(list);
    const active=()=>owner!==undefined,message='Legend destroyed during initialization';
    subscribeOwned(cleanups,active,()=>chart.on('update',e=>render(e.frame)),message);
    subscribeOwned(cleanups,active,()=>chart.on('destroy',destroy),message);
    // DOM hooks may have committed a different frame before subscription.
    const current=chart.getFrame();
    if(current!==initial)render(current);
  }
  catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Legend initialization and cleanup failed');}throw error;}
  return Object.freeze({destroy});
}

export {attachViewportNavigation,observeChartSize} from './navigation.js';
export type {ViewportNavigationOptions,ViewportRequest,SizeRequest,DomBinding} from './navigation.js';

export {mountDatumNavigator} from './datum-navigator.js';
export type {DatumInspectionChart,DatumNavigator,DatumNavigatorLabels,DatumNavigatorOptions,ObservableDatumNavigator,DatumSelection,DatumNavigatorEvents} from './datum-navigator.js';

export {mountDatumHighlight} from './datum-highlight.js';
export type {DatumHighlight,DatumSelectionSource} from './datum-highlight.js';

export {mountSourceTable} from './source-table.js';
export type {SourceTable,SourceTableOptions,SourceTableLabels} from './source-table.js';
