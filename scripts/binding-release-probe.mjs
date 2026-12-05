import assert from 'node:assert/strict';
import {ColumnarData,createChartEngine,createFrameUpdater,createSourceData} from '../dist/index.js';
import {attachInteractions,mountChartOverlay,mountLegend,mountDatumNavigator,mountDatumHighlight,mountSourceTable,attachViewportNavigation,observeChartSize} from '../dist/interaction.js';
import {EventHub} from '../dist/events.js';
if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const handles=[],stale=[],references=[];
const track=(name,value)=>{references.push({name,ref:new WeakRef(value)});return value;};
const noOp=()=>{};
function chartFor(name){
 const source=track(name+' source',new ColumnarData({x:Float64Array.of(0,1),y:Float64Array.of(0,1)}));
 const renderer=track(name+' renderer',{render(){},destroy(){}});
 const spec={width:400,height:300,hitTesting:true,series:[{id:'a',kind:'scatter',data:source}]};
 return {chart:track(name+' chart',createChartEngine(spec,renderer)),spec};
}
function callbackFor(name,result){
 const payload=track(name+' callback payload',{value:new Float64Array(1024)});
 return track(name+' callback',function(...args){assert.equal(payload.value.length,1024);return result(...args);});
}
class Target {
 listeners=new Map();
 captured=new Set();
 addEventListener(type,fn){this.listeners.set(type,fn);stale.push({call:fn,args:[{}]});}
 removeEventListener(type,fn){if(this.listeners.get(type)===fn)this.listeners.delete(type);}
 setPointerCapture(id){this.captured.add(id);}
 hasPointerCapture(id){return this.captured.has(id);}
 releasePointerCapture(id){this.captured.delete(id);}
}
class Node extends Target {
 constructor(doc){super();this.attrs=new Map();this.value='';this.ownerDocument=doc;this.children=[];this.style={};this.hidden=false;this.textContent='';this.onclick=null;}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){this.children=[];for(const node of nodes)this.append(...(node.isFragment?node.children:[node]));}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=undefined;}
 setAttribute(k,v){this.attrs.set(k,v);}
 getAttribute(k){return this.attrs.get(k)??null;}
}
function rootFor(name){
 const doc=track(name+' document',{createElement(){return new Node(doc)},createElementNS(){return new Node(doc)},createTextNode(text){const n=new Node(doc);n.textContent=text;return n;},createDocumentFragment(){const n=new Node(doc);n.isFragment=true;return n;}});
 return track(name+' root',new Node(doc));
}
class Observer {
 constructor(cb){stale.push({call:cb,args:[[]]});}
 observe(element){this.element=element;}
 disconnect(){this.element=undefined;}
}
function updaterScenario(mode){
 const name='updater '+mode,{chart,spec}=chartFor(name);
 const scheduler=track(name+' scheduler',{request(cb){stale.push({call:cb,args:[]});return 1;},cancel(){if(mode==='failure')throw Error('cancel failed');}});
 const updater=createFrameUpdater(chart,scheduler);
 if(mode.endsWith('-only'))track(name+' updater',updater);
 const next=track(name+' pending spec',{...spec,width:401});
 updater.schedule(next);
 if(mode==='cancel-only'){
  // Keep the stale callback, but not the still-active updater or chart.
  updater.cancel();return;
 }
 if(mode==='executed-only'){
  stale.at(-1).call();return;
 }
 if(mode==='failure')assert.throws(()=>updater.destroy(),/cancel failed/);
 else updater.destroy();
 handles.push(updater);
}
for(const mode of ['destroy','failure','cancel-only','executed-only'])updaterScenario(mode);
function bindingScenario(kind){
 const {chart,spec}=chartFor(kind),target=track(kind+' target',new Target());
 let binding,root;
 if(kind==='interaction'||kind==='overlay'){
  const mapper=callbackFor(kind+' mapper',p=>p);
  if(kind==='interaction')binding=attachInteractions(chart,target,{mapPointer:mapper});
  else{
   root=rootFor(kind);binding=mountChartOverlay(chart,target,root,{mapPointer:mapper,formatTooltip:callbackFor(kind+' tooltip',()=> 'tip')});
   track(kind+' owned overlay',root.children[0]);
  }
  const off=binding.on('move',callbackFor(kind+' listener',noOp));
  handles.push({destroy:off});
 }else if(kind==='navigation'){
  binding=attachViewportNavigation(chart,target,{mapPointer:callbackFor(kind+' mapper',p=>p),onChange:callbackFor(kind+' change',noOp)});
 }else if(kind==='resize'){
  target.ownerDocument={defaultView:{ResizeObserver:Observer}};
  binding=observeChartSize(chart,target,callbackFor(kind+' resize',noOp));
 }else if(kind==='datum'){
  root=rootFor(kind);binding=mountDatumNavigator(chart,root);binding.goTo(1);
  track(kind+' owned panel',root.children[0]);
  const highlightRoot=rootFor('datum highlight');
  const source=track('datum selection source',{getSelection:()=>binding.getSelection(),on(type,listener){
   stale.push({call:listener,args:[{}]});return binding.on(type,listener);
  }});
  const highlight=mountDatumHighlight(source,highlightRoot);
  track('datum owned highlight',highlightRoot.children[0]);
  binding.on('change',()=>{});
  handles.push(highlight);
 }else{
  root=rootFor(kind);
  binding=mountLegend(chart,root,{onToggle:callbackFor(kind+' toggle',noOp)});
  const list=track(kind+' owned list',root.children[0]),old=track(kind+' old button',list.children[0].children[0]);
  track(kind+' old frame',chart.getFrame());
  stale.push({call:old.onclick,args:[]});chart.update({...spec,width:401});
  stale.push({call:list.children[0].children[0].onclick,args:[]});
 }
 binding.destroy();handles.push(binding);
 // Explicit binding destruction does not destroy its live chart.
 assert.equal(chart.getFrame().width,kind==='legend'?401:400);
 assert.ok([...target.listeners.values()].length===0);
 if(root)assert.equal(root.children.length,0);
}
for(const kind of ['interaction','overlay','navigation','resize','legend','datum'])bindingScenario(kind);
function subscriptionScenario(clear){
 const name='subscription '+(clear?'clear':'off'),hub=track(name+' hub',new EventHub());
 const listener=callbackFor(name+' listener',noOp);
 const off=hub.on('event',listener);
 if(clear)hub.clear();else off();
 handles.push({destroy:off});
}
subscriptionScenario(false);subscriptionScenario(true);
function sourceTableScenario(){
 const root=rootFor('source table');
 const oldColumns=track('old source columns',new ColumnarData({x:Float64Array.of(0,1),y:Float64Array.of(2,3)}));
 const old=track('old source snapshot',createSourceData({series:[{id:'a',kind:'line',data:oldColumns}]}));
 const table=mountSourceTable(old,root,{pageSize:1});
 track('source table owned section',root.children[0]);
 const nextColumns=track('next source columns',new ColumnarData({x:Float64Array.of(2,3),y:Float64Array.of(4,5)}));
 const next=track('next source snapshot',createSourceData({series:[{id:'a',kind:'line',data:nextColumns}]}));
 table.update(next);table.goToPage(1);table.destroy();
 assert.equal(root.children.length,0);handles.push(table);
}
sourceTableScenario();
for(const {call,args} of stale)call(...args);
for(let i=0;i<16;i++){
 await new Promise(resolve=>setImmediate(resolve));globalThis.gc();
}
await new Promise(resolve=>setImmediate(resolve));
const retained=references.filter(({ref})=>ref.deref()!==undefined).map(({name})=>name);
console.log(JSON.stringify({retainedHandles:handles.length,staleCallbacks:stale.length,tracked:references.length,retained,allCollected:retained.length===0}));
assert.deepEqual(retained,[]);
