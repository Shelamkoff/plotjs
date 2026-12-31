import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createRadialChartEngine,ChartEventError} from '../dist/index.js';
import {mountDatumNavigator,mountDatumHighlight} from '../dist/interaction.js';
import {HitList} from '../dist/hit-storage.js';

class Node {
 constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.children=[];this.attrs=new Map();this.listeners=new Map();this.hidden=false;this.textContent='';this.value='';this.style={};}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=undefined;}
 setAttribute(k,v){this.attrs.set(k,v);}
 getAttribute(k){return this.attrs.get(k)??null;}
 addEventListener(type,fn){this.listeners.set(type,fn);}
 removeEventListener(type,fn){if(this.listeners.get(type)===fn)this.listeners.delete(type);}
 get valueAsNumber(){return this.value.trim()===''?NaN:Number(this.value);}
 focus(){this.ownerDocument.activeElement=this;}
 fire(type,extra={}){
  const event={target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};
  this.listeners.get(type)?.(event);return event;
 }
}
function fixture(){
 const doc={createElement(tag){return new Node(doc,tag);},createElementNS(namespace,tag){return new Node(doc,tag);},createTextNode(text){const n=new Node(doc,'#text');n.textContent=text;return n;}};
 return new Node(doc,'root');
}
function find(n,attr,value){return n.getAttribute(attr)===value?n:n.children.map(c=>find(c,attr,value)).find(Boolean);}
function walk(n){return [n,...n.children.flatMap(walk)];}
const role=(n,v)=>find(n,'data-plotjs-role',v),action=(n,v)=>find(n,'data-plotjs-action',v),field=(n,v)=>find(n,'data-plotjs-field',v);
const value=(n,v)=>field(n,v).children[1].textContent;
const cfg=(data,extra={})=>({width:500,height:300,hitTesting:true,series:[{id:'a',label:'<b>literal</b>',kind:'scatter',data}],...extra});
const rows=Array.from({length:25},(_,i)=>({x:i===0?-0:i,y:i+1,...(i%2===0?{size:i+2}:{})}));
function engine(spec=cfg(rows)){let renders=0;const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});return {chart,get renders(){return renders;}};}
test('navigator provides named region, native controls, exact source values and keyboard navigation without rendering',()=>{
 const f=engine(),root=fixture(),unrelated=root.ownerDocument.createElement('span');root.append(unrelated);
 const navigator=mountDatumNavigator(f.chart,root),panel=role(root,'datum-navigator'),position=role(panel,'datum-position'),status=role(panel,'datum-status'),input=role(panel,'datum-jump');
 assert.equal(panel.tabIndex,0);assert.equal(panel.getAttribute('aria-label'),'Chart data');assert.equal(input.getAttribute('form'),'');
 assert.equal(position.textContent,'Position: 1 / 25');assert.equal(value(panel,'series'),'<b>literal</b> (a)');assert.equal(value(panel,'x'),'-0');assert.equal(value(panel,'size'),'2');
 assert.equal(field(panel,'x').children[0].scope,'row');assert.equal(status.getAttribute('role'),'status');assert.equal(status.textContent,'');
 const count=walk(panel).length;
 assert.equal(action(panel,'previous').getAttribute('aria-disabled'),'true');action(panel,'previous').fire('click');
 assert.equal(navigator.getIndex(),0);
 panel.focus();assert.equal(panel.fire('keydown',{key:'ArrowRight'}).defaultPrevented,true);
 assert.equal(navigator.getIndex(),1);assert.equal(value(panel,'row'),'2');assert.equal(field(panel,'size').hidden,true);assert.match(status.textContent,/Y: 2/);
 for(const [key,wanted] of [['PageDown',11],['End',24],['PageUp',14],['Home',0],['ArrowLeft',0]]){
  assert.equal(panel.fire('keydown',{key}).defaultPrevented,true);assert.equal(navigator.getIndex(),wanted);
 }
 for(const fields of [{key:'ArrowRight',ctrlKey:true},{key:'ArrowRight',shiftKey:true},{key:'ArrowRight',isComposing:true},{key:'Tab'},{key:'ArrowRight',target:input},{key:'ArrowRight',defaultPrevented:true}]){
  panel.fire('keydown',fields);assert.equal(navigator.getIndex(),0);
 }
 action(panel,'last').fire('click');assert.equal(navigator.getIndex(),24);
 action(panel,'next').fire('click');assert.equal(navigator.getIndex(),24);
 action(panel,'first').fire('click');assert.equal(navigator.getIndex(),0);
 input.value='7';
 assert.equal(panel.fire('keydown',{key:'Enter',keyCode:229,target:input}).defaultPrevented,false);
 assert.equal(navigator.getIndex(),0);
 panel.fire('keydown',{key:'Enter',target:input});assert.equal(navigator.getIndex(),6);
 input.value='12';action(panel,'go').fire('click');assert.equal(navigator.getIndex(),11);
 for(const invalid of ['','0','26','3.5','Infinity']){input.value=invalid;action(panel,'go').fire('click');assert.equal(navigator.getIndex(),11);assert.match(status.textContent,/whole number/);}
 for(const i of [-1,25,.5,NaN,Infinity,'1',undefined])assert.throws(()=>navigator.goTo(i),/outside current range/);
 navigator.goTo(5);assert.equal(position.textContent,'Position: 6 / 25');assert.equal(walk(panel).length,count);
 assert.equal(f.renders,1);assert.equal(root.ownerDocument.activeElement,panel);
 const stale=action(panel,'next').listeners.get('click');
 navigator.destroy();navigator.destroy();stale({});
 assert.deepEqual(root.children,[unrelated]);assert.throws(()=>navigator.getIndex(),/destroyed/);assert.throws(()=>navigator.goTo(0),/destroyed/);
 f.chart.update(cfg(rows));f.chart.destroy();
});
test('automatic updates preserve ordinal, clamp, preserve a focused jump draft and suppress announcements',()=>{
 const f=engine(),root=fixture(),nav=mountDatumNavigator(f.chart,root,{labels:{title:'Messwerte',next:'Weiter',empty:'Leer',unavailable:'Ausgeschaltet'}});
 const panel=role(root,'datum-navigator'),input=role(panel,'datum-jump'),position=role(panel,'datum-position'),status=role(panel,'datum-status');
 assert.equal(panel.getAttribute('aria-label'),'Messwerte');assert.equal(action(panel,'next').textContent,'Weiter');
 nav.goTo(10);assert.notEqual(status.textContent,'');input.focus();input.value='12';
 f.chart.update(cfg(rows.map(p=>({...p,y:p.y+100}))));
 assert.equal(nav.getIndex(),10);assert.equal(value(panel,'y'),'111');assert.equal(input.value,'12');assert.equal(status.textContent,'');
 f.chart.update(cfg(rows.slice(0,3)));assert.equal(nav.getIndex(),2);assert.equal(position.textContent,'Position: 3 / 3');
 assert.equal(input.value,'12');assert.equal(input.max,'3');
 f.chart.update(cfg(rows,{hiddenIds:['a']}));assert.equal(nav.getIndex(),undefined);assert.equal(position.textContent,'Leer');assert.ok(field(panel,'y').hidden);assert.equal(value(panel,'y'),'');assert.equal(input.readOnly,true);
 f.chart.update(cfg(rows,{hitTesting:false}));assert.equal(position.textContent,'Ausgeschaltet');assert.equal(nav.getIndex(),undefined);assert.throws(()=>nav.goTo(0),/outside current range/);
 f.chart.update(cfg(rows));assert.equal(nav.getIndex(),0);assert.equal(input.readOnly,false);
 f.chart.destroy();assert.equal(root.children.length,0);assert.throws(()=>nav.getIndex(),/destroyed/);
});
test('radial and disabled-at-attachment charts use the correct fields and terminal cleanup',()=>{
 const spec={width:400,height:300,kind:'donut',hitTesting:false,data:[{id:'a',label:'A',value:1},{id:'zero',value:0},{id:'b',value:3}]};
 const chart=createRadialChartEngine(spec,{render(){},destroy(){throw Error('cleanup');}}),root=fixture(),nav=mountDatumNavigator(chart,root);
 const panel=role(root,'datum-navigator');assert.equal(nav.getIndex(),undefined);
 chart.update({...spec,hitTesting:true});nav.goTo(1);
 assert.equal(value(panel,'datum'),'b');assert.equal(value(panel,'value'),'3');assert.equal(value(panel,'row'),'3');
 assert.ok(field(panel,'series').hidden&&field(panel,'x').hidden&&field(panel,'y').hidden);
 assert.throws(()=>chart.destroy(),/cleanup/);assert.equal(root.children.length,0);nav.destroy();
});
test('navigation of a large immutable FIFO series reads at most one hit per action and keeps fixed DOM size',()=>{
 const n=100000,ring=new RingBuffer(n);
 ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i),y:new Float64Array(n).fill(1)}));
 const spec=()=>cfg(ring.snapshot()),f=engine(spec()),root=fixture(),original=HitList.prototype.at,materialize=HitList.prototype.materialize;
 let reads=0;
 HitList.prototype.at=function(i){reads++;return original.call(this,i);};
 HitList.prototype.materialize=()=>{throw Error('Unexpected full hit materialization');};
 let nav;
 try{
  nav=mountDatumNavigator(f.chart,root);const panel=role(root,'datum-navigator'),nodes=walk(panel).length;
  assert.equal(reads,1);nav.goTo(n-1);assert.equal(reads,2);assert.equal(value(panel,'x'),String(n-1));
  assert.equal(nodes,walk(panel).length);assert.ok(nodes<50);assert.equal(f.renders,1);
  ring.append({x:n,y:2});f.chart.update(spec());assert.equal(reads,3);assert.equal(value(panel,'x'),String(n));
  assert.equal(nav.getIndex(),n-1);assert.equal(walk(panel).length,nodes);
 }finally{nav?.destroy();f.chart.destroy();HitList.prototype.at=original;HitList.prototype.materialize=materialize;}
});
test('initialization failures remove prior subscriptions, listeners and appended nodes',()=>{
 const root=fixture(),f=engine();
 for(const labels of [null,{title:''},{next:4}])assert.throws(()=>mountDatumNavigator(f.chart,root,{labels}),/labels?/);
 assert.equal(root.children.length,0);
 assert.throws(()=>mountDatumNavigator({},root),/indexed datum/);
 const actual=f.chart.on;let offCount=0;
 f.chart.on=function(type,listener){if(type==='destroy')throw Error('second subscription failed');const off=actual.call(this,type,listener);return ()=>{offCount++;off();};};
 assert.throws(()=>mountDatumNavigator(f.chart,root),/second subscription failed/);
 assert.equal(offCount,1);assert.equal(root.children.length,0);f.chart.on=actual;
 const append=root.append;root.append=function(...nodes){append.call(this,...nodes);throw Error('append failed');};
 assert.throws(()=>mountDatumNavigator(f.chart,root),/append failed/);assert.equal(root.children.length,0);
 root.append=append;const nav=mountDatumNavigator(f.chart,root);f.chart.update(cfg(rows));nav.destroy();f.chart.destroy();
});
test('manual destruction attempts all cleanup and makes retained host callbacks inert even if removal fails',()=>{
 const root=fixture(),f=engine(),nav=mountDatumNavigator(f.chart,root),panel=role(root,'datum-navigator'),next=action(panel,'next'),first=action(panel,'first'),stale=next.listeners.get('click');
 next.removeEventListener=()=>{throw Error('host remove failed');};
 assert.throws(()=>nav.destroy(),AggregateError);
 assert.equal(root.children.length,0);assert.equal(first.listeners.size,0);assert.equal(panel.listeners.size,0);stale({});
 nav.destroy();f.chart.destroy();assert.throws(()=>nav.getIndex(),/destroyed/);
});

test('failed chart updates leave the navigator on the committed record; reenabled focused input resets',()=>{
 const root=fixture();let fail=false;
 const chart=createChartEngine(cfg(rows),{render(){if(fail)throw Error('device');},destroy(){}});
 const nav=mountDatumNavigator(chart,root),panel=role(root,'datum-navigator'),input=role(panel,'datum-jump');
 nav.goTo(5);const prior=value(panel,'y');fail=true;
 assert.throws(()=>chart.update(cfg([{x:99,y:99}])),/device/);
 assert.equal(nav.getIndex(),5);assert.equal(value(panel,'y'),prior);
 fail=false;input.focus();chart.update(cfg(rows,{hitTesting:false}));assert.equal(input.value,'');
 chart.update(cfg(rows));assert.equal(nav.getIndex(),0);assert.equal(input.value,'1');
 chart.destroy();
});


test('observable navigator publishes immutable current records without a second indexed read; two layers follow it',()=>{
 const f=engine(),root=fixture(),other=fixture(),nav=mountDatumNavigator(f.chart,root);
 const first=nav.getSelection(),oldFrame=f.chart.getFrame();
 assert.equal(first.index,0);assert.equal(first.count,25);assert.equal(first.frame,oldFrame);
 assert.ok(Object.isFrozen(first));assert.deepEqual(first.hit,f.chart.getHitTargetAt(0));
 const prior=HitList.prototype.at;let reads=0;
 HitList.prototype.at=function(i){reads++;return prior.call(this,i);};
 try{
  const a=mountDatumHighlight(nav,root),b=mountDatumHighlight(nav,other);
  const marker=role(root,'datum-highlight'),second=role(other,'datum-highlight');
  assert.equal(reads,0);assert.equal(marker.getAttribute('aria-hidden'),'true');assert.equal(marker.getAttribute('focusable'),'false');
  assert.equal(marker.style.pointerEvents,'none');assert.equal(marker.style.display,'');
  const getXY=node=>['cx','cy'].map(k=>Number(role(node,'datum-highlight-inner').getAttribute(k)));
  const seen=[];const off=nav.on('change',e=>{assert.equal(e.type,'change');seen.push(nav.getSelection());});
  nav.goTo(5);assert.equal(reads,1);
  const selected=nav.getSelection();assert.equal(selected.index,5);assert.equal(selected.frame,oldFrame);
  assert.deepEqual(getXY(marker),[selected.hit.geometry.x,selected.hit.geometry.y]);
  assert.deepEqual(getXY(second),getXY(marker));assert.equal(f.renders,1);assert.equal(first.index,0);
  assert.equal(walk(marker).length,4);
  f.chart.update(cfg(rows,{width:800}));assert.equal(reads,2);assert.equal(nav.getSelection().frame,f.chart.getFrame());
  assert.equal(marker.getAttribute('viewBox'),'0 0 800 300');
  f.chart.update(cfg(rows,{hitTesting:false}));assert.equal(reads,2);
  assert.equal(nav.getSelection(),undefined);assert.equal(marker.style.display,'none');assert.equal(second.style.display,'none');
  f.chart.update(cfg(rows));assert.equal(reads,3);assert.equal(nav.getIndex(),0);assert.equal(marker.style.display,'');
  off();a.destroy();assert.equal(role(root,'datum-highlight'),undefined);assert.ok(role(other,'datum-highlight'));
  f.chart.destroy();assert.equal(other.children.length,0);assert.equal(root.children.length,0);
  b.destroy();assert.throws(()=>nav.getSelection(),/destroyed/);assert.throws(()=>nav.on('change',()=>{}),/destroyed/);
  assert.equal(seen.length,4);
 }finally{HitList.prototype.at=prior;nav.destroy();f.chart.destroy();}
});
test('selection observers read latest frame through nested chart refresh, not an obsolete payload',()=>{
 const f=engine(),root=fixture(),nav=mountDatumNavigator(f.chart,root),overlay=fixture();
 const a=mountDatumHighlight(nav,overlay);
 let once=false,events=0;
 nav.on('change',()=>{
  events++;
  assert.throws(()=>nav.goTo(1),/busy/);
  if(!once){
   once=true;f.chart.update(cfg(rows,{width:900}));
   // The outer delivery is still active after the nested refresh.
   assert.throws(()=>nav.goTo(1),{name:'Error',message:'Datum navigator is busy'});
   const panel=role(root,'datum-navigator'),input=role(panel,'datum-jump');
   action(panel,'next').fire('click');
   assert.equal(panel.fire('keydown',{key:'ArrowRight'}).defaultPrevented,false);
   input.value='2';action(panel,'go').fire('click');
   assert.equal(nav.getIndex(),8);
   assert.equal(nav.getSelection().frame.width,900);
  }
 });
 const snapshots=[];nav.on('change',()=>snapshots.push(nav.getSelection()));
 nav.goTo(8);assert.equal(events,2);assert.ok(snapshots.every(s=>s.frame.width===900&&s.index===8));
 assert.equal(role(overlay,'datum-highlight').getAttribute('viewBox'),'0 0 900 300');
 const record=nav.getSelection();
 assert.throws(()=>nav.on('unknown',()=>{}),/Unknown datum navigator event/);
 const off=nav.on('change',()=>{throw Error('observer failed');});
 assert.throws(()=>nav.goTo(9),/selection committed/);
 assert.equal(nav.getIndex(),9);assert.equal(record.index,8);off();
 f.chart.destroy();a.destroy();
});
test('selection observer failures preserve exact causes, ordered delivery and committed selection on navigation and refresh',()=>{
 const f=engine(),root=fixture(),overlay=fixture(),nav=mountDatumNavigator(f.chart,root);
 const first=new Error('first change failure'),second={reason:'second change failure'};
 const seen=[],prior=nav.getSelection(),oldFrame=f.chart.getFrame();
 const record=(name,event)=>seen.push({name,event,selection:nav.getSelection()});
 const a=nav.on('change',event=>{record('first',event);throw first;});
 const b=nav.on('change',event=>{record('middle',event);});
 const c=nav.on('change',event=>{record('second',event);throw second;});
 const layer=mountDatumHighlight(nav,overlay),d=nav.on('change',event=>record('last',event));
 const panel=role(root,'datum-navigator'),marker=role(overlay,'datum-highlight');
 const causes=error=>{
  assert.ok(error instanceof AggregateError);assert.equal(error.errors.length,2);
  assert.equal(error.errors[0],first);assert.equal(error.errors[1],second);
 };
 function check(index,count,frame,y){
  const selection=nav.getSelection();
  assert.equal(nav.getIndex(),index);assert.equal(selection.index,index);assert.equal(selection.count,count);
  assert.equal(selection.frame,frame);assert.ok(Object.isFrozen(selection));
  assert.equal(selection.hit.source.pointIndex,index);assert.equal(selection.hit.source.point.y,y);
  assert.equal(value(panel,'y'),String(y));assert.equal(marker.style.display,'');
  assert.deepEqual(seen.map(s=>s.name),['first','middle','second','last']);
  for(const entry of seen){assert.deepEqual(entry.event,{type:'change'});assert.equal(entry.selection,selection);}
  seen.length=0;
 }
 try{
  assert.throws(()=>nav.goTo(5),error=>{causes(error);return true;});
  check(5,25,oldFrame,6);assert.equal(f.renders,1);
  assert.throws(()=>f.chart.update(cfg([{x:1,y:41},{x:2,y:42},{x:3,y:43}],{width:800})),error=>{
   assert.ok(error instanceof ChartEventError);assert.equal(error.eventType,'update');assert.equal(error.errors.length,1);
   causes(error.errors[0]);return true;
  });
  const frame=f.chart.getFrame();assert.notEqual(frame,oldFrame);assert.equal(frame.width,800);
  check(2,3,frame,43);assert.equal(f.renders,2);
  assert.equal(prior.index,0);assert.equal(prior.frame,oldFrame);assert.equal(prior.hit.source.point.y,1);
  a();a();c();c();
  nav.goTo(1);assert.equal(nav.getIndex(),1);assert.equal(value(panel,'y'),'42');
  assert.deepEqual(seen.map(s=>s.name),['middle','last']);
 }finally{a();b();c();d();layer.destroy();nav.destroy();f.chart.destroy();}
});
test('failed automatic DOM refresh invalidates prior-frame selection, hides highlight and preserves both failures',()=>{
 const f=engine(),root=fixture(),overlay=fixture(),nav=mountDatumNavigator(f.chart,root);
 nav.goTo(5);const old=nav.getSelection(),oldFrame=f.chart.getFrame();
 const hostFailure=new Error('panel host failed'),observerFailure=new Error('invalidation observer failed'),seen=[];
 const off=nav.on('change',event=>{seen.push({event,index:nav.getIndex(),selection:nav.getSelection()});throw observerFailure;});
 const layer=mountDatumHighlight(nav,overlay),marker=role(overlay,'datum-highlight'),panel=role(root,'datum-navigator'),position=role(panel,'datum-position');
 const descriptor=Object.getOwnPropertyDescriptor(position,'textContent');
 Object.defineProperty(position,'textContent',{configurable:true,get(){return 'old';},set(){throw hostFailure;}});
 try{
  assert.throws(()=>f.chart.update(cfg(rows.slice(0,2),{width:750})),error=>{
   assert.ok(error instanceof ChartEventError);assert.equal(error.eventType,'update');assert.equal(error.errors.length,1);
   const both=error.errors[0];assert.ok(both instanceof AggregateError);assert.equal(both.errors.length,2);
   assert.equal(both.errors[0],hostFailure);
   assert.ok(both.errors[1] instanceof AggregateError);assert.equal(both.errors[1].errors.length,1);
   assert.equal(both.errors[1].errors[0],observerFailure);return true;
  });
  assert.notEqual(f.chart.getFrame(),oldFrame);assert.equal(f.chart.getFrame().width,750);assert.equal(f.renders,2);
  assert.equal(nav.getSelection(),undefined);assert.equal(nav.getIndex(),undefined);assert.equal(marker.style.display,'none');
  assert.deepEqual(seen,[{event:{type:'change'},index:undefined,selection:undefined}]);
  assert.equal(old.index,5);assert.equal(old.frame,oldFrame);assert.equal(old.hit.source.point.y,6);
  action(panel,'next').fire('click');assert.equal(nav.getSelection(),undefined);assert.equal(seen.length,1);
  off();Object.defineProperty(position,'textContent',descriptor);
  f.chart.update(cfg(rows,{width:800}));
  assert.equal(nav.getIndex(),0);assert.equal(nav.getSelection().frame,f.chart.getFrame());
  assert.equal(value(panel,'y'),'1');assert.equal(marker.style.display,'');assert.equal(marker.getAttribute('viewBox'),'0 0 800 300');
  assert.equal(f.renders,3);
 }finally{off();Object.defineProperty(position,'textContent',descriptor);layer.destroy();nav.destroy();f.chart.destroy();}
});
test('highlight failed initialization preserves the host error and attempts every subscription rollback',()=>{
 const f=engine(),nav=mountDatumNavigator(f.chart,fixture()),root=fixture(),foreign=root.ownerDocument.createElement('span');
 root.append(foreign);
 const setup=new Error('append failed'),offFailure=new Error('first rollback failed'),attempts=[],callbacks=[];
 let reads=0;
 const source={getSelection(){reads++;return nav.getSelection();},on(type,listener){
  callbacks.push(listener);
  const off=nav.on(type,listener);
  return ()=>{attempts.push(type);off();if(type==='change')throw offFailure;};
 }};
 const append=root.append;let unpublished;
 root.append=function(...nodes){unpublished=nodes[0];append.call(this,...nodes);throw setup;};
 try{
  assert.throws(()=>mountDatumHighlight(source,root),error=>{
   assert.ok(error instanceof AggregateError);
   assert.equal(error.errors.length,2);assert.equal(error.errors[0],setup);
   assert.ok(error.errors[1] instanceof AggregateError);
   assert.deepEqual(error.errors[1].errors,[offFailure]);return true;
  });
  assert.deepEqual(attempts,['change','destroy']);assert.deepEqual(root.children,[foreign]);
  assert.equal(unpublished.style.display,'none');assert.equal(reads,1);
  const before=reads;
  for(const callback of callbacks)callback({});
  nav.goTo(5);assert.equal(reads,before);
  assert.equal(unpublished.style.display,'none');assert.deepEqual(root.children,[foreign]);
  root.append=append;
  const recovered=mountDatumHighlight(nav,root);
  assert.equal(role(root,'datum-highlight').style.display,'');
  recovered.destroy();assert.deepEqual(root.children,[foreign]);
 }finally{root.append=append;nav.destroy();f.chart.destroy();}
});
test('highlight cleanup failures leave retained callbacks inert without reading selection or rewriting detached geometry',()=>{
 const f=engine(),nav=mountDatumNavigator(f.chart,fixture()),root=fixture(),foreign=root.ownerDocument.createElement('span');
 root.append(foreign);
 const first=new Error('change unsubscribe failed'),second=new Error('destroy unsubscribe failed'),attempts=[],callbacks=[];
 let reads=0;
 const source={getSelection(){reads++;return nav.getSelection();},on(type,listener){
  callbacks.push(listener);
  const off=nav.on(type,listener);
  // A host can fail before actually removing its registered callback.
  // Leave the change subscription live until the real navigator dies.
  return ()=>{attempts.push(type);if(type==='change')throw first;off();throw second;};
 }};
 const binding=mountDatumHighlight(source,root),marker=role(root,'datum-highlight'),ring=role(marker,'datum-highlight-inner');
 const original=[ring.getAttribute('cx'),ring.getAttribute('cy'),ring.getAttribute('r')];
 try{
  assert.equal(marker.style.display,'');assert.equal(reads,1);
  nav.goTo(1);assert.equal(reads,2);
  assert.notDeepEqual([ring.getAttribute('cx'),ring.getAttribute('cy'),ring.getAttribute('r')],original);
  const detached=[ring.getAttribute('cx'),ring.getAttribute('cy'),ring.getAttribute('r')];
  assert.throws(()=>binding.destroy(),error=>{
   assert.ok(error instanceof AggregateError);assert.equal(error.errors.length,2);
   assert.equal(error.errors[0],first);assert.equal(error.errors[1],second);return true;
  });
  assert.deepEqual(attempts,['change','destroy']);assert.deepEqual(root.children,[foreign]);
  assert.equal(marker.style.display,'none');
  const before=reads;
  for(const callback of callbacks)callback({});
  nav.goTo(7);f.chart.update(cfg(rows,{width:800}));
  assert.equal(nav.getIndex(),7);assert.equal(reads,before);
  assert.deepEqual([ring.getAttribute('cx'),ring.getAttribute('cy'),ring.getAttribute('r')],detached);
  assert.equal(marker.style.display,'none');assert.deepEqual(root.children,[foreign]);
  binding.destroy();assert.deepEqual(attempts,['change','destroy']);
 }finally{binding.destroy();nav.destroy();f.chart.destroy();}
});


test('invalid datum jump exposes its accessible error state and preserves only an invalid focused draft',()=>{
 const f=engine(),root=fixture(),nav=mountDatumNavigator(f.chart,root);
 const panel=role(root,'datum-navigator'),input=role(panel,'datum-jump'),status=role(panel,'datum-status');
 assert.equal(input.getAttribute('aria-invalid'),'false');
 input.focus();input.value='999';action(panel,'go').fire('click');
 assert.equal(input.getAttribute('aria-invalid'),'true');assert.match(status.textContent,/whole number/);assert.equal(nav.getIndex(),0);
 f.chart.update(cfg(rows.slice(0,10)));
 assert.equal(input.value,'999');assert.equal(input.getAttribute('aria-invalid'),'true');assert.match(status.textContent,/whole number/);
 input.value='5';input.fire('input');assert.equal(input.getAttribute('aria-invalid'),'false');assert.equal(status.textContent,'');
 panel.fire('keydown',{target:input,key:'Enter'});assert.equal(nav.getIndex(),4);assert.equal(input.getAttribute('aria-invalid'),'false');
 input.value='11';action(panel,'go').fire('click');assert.equal(input.getAttribute('aria-invalid'),'true');
 f.chart.update(cfg(rows));assert.equal(input.value,'11');assert.equal(input.getAttribute('aria-invalid'),'false');assert.equal(status.textContent,'');
 input.value='0';action(panel,'go').fire('click');f.chart.update(cfg([]));assert.equal(input.getAttribute('aria-invalid'),'false');assert.equal(input.value,'');
 const stale=input.listeners.get('input');
 f.chart.destroy();input.setAttribute('aria-invalid','true');stale({});
 assert.equal(input.getAttribute('aria-invalid'),'true','removed input callback must be inert');
});

test('navigator mounts on the frame committed during update subscription',()=>{
 const {chart}=engine(),root=fixture(),on=chart.on.bind(chart);
 chart.on=(type,listener)=>{
  if(type==='update')chart.update(cfg([{x:10,y:42}]));
  return on(type,listener);
 };
 const nav=mountDatumNavigator(chart,root);
 try{
  assert.equal(nav.getSelection().count,1);
  assert.equal(nav.getSelection().frame,chart.getFrame());
  assert.equal(value(root,'y'),'42');
 }finally{nav.destroy();chart.destroy();}
});

for(const kind of ['goTo','update','disable','destroy']){
 for(const at of [1,2,3,4]){
  test(`structural frame read ${at} cannot overwrite newer navigator ${kind}`,()=>{
   const f=engine(cfg(rows.slice(0,10))),root=fixture(),overlay=fixture(),chart=f.chart;
   let nav,reads=0,armed=false,reentered=false;
   const structural={
    on:chart.on.bind(chart),getHitTargetCount:chart.getHitTargetCount.bind(chart),getHitTargetAt:chart.getHitTargetAt.bind(chart),
    getFrame(){
     const frame=chart.getFrame();
     if(armed&&++reads===at){
      armed=false;reentered=true;
      if(kind==='goTo')nav.goTo(7);
      else if(kind==='update')chart.update(cfg(rows.slice(0,4).map(p=>({...p,y:p.y+100}))));
      else if(kind==='disable')chart.update(cfg(rows.slice(0,10),{hitTesting:false}));
      else nav.destroy();
     }
     return frame;
    }
   };
   nav=mountDatumNavigator(structural,root);
   const layer=mountDatumHighlight(nav,overlay),marker=role(overlay,'datum-highlight'),events=[];
   nav.goTo(5);
   const off=nav.on('change',()=>events.push(nav.getIndex()));
   try{
    armed=true;
    assert.doesNotThrow(()=>nav.goTo(2));
    assert.ok(reentered);
    if(kind==='destroy'){
     assert.equal(root.children.length,0);assert.equal(overlay.children.length,0);
     assert.throws(()=>nav.getSelection(),/destroyed/);assert.deepEqual(events,[]);return;
    }
    const panel=role(root,'datum-navigator'),position=role(panel,'datum-position'),input=role(panel,'datum-jump'),status=role(panel,'datum-status');
    if(kind==='disable'){
     assert.equal(nav.getSelection(),undefined);assert.equal(nav.getIndex(),undefined);
     assert.equal(position.textContent,'Hit testing is disabled.');assert.equal(input.value,'');assert.equal(input.max,'0');
     assert.equal(input.readOnly,true);assert.equal(value(panel,'row'),'');assert.equal(value(panel,'y'),'');
     assert.equal(status.textContent,'');assert.deepEqual(events,[undefined]);assert.equal(marker.style.display,'none');return;
    }
    const expected=kind==='goTo'?7:3,count=kind==='goTo'?10:4,point=chart.getHitTargetAt(expected).source.point;
    const selection=nav.getSelection();
    assert.equal(nav.getIndex(),expected);assert.equal(selection.index,expected);assert.equal(selection.count,count);
    assert.equal(selection.frame,chart.getFrame());assert.deepEqual(selection.hit.source.point,point);
    assert.equal(position.textContent,`Position: ${expected+1} / ${count}`);
    assert.equal(input.value,String(expected+1));assert.equal(input.max,String(count));
    assert.equal(value(panel,'row'),String(expected+1));assert.equal(value(panel,'y'),String(point.y));
    assert.equal(action(panel,'next').getAttribute('aria-disabled'),String(expected===count-1));
    if(kind==='goTo')assert.match(status.textContent,new RegExp('Y: '+point.y));else assert.equal(status.textContent,'');
    assert.deepEqual(events,[expected]);assert.equal(marker.style.display,'');
   }finally{off();layer.destroy();nav.destroy();chart.destroy();}
  });
 }
}

for(const reenter of [false,true]){
 test(`automatic refresh failure ${reenter?'preserves newer selection from structural read':'invalidates obsolete selection'}`,()=>{
  const f=engine(cfg(rows.slice(0,10))),root=fixture(),overlay=fixture(),chart=f.chart;
  let nav,reads=0,armed=false;
  const structural={
   on:chart.on.bind(chart),getHitTargetCount:chart.getHitTargetCount.bind(chart),getHitTargetAt:chart.getHitTargetAt.bind(chart),
   getFrame(){
    const frame=chart.getFrame();
    if(armed&&++reads===5&&reenter){armed=false;nav.goTo(1);}
    return frame;
   }
  };
  nav=mountDatumNavigator(structural,root);nav.goTo(5);
  const layer=mountDatumHighlight(nav,overlay),marker=role(overlay,'datum-highlight'),position=role(root,'datum-position');
  const error=new Error('one-shot panel failure'),descriptor=Object.getOwnPropertyDescriptor(position,'textContent'),events=[];
  Object.defineProperty(position,'textContent',{configurable:true,get(){return descriptor.value;},set(){Object.defineProperty(position,'textContent',descriptor);throw error;}});
  const off=nav.on('change',()=>events.push(nav.getIndex()));
  try{
   armed=true;
   assert.throws(()=>chart.update(cfg(rows.slice(0,4).map(p=>({...p,y:p.y+100})))),failure=>{
    assert.ok(failure instanceof ChartEventError);assert.equal(failure.errors.length,1);assert.equal(failure.errors[0],error);return true;
   });
   if(reenter){
    const selection=nav.getSelection();
    assert.ok(selection);assert.equal(selection.frame,chart.getFrame());assert.equal(selection.index,1);assert.equal(selection.count,4);
    assert.equal(nav.getIndex(),1);assert.equal(value(root,'y'),'102');assert.equal(position.textContent,'Position: 2 / 4');
    assert.equal(role(root,'datum-jump').value,'2');assert.equal(marker.style.display,'');assert.deepEqual(events,[1]);
   }else{
    assert.equal(nav.getSelection(),undefined);assert.equal(nav.getIndex(),undefined);assert.equal(marker.style.display,'none');
    assert.deepEqual(events,[undefined]);
    chart.update(cfg(rows.slice(0,4)));assert.equal(nav.getIndex(),0);assert.equal(value(root,'y'),'1');
   }
  }finally{off();layer.destroy();nav.destroy();chart.destroy();}
 });
}

test('highlight preparation cannot overwrite a newer selected frame, empty layer or detached marker',()=>{
 const spec=cfg([{x:20,y:25},{x:70,y:80}],{width:400,height:300,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]}});
 const next={...spec,width:600,height:400,series:[{kind:'scatter',id:'a',data:[{x:15,y:10},{x:85,y:90}]}]};
 const observe=(object,key,trigger)=>Object.freeze({...object,get [key](){trigger();return object[key];}});
 for(const field of ['selection','hit','frame','plot','geometry','x','width'])for(const kind of ['new','empty','destroy','throw']){
  const f=engine(spec),nav=mountDatumNavigator(f.chart,fixture()),root=fixture();
  const error=new Error('retired selection accessor failed');let armed=false,reads=0,layer;
  const trigger=()=>{
   if(!armed)return;armed=false;
   if(kind==='destroy')layer.destroy();
   else f.chart.update(kind==='empty'?{...next,series:[]}:next);
   if(kind==='throw')throw error;
  };
  const source={on:(...args)=>nav.on(...args),getSelection(){
   reads++;const s=nav.getSelection();if(!armed||!s)return s;
   if(field==='selection'){trigger();return s;}
   if(field==='hit'||field==='frame')return observe(s,field,trigger);
   if(field==='plot'||field==='width')return {...s,frame:observe(s.frame,field,trigger)};
   if(field==='geometry')return {...s,hit:observe(s.hit,field,trigger)};
   return {...s,hit:{...s.hit,geometry:observe(s.hit.geometry,field,trigger)}};
  }};
  layer=mountDatumHighlight(source,root);
  const marker=role(root,'datum-highlight'),ring=role(marker,'datum-highlight-inner');
  const attrs=()=>[marker.getAttribute('viewBox'),ring.getAttribute('cx'),ring.getAttribute('cy'),ring.getAttribute('r')];
  const prior=attrs(),label=field+'/'+kind;
  try{
   armed=true;
   if(kind==='throw')assert.throws(()=>nav.goTo(1),e=>e instanceof AggregateError&&e.errors.includes(error),label);
   else nav.goTo(1);
   assert.equal(reads,kind==='destroy'?2:3,label);
   if(kind==='new'||kind==='throw'){
    const {frame,hit}=nav.getSelection();
    assert.equal(marker.style.display,'',label);
    assert.deepEqual(attrs(),[`0 0 ${frame.width} ${frame.height}`,String(hit.geometry.x),String(hit.geometry.y),'5'],label);
   }else{
    assert.equal(marker.style.display,'none',label);
    assert.deepEqual(attrs(),prior,label);
    if(kind==='destroy')assert.equal(root.children.length,0,label);
    else assert.equal(nav.getSelection(),undefined,label);
   }
  }finally{layer.destroy();nav.destroy();f.chart.destroy();}
 }
});

test('current highlight read failures retain existing reporting and hide policy',()=>{
 const f=engine(),nav=mountDatumNavigator(f.chart,fixture()),root=fixture(),error=new Error('current read failed');let mode;
 const source={on:(...args)=>nav.on(...args),getSelection(){
  if(mode==='selection')throw error;
  const selected=nav.getSelection();
  return mode==='geometry'?{...selected,hit:{...selected.hit,get geometry(){throw error;}}}:selected;
 }};
 const layer=mountDatumHighlight(source,root),marker=role(root,'datum-highlight');
 try{
  for(const [next,display] of [['selection',''],['geometry','none']]){
   mode=next;assert.throws(()=>nav.goTo(1),e=>e instanceof AggregateError&&e.errors.includes(error));
   assert.equal(marker.style.display,display);
   mode=undefined;nav.goTo(1);assert.equal(marker.style.display,'');
  }
 }finally{layer.destroy();nav.destroy();f.chart.destroy();}
});
