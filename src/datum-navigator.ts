import {activeElementOf} from './dom-lifecycle.js';
import type {InspectableChart,ChartFrame} from './engine.js';
import type {HitTarget} from './hit.js';
import {EventHub} from './events.js';

/** The navigator reads committed hit records, not a copied scene or the
 * nearest spatial hit. Structural adapters may implement this contract. */
export type DatumInspectionChart=Pick<InspectableChart,'getFrame'|'on'|'getHitTargetCount'|'getHitTargetAt'>;
export interface DatumNavigatorLabels {
  readonly title:string;readonly instructions:string;readonly details:string;readonly position:string;
  readonly first:string;readonly previous:string;readonly next:string;readonly last:string;
  readonly jump:string;readonly go:string;readonly empty:string;readonly unavailable:string;readonly invalid:string;
  readonly series:string;readonly datum:string;readonly row:string;readonly x:string;readonly y:string;readonly size:string;readonly value:string;
}
export interface DatumNavigatorOptions {readonly labels?:Partial<DatumNavigatorLabels>}
export interface DatumNavigator {
  /** Current zero-based ordinal; undefined if no data can be inspected. */
  getIndex():number|undefined;
  /** Navigate to a valid ordinal. Reject invalid or unavailable indices. */
  goTo(index:number):void;
  destroy():void;
}
/** Current committed inspection selection. Its hit is the exact ordinal,
 * not a spatial query result. Old snapshots are not retained by the binding. */
export interface DatumSelection {
  readonly index:number;readonly count:number;readonly frame:ChartFrame;readonly hit:HitTarget;
}
export interface DatumNavigatorEvents {
  readonly change:{readonly type:'change'};
  readonly destroy:{readonly type:'destroy'};
}
/** An additive subtype: existing structural DatumNavigator implementations
 * do not need to implement selection observation. Change notifications
 * intentionally carry no old frame; observers read the current selection. */
export interface ObservableDatumNavigator extends DatumNavigator {
  getSelection():DatumSelection|undefined;
  on<K extends keyof DatumNavigatorEvents>(type:K,listener:(event:DatumNavigatorEvents[K])=>void):()=>void;
}
const changedEvent=Object.freeze({type:'change'} as const),destroyedEvent=Object.freeze({type:'destroy'} as const);
const defaults:DatumNavigatorLabels=Object.freeze({
  title:'Chart data',instructions:'Focus this panel and use Left, Right, Home, End, Page Up or Page Down. Use the buttons or enter a position to navigate directly. Only the current chart hit targets are listed, not every source row.',
  details:'Datum details',position:'Position',first:'First',previous:'Previous',next:'Next',last:'Last',
  jump:'Go to position',go:'Go',empty:'No inspectable data.',unavailable:'Hit testing is disabled.',invalid:'Enter a whole number within the displayed range.',
  series:'Series',datum:'Datum',row:'Source row',x:'X',y:'Y',size:'Size',value:'Value'
});
const fields=['series','datum','row','x','y','size','value'] as const;
type Field=typeof fields[number];
type Action='first'|'previous'|'next'|'last'|'go';
interface Row {readonly tr:HTMLTableRowElement;readonly value:HTMLTableCellElement}
interface NavigatorNodes {
  readonly section:HTMLElement;readonly position:HTMLParagraphElement;readonly table:HTMLTableElement;
  readonly rows:Readonly<Record<Field,Row>>;readonly buttons:Readonly<Record<Action,HTMLButtonElement>>;
  readonly input:HTMLInputElement;readonly status:HTMLParagraphElement;
}
interface Owner {readonly chart:DatumInspectionChart;readonly root:HTMLElement;readonly labels:DatumNavigatorLabels;readonly nodes:NavigatorNodes}
function labelsOf(input:Partial<DatumNavigatorLabels>|undefined):DatumNavigatorLabels {
  if(input!==undefined&&(input===null||typeof input!=='object'))throw new TypeError('Invalid datum navigator labels');
  const result={...defaults};
  for(const key of Object.keys(defaults) as (keyof DatumNavigatorLabels)[]){
    const value=input?.[key];
    if(value!==undefined){
      if(typeof value!=='string'||value.trim()==='')throw new TypeError('Invalid datum navigator label: '+key);
      result[key]=value;
    }
  }
  return Object.freeze(result);
}
function text(node:Node,value:string):void {if(node.textContent!==value)node.textContent=value;}
function set(node:Element,key:string,value:string):void {if(node.getAttribute(key)!==value)node.setAttribute(key,value);}
function number(value:number|null):string {return value===null?'—':Object.is(value,-0)?'-0':String(value);}
function named(id:string,label:string|undefined):string {return label!==undefined&&label!==id?label+' ('+id+')':id;}
function valuesOf(hit:HitTarget,frame:ChartFrame):Partial<Record<Field,string>> {
  const s=hit.source;
  if(s.kind==='radial')return {datum:named(s.datum.id,s.datum.label),row:String(s.datumIndex+1),value:number(s.datum.value)};
  return {series:named(s.seriesId,frame.legend.find(item=>item.id===s.seriesId)?.label),row:String(s.pointIndex+1),x:number(s.point.x),y:number(s.point.y),...(s.point.size!==undefined?{size:number(s.point.size)}:{})};
}
function nodesOf(doc:Document,labels:DatumNavigatorLabels):NavigatorNodes {
  const section=doc.createElement('section'),heading=doc.createElement('h2'),instructions=doc.createElement('p'),position=doc.createElement('p');
  section.tabIndex=0;
  section.setAttribute('data-plotjs-role','datum-navigator');section.setAttribute('aria-label',labels.title);
  heading.textContent=labels.title;instructions.textContent=labels.instructions;position.setAttribute('data-plotjs-role','datum-position');
  const controls=doc.createElement('div'),jump=doc.createElement('label'),input=doc.createElement('input');
  controls.setAttribute('role','group');controls.setAttribute('aria-label',labels.position);
  input.type='number';input.min='1';input.step='1';input.setAttribute('data-plotjs-role','datum-jump');
  // The inspector owns this draft, not an enclosing application's form.
  input.setAttribute('form','');
  jump.append(doc.createTextNode(labels.jump+' '),input);
  function button(action:Action):HTMLButtonElement {
    const node=doc.createElement('button');node.type='button';node.textContent=labels[action];node.setAttribute('data-plotjs-action',action);return node;
  }
  const buttons={first:button('first'),previous:button('previous'),next:button('next'),last:button('last'),go:button('go')};
  controls.append(buttons.first,buttons.previous,buttons.next,buttons.last,jump,buttons.go);
  const table=doc.createElement('table'),caption=doc.createElement('caption'),body=doc.createElement('tbody');
  caption.textContent=labels.details;table.append(caption,body);
  const makeRow=(key:Field):Row=>{
    const tr=doc.createElement('tr'),heading=doc.createElement('th'),value=doc.createElement('td');
    tr.setAttribute('data-plotjs-field',key);heading.scope='row';heading.textContent=labels[key];tr.append(heading,value);body.append(tr);return {tr,value};
  };
  const rows=Object.fromEntries(fields.map(key=>[key,makeRow(key)])) as Record<Field,Row>;
  const status=doc.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-atomic','true');status.setAttribute('data-plotjs-role','datum-status');
  section.append(heading,instructions,position,controls,table,status);
  return {section,position,table,rows,buttons,input,status};
}
function errorsOf(cleanups:(()=>void)[],remove:()=>void):unknown[] {
  const errors:unknown[]=[];
  for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
  try{remove();}catch(error){errors.push(error);}
  return errors;
}
/** Optional, renderer-independent HTML controls. Does not change the chart
 * target, focus, data, viewport or renderer; owns only its appended panel. */
export function mountDatumNavigator(chart:DatumInspectionChart,root:HTMLElement,options:DatumNavigatorOptions={}):ObservableDatumNavigator {
  if(typeof chart.getHitTargetCount!=='function'||typeof chart.getHitTargetAt!=='function')throw new TypeError('Chart does not support indexed datum inspection');
  const labels=labelsOf(options.labels);
  return bind({chart,root,labels,nodes:nodesOf(root.ownerDocument,labels)});
}
function actionListener(action:Action,dispatch:(action:Action)=>void):EventListener {return ()=>dispatch(action);}
function bind(owner:Owner|undefined):ObservableDatumNavigator {
  const cleanups:(()=>void)[]=[],events=new EventHub<DatumNavigatorEvents>();
  let index:number|undefined,count=0,selection:DatumSelection|undefined;
  let revision=0,notifying=false;
  function active():Owner {if(!owner)throw new Error('Datum navigator has been destroyed');return owner;}
  function owns(owned:Owner,token:number):boolean {return owner===owned&&revision===token;}
  function currentFrame(owned:Owner,token:number,frame:ChartFrame):boolean {
    if(!owns(owned,token))return false;
    const observed=owned.chart.getFrame();
    // The structural getter itself can synchronously publish a newer frame
    // or selection, even when it returns the previously captured frame.
    return owns(owned,token)&&observed===frame;
  }
  function show(request:number|undefined,announce:boolean,strict=false):void {
    const owned=active(),token=++revision,{chart,labels,nodes}=owned,frame=chart.getFrame();
    if(!owns(owned,token))return;
    const available=frame.hitTesting;
    if(!owns(owned,token))return;
    const n=available?chart.getHitTargetCount():0;
    if(!currentFrame(owned,token,frame))return;
    if(!Number.isSafeInteger(n)||n<0)throw new RangeError('Invalid datum inspection count');
    if(strict&&(!Number.isSafeInteger(request)||request!<0||request!>=n))throw new RangeError('Datum ordinal outside current range');
    const next=n===0?undefined:Math.min(n-1,Math.max(0,request??index??0));
    const hit=next===undefined?undefined:chart.getHitTargetAt(next);
    // A structural inspection adapter may reenter while reading. A
    // superseded observation must not overwrite a newer selection.
    if(!currentFrame(owned,token,frame))return;
    if(next!==undefined&&!hit)throw new Error('Datum inspection changed during read');
    const values=hit?valuesOf(hit,frame):{};
    if(!currentFrame(owned,token,frame))return;
    const position=next===undefined?(available?labels.empty:labels.unavailable):labels.position+': '+(next+1)+' / '+n;
    text(nodes.position,position);
    nodes.table.hidden=next===undefined;
    for(const key of fields){
      const row=nodes.rows[key],value=values[key];row.tr.hidden=value===undefined;text(row.value,value??'');
    }
    const atStart=next===undefined||next===0,atEnd=next===undefined||next===n-1;
    set(nodes.buttons.first,'aria-disabled',String(atStart));set(nodes.buttons.previous,'aria-disabled',String(atStart));
    set(nodes.buttons.next,'aria-disabled',String(atEnd));set(nodes.buttons.last,'aria-disabled',String(atEnd));set(nodes.buttons.go,'aria-disabled',String(next===undefined));
    nodes.input.max=String(n);nodes.input.readOnly=next===undefined;set(nodes.input,'aria-disabled',String(next===undefined));
    // Preserve a draft typed into the jump input across automatic frames.
    const preserveDraft=!announce&&next!==undefined&&index!==undefined&&activeElementOf(nodes.input)===nodes.input;
    if(!preserveDraft)nodes.input.value=next===undefined?'':String(next+1);
    const draft=nodes.input.valueAsNumber,invalid=preserveDraft&&nodes.input.getAttribute('aria-invalid')==='true'&&
      (!Number.isSafeInteger(draft)||draft<1||draft>n);
    set(nodes.input,'aria-invalid',String(invalid));
    // Keep an existing invalid-draft error without rewriting its live
    // text on every frame. Otherwise announce deliberate actions only.
    text(nodes.status,announce?[position,...fields.flatMap(key=>values[key]===undefined?[]:[labels[key]+': '+values[key]])].join('. '):invalid?labels.invalid:'');
    if(owner!==owned||revision!==token)return;
    index=next;count=n;
    selection=next!==undefined&&hit?Object.freeze({index:next,count:n,frame,hit}):undefined;
    notifyChange();
  }
  function notifyChange():void {
    // Change notifications contain no stale selection payload. An
    // observer may update the chart, causing a nested automatic refresh.
    // The engine guards its own update reentry; do not loop notifications
    // until user code stops changing the chart. Public goTo is guarded
    // throughout nested delivery.
    const prior=notifying;notifying=true;
    let errors:unknown[];
    try{errors=events.emit('change',changedEvent);}finally{notifying=prior;}
    if(errors.length)throw new AggregateError(errors,'Datum selection committed; observers failed');
  }
  function refresh():void {
    const owned=owner;if(!owned)return;
    try{show(index,false);}
    catch(error){
      // A committed chart frame can outlive a failed DOM panel update.
      // Invalidate any obsolete record, including its decorative layers.
      // An observer failure after successful selection commit is distinct.
      const failed=selection,token=revision;
      if(owner===owned&&failed){
        const observed=owned.chart.getFrame();
        if(owns(owned,token)&&failed.frame!==observed){
          selection=undefined;index=undefined;count=0;
          try{notifyChange();}catch(cleanup){throw new AggregateError([error,cleanup],'Datum refresh and invalidation failed');}
        }
      }
      throw error;
    }
  }
  function navigate(action:Action):void {
    if(!owner||notifying)return;
    if(action==='go'){
      if(count===0)return;
      const requested=owner.nodes.input.valueAsNumber-1;
      if(!Number.isSafeInteger(requested)||requested<0||requested>=count){set(owner.nodes.input,'aria-invalid','true');text(owner.nodes.status,owner.labels.invalid);return;}
      show(requested,true,true);return;
    }
    if(index===undefined)return;
    const next=action==='first'?0:action==='last'?count-1:action==='next'?Math.min(count-1,index+1):Math.max(0,index-1);
    if(next!==index)show(next,true);
  }
  function editDraft():void {
    const nodes=owner?.nodes;
    if(nodes&&nodes.input.getAttribute('aria-invalid')==='true'){
      set(nodes.input,'aria-invalid','false');text(nodes.status,'');
    }
  }
  function keydown(event:Event):void {
    const owned=owner;if(!owned||notifying)return;
    const e=event as KeyboardEvent;
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(e.target===owned.nodes.input&&e.key==='Enter'){e.preventDefault();navigate('go');return;}
    // Never intercept arrow keys of controls, unrelated elements or a
    // surrounding chart. The dedicated panel itself must have focus.
    if(e.target!==owned.nodes.section||index===undefined)return;
    const next=e.key==='Home'?0:e.key==='End'?count-1:e.key==='ArrowLeft'?index-1:e.key==='ArrowRight'?index+1:e.key==='PageUp'?index-10:e.key==='PageDown'?index+10:undefined;
    if(next===undefined)return;
    e.preventDefault();
    const clamped=Math.min(count-1,Math.max(0,next));
    if(clamped!==index)show(clamped,true);
  }
  function destroy():void {
    const owned=owner;if(!owned)return;
    owner=undefined;index=undefined;count=0;selection=undefined;revision++;
    const errors=errorsOf(cleanups,()=>owned.nodes.section.remove());
    try{errors.push(...events.emit('destroy',destroyedEvent));}finally{events.clear();}
    if(errors.length)throw new AggregateError(errors,'Datum navigator cleanup failed');
  }
  function listen(node:EventTarget,type:string,listener:EventListener):void {
    const owned=active();
    // Install rollback before invoking a host that may throw after adding.
    const off=()=>node.removeEventListener(type,listener);
    cleanups.push(off);node.addEventListener(type,listener);
    if(owner!==owned){off();throw new Error('Datum navigator destroyed during initialization');}
  }
  function subscribe(type:'update'|'destroy',listener:()=>void):void {
    const owned=active(),off=owned.chart.on(type,listener);
    if(owner!==owned){off();throw new Error('Datum navigator destroyed during initialization');}
    cleanups.push(off);
  }
  try{
    const owned=active(),{root,nodes}=owned;
    // A structural adapter may commit a new frame before attaching its listener.
    subscribe('update',refresh);subscribe('destroy',destroy);
    refresh();
    for(const action of ['first','previous','next','last','go'] as const)listen(nodes.buttons[action],'click',actionListener(action,navigate));
    listen(nodes.section,'keydown',keydown);
    listen(nodes.input,'input',editDraft);
    try{root.append(nodes.section);}finally{if(owner!==owned)nodes.section.remove();}
    active();
  }catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Datum navigator initialization and cleanup failed');}throw error;}
  return Object.freeze({
    getIndex(){active();return index;},
    getSelection(){active();return selection;},
    on<K extends keyof DatumNavigatorEvents>(type:K,listener:(event:DatumNavigatorEvents[K])=>void){
      active();
      if(type!=='change'&&type!=='destroy')throw new TypeError('Unknown datum navigator event');
      return events.on(type,listener);
    },
    goTo(i:number){active();if(notifying)throw new Error('Datum navigator is busy');show(i,true,true);},
    destroy
  });
}
