import {activeElementOf} from './dom-lifecycle.js';
import type {SourceData,SourceReader,SourceRow} from './source-data.js';
import {openSource} from './source-data.js';

export interface SourceTableLabels {
  readonly title:string;readonly details:string;readonly position:string;readonly empty:string;
  readonly first:string;readonly previous:string;readonly next:string;readonly last:string;readonly jump:string;readonly go:string;readonly invalid:string;
  readonly id:string;readonly label:string;readonly visibility:string;readonly shown:string;readonly hidden:string;
  readonly row:string;readonly x:string;readonly y:string;readonly size:string;readonly value:string;readonly missing:string;
}
export interface SourceTableOptions {readonly pageSize?:number;readonly labels?:Partial<SourceTableLabels>}
export interface SourceTable {
  /** Zero-based current page. Empty data uses page zero. */
  getPage():number;
  /** Strict zero-based page request; empty data has no valid page. */
  goToPage(index:number):void;
  /** Explicit snapshot publication; preserves/clamps the current page. */
  update(data:SourceData):void;
  destroy():void;
}
const defaults:SourceTableLabels=Object.freeze({
  title:'Source data',details:'Original observations',position:'Page',empty:'No source observations.',
  first:'First page',previous:'Previous page',next:'Next page',last:'Last page',jump:'Go to page',go:'Go',invalid:'Enter a whole page number within the displayed range.',
  id:'ID',label:'Label',visibility:'Visibility',shown:'Visible',hidden:'Hidden',row:'Source row',x:'X',y:'Y',size:'Size',value:'Value',missing:'—'
});
type Action='first'|'previous'|'next'|'last'|'go';
const actions=['first','previous','next','last','go'] as const;
type Column='id'|'label'|'visibility'|'row'|'x'|'y'|'size'|'value';
const columns=['id','label','visibility','row','x','y','size','value'] as const;
interface TableNodes {
  readonly section:HTMLElement;readonly position:HTMLParagraphElement;readonly status:HTMLParagraphElement;
  readonly table:HTMLTableElement;readonly head:Readonly<Record<Column,HTMLTableCellElement>>;
  readonly body:HTMLTableSectionElement;readonly input:HTMLInputElement;readonly buttons:Readonly<Record<Action,HTMLButtonElement>>;
}
interface Owner {readonly root:HTMLElement;readonly nodes:TableNodes;readonly labels:SourceTableLabels;readonly pageSize:number;reader:SourceReader}
function labelsOf(input:Partial<SourceTableLabels>|undefined):SourceTableLabels {
  if(input!==undefined&&(input===null||typeof input!=='object'))throw new TypeError('Invalid source table labels');
  const result={...defaults};
  for(const key of Object.keys(defaults) as (keyof SourceTableLabels)[]){
    const value=input?.[key];
    if(value!==undefined){
      if(typeof value!=='string'||value.trim()==='')throw new TypeError('Invalid source table label: '+key);
      result[key]=value;
    }
  }
  return Object.freeze(result);
}
function nodesOf(doc:Document,labels:SourceTableLabels):TableNodes {
  const section=doc.createElement('section'),heading=doc.createElement('h2'),position=doc.createElement('p'),controls=doc.createElement('div'),input=doc.createElement('input'),jump=doc.createElement('label');
  section.setAttribute('data-plotjs-role','source-table');section.setAttribute('aria-label',labels.title);heading.textContent=labels.title;
  position.setAttribute('data-plotjs-role','source-position');
  controls.setAttribute('role','group');controls.setAttribute('aria-label',labels.position);
  input.type='number';input.min='1';input.step='1';input.setAttribute('data-plotjs-role','source-jump');
  // The inspector owns this draft, not an enclosing application's form.
  input.setAttribute('form','');
  jump.append(doc.createTextNode(labels.jump+' '),input);
  const buttons=Object.fromEntries(actions.map(action=>{
    const button=doc.createElement('button');button.type='button';button.textContent=labels[action];button.setAttribute('data-plotjs-action',action);return [action,button];
  })) as Record<Action,HTMLButtonElement>;
  controls.append(buttons.first,buttons.previous,buttons.next,buttons.last,jump,buttons.go);
  const table=doc.createElement('table'),caption=doc.createElement('caption'),head=doc.createElement('thead'),row=doc.createElement('tr'),body=doc.createElement('tbody');
  caption.textContent=labels.details;
  const cells=Object.fromEntries(columns.map(column=>{
    const cell=doc.createElement('th');cell.scope='col';cell.textContent=labels[column];cell.setAttribute('data-plotjs-column',column);row.append(cell);return [column,cell];
  })) as Record<Column,HTMLTableCellElement>;
  head.append(row);table.append(caption,head,body);
  const status=doc.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-atomic','true');
  section.append(heading,position,controls,table,status);
  return {section,position,status,table,head:cells,body,input,buttons};
}
function number(value:number|null|undefined,missing:string):string {return value===null||value===undefined?missing:Object.is(value,-0)?'-0':String(value);}
function rowOf(doc:Document,source:SourceRow,labels:SourceTableLabels):HTMLTableRowElement {
  const row=doc.createElement('tr'),base=[source.id,source.label,source.visible?labels.shown:labels.hidden,String(source.index+1)];
  const values=source.kind==='cartesian'?[...base,number(source.point.x,labels.missing),number(source.point.y,labels.missing),number(source.point.size,labels.missing)]:[...base,number(source.value,labels.missing)];
  for(const value of values){const td=doc.createElement('td');td.textContent=value;row.append(td);}
  return row;
}
function clickListener(action:Action,dispatch:(action:Action)=>void):EventListener{return ()=>dispatch(action);}
/** An independent, bounded native HTML table over an explicitly published
 * source snapshot. It does not own or subscribe to any chart. */
export function mountSourceTable(data:SourceData,root:HTMLElement,options:SourceTableOptions={}):SourceTable {
  const pageSize=options.pageSize===undefined?25:options.pageSize;
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>250)throw new RangeError('Invalid source table page size');
  const reader=openSource(data),labels=labelsOf(options.labels);
  return bind({root,nodes:nodesOf(root.ownerDocument,labels),labels,pageSize,reader});
}
function bind(owner:Owner|undefined):SourceTable {
  const cleanups:(()=>void)[]=[];
  let page=0,pages=0,busy=false;
  function active():Owner {if(!owner)throw new Error('Source table has been destroyed');return owner;}
  function show(candidate:()=>SourceReader,requested:number,strict:boolean,announce:boolean):void {
    const owned=active();
    if(busy)throw new Error('Source table is busy');
    busy=true;
    try{
      const reader=candidate();
      if(owner!==owned)return;
      const {nodes,pageSize,labels}=owned,{length,coordinateSystem:kind}=reader;
      const nextPages=Math.ceil(length/pageSize);
      if(strict&&(!Number.isSafeInteger(requested)||requested<0||requested>=nextPages))throw new RangeError('Page outside current source range');
      const nextPage=nextPages?Math.min(requested,nextPages-1):0,start=nextPage*pageSize,end=Math.min(length,start+pageSize);
      if(owner!==owned)return;
      const doc=nodes.section.ownerDocument,fragment=doc.createDocumentFragment();
      for(let i=start;i<end;i++){
        const source=reader.read(i);
        if(owner!==owned)return;
        fragment.append(rowOf(doc,source,labels));
      }
      if(owner!==owned)return;
      // Prepare every row before touching the committed page.
      nodes.body.replaceChildren(fragment);
      if(owner!==owned)return;
      nodes.head.x.hidden=kind!=='cartesian';nodes.head.y.hidden=kind!=='cartesian';nodes.head.size.hidden=kind!=='cartesian';nodes.head.value.hidden=kind!=='radial';
      nodes.table.hidden=nextPages===0;
      const message=nextPages?labels.position+': '+(nextPage+1)+' / '+nextPages+' ('+(start+1)+'–'+end+' / '+length+')':labels.empty;
      nodes.position.textContent=message;
      for(const action of actions){
        const disabled=!nextPages||(action==='first'||action==='previous'?nextPage===0:action==='next'||action==='last'?nextPage===nextPages-1:false);
        nodes.buttons[action].setAttribute('aria-disabled',String(disabled));
      }
      nodes.input.max=String(nextPages);nodes.input.readOnly=!nextPages;nodes.input.setAttribute('aria-disabled',String(!nextPages));
      const preserveDraft=!announce&&nextPages!==0&&pages!==0&&activeElementOf(nodes.input)===nodes.input;
      if(!preserveDraft)nodes.input.value=nextPages?String(nextPage+1):'';
      const draft=nodes.input.valueAsNumber,invalid=preserveDraft&&nodes.input.getAttribute('aria-invalid')==='true'&&
        (!Number.isSafeInteger(draft)||draft<1||draft>nextPages);
      if(nodes.input.getAttribute('aria-invalid')!==String(invalid))nodes.input.setAttribute('aria-invalid',String(invalid));
      const status=announce?message:invalid?labels.invalid:'';
      if(nodes.status.textContent!==status)nodes.status.textContent=status;
      if(owner!==owned)return;
      owned.reader=reader;page=nextPage;pages=nextPages;
    }finally{busy=false;}
  }
  function navigate(action:Action):void {
    const owned=owner;if(!owned||busy||!pages)return;
    const target=action==='first'?0:action==='previous'?Math.max(0,page-1):action==='next'?Math.min(pages-1,page+1):action==='last'?pages-1:owned.nodes.input.valueAsNumber-1;
    if(!Number.isSafeInteger(target)||target<0||target>=pages){
      owned.nodes.input.setAttribute('aria-invalid','true');
      if(owned.nodes.status.textContent!==owned.labels.invalid)owned.nodes.status.textContent=owned.labels.invalid;
      return;
    }
    if(target!==page||action==='go')show(()=>owned.reader,target,true,true);
  }
  function editDraft():void {
    const nodes=owner?.nodes;
    if(nodes&&nodes.input.getAttribute('aria-invalid')==='true'){
      nodes.input.setAttribute('aria-invalid','false');nodes.status.textContent='';
    }
  }
  function keydown(event:Event):void {
    const owned=owner;if(!owned||busy)return;
    const e=event as KeyboardEvent;
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(e.target===owned.nodes.input&&e.key==='Enter'){e.preventDefault();navigate('go');}
  }
  function destroy():void {
    const owned=owner;if(!owned)return;owner=undefined;page=0;pages=0;
    const errors:unknown[]=[];
    for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
    try{owned.nodes.section.remove();}catch(error){errors.push(error);}
    if(errors.length)throw new AggregateError(errors,'Source table cleanup failed');
  }
  function listen(node:EventTarget,type:string,listener:EventListener):void {
    const owned=active(),off=()=>node.removeEventListener(type,listener);
    cleanups.push(off);node.addEventListener(type,listener);
    if(owner!==owned){off();throw new Error('Source table destroyed during initialization');}
  }
  try{
    const owned=active(),{nodes,root}=owned;
    show(()=>owned.reader,0,false,false);
    for(const action of actions)listen(nodes.buttons[action],'click',clickListener(action,navigate));
    listen(nodes.section,'keydown',keydown);
    listen(nodes.input,'input',editDraft);
    try{root.append(nodes.section);}finally{if(owner!==owned)nodes.section.remove();}
    active();
  }catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Source table initialization and cleanup failed');}throw error;}
  return Object.freeze({getPage(){active();return page;},goToPage(index:number){show(()=>active().reader,index,true,true);},update(data:SourceData){show(()=>openSource(data),page,false,false);},destroy});
}
