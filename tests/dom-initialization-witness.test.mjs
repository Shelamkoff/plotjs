import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine} from '../dist/index.js';
import {attachInteractions,attachViewportNavigation,observeChartSize} from '../dist/interaction.js';

const config={width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},hitTesting:true,
 xAxis:{domain:[0,8],viewport:[0,8]},yAxis:{domain:[0,8],viewport:[0,8]},series:[{id:'a',kind:'scatter',data:[{x:2,y:4}],style:{radius:2}}]};
const kinds=[
 {name:'interaction',types:['pointermove','pointerleave','pointercancel','click','pointerdown','pointerup'],message:'Interaction destroyed during initialization',initialization:'Interaction initialization and cleanup failed',cleanup:'Interaction cleanup failed',bind:(chart,target,mapper)=>attachInteractions(chart,target,{mapPointer:mapper,tolerance:0})},
 {name:'navigation',types:['wheel','pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'],message:'Viewport binding destroyed during initialization',initialization:'DOM binding initialization and cleanup failed',cleanup:'Viewport binding cleanup failed',bind:(chart,target,mapper)=>attachViewportNavigation(chart,target,{mapPointer:mapper,onChange(){}})}
];
function fixture(){
 let renders=0,disposed=0,mapped=0;
 const chart=createChartEngine(config,{render(){renders++;},destroy(){disposed++;}}),registered=[],removed=[];
 const port={getFrame:()=>chart.getFrame(),hitTest:(...args)=>chart.hitTest(...args),on(type,listener){
  const off=chart.on(type,listener);registered.push(type);return ()=>{removed.push(type);off();};
 }};
 const mapper=p=>{mapped++;return p;};
 return {chart,port,mapper,registered,removed,counts:()=>[renders,disposed,mapped]};
}
function aggregate(error,message,causes){
 assert.ok(error instanceof AggregateError);assert.equal(error.message,message);assert.equal(error.errors.length,causes.length);
 for(const [i,cause] of causes.entries())assert.equal(error.errors[i],cause,'error identity '+i);
}
function event(){return {clientX:64,clientY:96,button:0,isPrimary:true,pointerId:1,pointerType:'mouse',deltaY:-10,deltaMode:0,cancelable:true,preventDefault(){throw Error('Stale callback cancelled event');}};}
// External listener port. Record actual attempted installations/removals,
// including failures that occur before the listener is installed.
function host(){
 const live=new Map(),adds=[],removes=[];
 const target={addEventListener(type,fn,opts){
  const entry={type,fn,capture:opts?.capture===true};adds.push(entry);
  target.before?.(entry);live.set(type,entry);target.after?.(entry);
 },removeEventListener(type,fn,opts){
  const existing=live.get(type),matches=existing?.fn===fn&&existing.capture===(opts?.capture===true);
  removes.push({type,fn,capture:opts?.capture===true,matched:matches});if(matches)live.delete(type);
  target.onRemove?.(type,matches);
 }};
 return {target,live,adds,removes};
}
function checkRemovals(h,expected){
 // Independent host registrations may be cleaned in any order. Keep
 // multiplicity and matching identity, including the late retry.
 const keys=items=>items.map(([type,matched])=>type+':'+matched).sort();
 assert.deepEqual(keys(h.removes.map(r=>[r.type,r.matched])),keys(expected));
 for(const r of h.removes){const added=h.adds.find(a=>a.type===r.type);assert.equal(r.fn,added.fn);assert.equal(r.capture,added.capture);}
 assert.equal(h.live.size,0);
}
function checkDetached(f,h){
 assert.deepEqual(f.registered.slice().sort(),['destroy','update']);assert.deepEqual(f.removed.slice().sort(),['destroy','update']);
 for(const {fn} of h.adds)fn(event());assert.equal(f.counts()[2],0);
}

test('partial listener registration preserves setup and cleanup failures and leaves a usable chart',()=>{
 let checked=0;
 for(const kind of kinds)for(const type of kind.types)for(const timing of ['before','after'])for(const failingCleanup of [false,true]){
  const f=fixture(),h=host(),error=new Error('listener install failed '+type),cleanupError=new Error('listener removal failed '+type);
  const before=f.chart.getFrame();
  h.target[timing]=entry=>{if(entry.type===type)throw error;};
  h.target.onRemove=removedType=>{if(failingCleanup&&removedType===type)throw cleanupError;};
  try{
   assert.throws(()=>kind.bind(f.port,h.target,f.mapper),e=>{
    if(!failingCleanup)return e===error;
    assert.ok(e instanceof AggregateError);assert.equal(e.message,kind.initialization);assert.equal(e.errors.length,2);assert.equal(e.errors[0],error);
    aggregate(e.errors[1],kind.cleanup,[cleanupError]);return true;
   });
   const prefix=h.adds.map(a=>a.type);
   assert.equal(prefix.at(-1),type);assert.equal(new Set(prefix).size,prefix.length);assert.ok(prefix.every(t=>kind.types.includes(t)));
   checkRemovals(h,prefix.map(t=>[t,t!==type||timing==='after']));checkDetached(f,h);
   assert.equal(f.chart.getFrame(),before);assert.deepEqual(f.counts(),[1,0,0]);
   f.chart.update({...config,width:256});assert.equal(f.chart.getFrame().width,256);assert.deepEqual(f.counts(),[2,0,0]);
   f.chart.destroy();assert.deepEqual(f.counts(),[2,1,0]);assert.equal(h.removes.length,prefix.length);checked++;
  }finally{f.chart.destroy();}
 }
 assert.equal(checked,48);
});

test('late host installation after synchronous chart destruction preserves both failures and removes the late listener',()=>{
 let checked=0;
 for(const kind of kinds)for(const type of kind.types)for(const failingInstall of [false,true])for(const failingCleanup of [false,true]){
  const f=fixture(),h=host(),error=new Error('late install failed '+type),cleanupError=new Error('late removal failed '+type);
  h.target.before=entry=>{if(entry.type===type)f.chart.destroy();};
  h.target.after=entry=>{if(entry.type===type&&failingInstall)throw error;};
  h.target.onRemove=(removedType,matched)=>{if(removedType===type&&matched&&failingCleanup)throw cleanupError;};
  try{
   assert.throws(()=>kind.bind(f.port,h.target,f.mapper),e=>{
    if(failingInstall&&failingCleanup){aggregate(e,kind.message+'; rollback failed',[error,cleanupError]);return true;}
    if(failingInstall)return e===error;
    if(failingCleanup)return e===cleanupError;
    return e.constructor===Error&&e.message===kind.message;
   });
   const prefix=h.adds.map(a=>a.type);
   assert.equal(prefix.at(-1),type);assert.equal(new Set(prefix).size,prefix.length);assert.ok(prefix.every(t=>kind.types.includes(t)));
   checkRemovals(h,prefix.map(t=>[t,t!==type]).concat([[type,true]]));checkDetached(f,h);
   assert.deepEqual(f.counts(),[1,1,0]);assert.throws(()=>f.chart.getFrame(),{name:'Error',message:'Chart has been destroyed'});
   f.chart.destroy();assert.equal(h.removes.length,prefix.length+1);checked++;
  }finally{f.chart.destroy();}
 }
 assert.equal(checked,48);
});

test('late unsubscribe handles from a destroyed chart release the subscription and propagate removal failures',()=>{
 let checked=0;
 for(const kind of [...kinds,{name:'resize',message:'Resize binding destroyed during initialization',bind:(chart,target,mapper)=>observeChartSize(chart,target,mapper)}])for(const failing of [false,true]){
  const f=fixture(),h=host(),error=new Error('late unsubscribe failed'),trace=[];let observer,observed=0;
  h.target.ownerDocument={defaultView:{ResizeObserver:class {
   constructor(callback){observer=callback;}
   observe(){trace.push('observe');observed++;}
   disconnect(){trace.push('disconnect');}
  }}};
  const original=f.port.on;
  f.port.on=(type,listener)=>{const off=original(type,listener);if(type==='destroy')f.chart.destroy();return ()=>{off();if(type==='destroy'&&failing)throw error;};};
  try{
   assert.throws(()=>kind.bind(f.port,h.target,f.mapper),e=>failing?e===error:e.constructor===Error&&e.message===kind.message);
   const types=kind.name==='resize'?['destroy']:['update','destroy'];assert.ok(f.registered.includes('destroy'));assert.ok(f.registered.every(t=>types.includes(t)));assert.deepEqual(f.removed.slice().sort(),f.registered.slice().sort());
   assert.deepEqual(h.adds,[]);assert.deepEqual(h.removes,[]);assert.equal(h.live.size,0);
   assert.equal(observed,0);assert.deepEqual(trace,kind.name==='resize'?['disconnect']:[]);
   observer?.([{target:h.target,contentRect:{width:256,height:256}}]);assert.deepEqual(f.counts(),[1,1,0]);checked++;
  }finally{f.chart.destroy();}
 }
 assert.equal(checked,6);
});

test('ResizeObserver registration finishing after chart destruction preserves original observation and rollback errors',()=>{
 let checked=0;
 for(const failingObserve of [false,true])for(const failingDisconnect of [false,true]){
  const f=fixture(),element={},error=new Error('late observe failed'),cleanupError=new Error('late disconnect failed');
  let callback,live=false;const trace=[];
  element.ownerDocument={defaultView:{ResizeObserver:class {
   constructor(fn){callback=fn;}
   observe(target){trace.push('observe');assert.equal(target,element);f.chart.destroy();live=true;if(failingObserve)throw error;}
   disconnect(){trace.push(['disconnect',live]);const wasLive=live;live=false;if(wasLive&&failingDisconnect)throw cleanupError;}
  }}};
  try{
   assert.throws(()=>observeChartSize(f.port,element,f.mapper),e=>{
    if(failingObserve&&failingDisconnect){aggregate(e,'Resize binding destroyed during initialization; rollback failed',[error,cleanupError]);return true;}
    if(failingObserve)return e===error;if(failingDisconnect)return e===cleanupError;
    return e.constructor===Error&&e.message==='Resize binding destroyed during initialization';
   });
   assert.deepEqual(trace,['observe',['disconnect',false],['disconnect',true]]);assert.equal(live,false);
   assert.deepEqual(f.registered,['destroy']);assert.deepEqual(f.removed,['destroy']);
   callback([{target:element,contentRect:{width:256,height:256}}]);assert.deepEqual(f.counts(),[1,1,0]);checked++;
  }finally{f.chart.destroy();}
 }
 assert.equal(checked,4);
});
