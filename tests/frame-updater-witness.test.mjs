import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine,createRadialChartEngine,createFrameUpdater,ChartEventError} from '../dist/index.js';

// Exercise the real synchronous chart lifecycle in both chart families.
// A single source record makes the expected committed value independent
// of the renderer, axis projection and hit-index implementation.
function fixture(kind){
 const radial=kind==='radial';
 const spec=value=>({width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},hitTesting:true,...(radial?{kind:'pie',data:[{id:'a',label:'A',color:'red',value}]}:{xAxis:{domain:[0,8]},yAxis:{domain:[0,8]},series:[{id:'a',kind:'scatter',data:[{x:4,y:value}]}]})});
 const rendered=[],events=[];let disposed=0,renderFailure;
 const chart=(radial?createRadialChartEngine:createChartEngine)(spec(1),{render(scene){rendered.push(scene.hitTargets[0].source);if(renderFailure)throw renderFailure;},destroy(){disposed++;}});
 chart.on('update',event=>events.push(event.frame));
 const source=value=>radial?{kind:'radial',datumIndex:0,datum:{id:'a',label:'A',color:'red',value}}:{kind:'cartesian',seriesId:'a',pointIndex:0,point:{x:4,y:value}};
 return {chart,spec,source,rendered,events,get disposed(){return disposed;},fail(error){renderFailure=error;}};
}
function verify(f,value,renders,updates){
 assert.equal(f.chart.getHitTargetCount(),1);assert.deepEqual(f.chart.getHitTargetAt(0).source,f.source(value));
 assert.equal(f.rendered.length,renders);assert.equal(f.events.length,updates);
 if(updates)assert.equal(f.events.at(-1),f.chart.getFrame());
}
// Cancellation may encounter a callback already dispatched by the host.
// Keep that callback and invoke it at cancellation, and again later.
function host(first=0){
 let next=first;const queued=new Map(),history=[],cancelled=[];
 const scheduler={request(cb){const id=next++;queued.set(id,cb);history.push({id,cb});scheduler.onRequest?.(cb,id);return id;},cancel(id){cancelled.push(id);const cb=queued.get(id);queued.delete(id);cb?.();scheduler.onCancel?.(id);}};
 function fire(){assert.equal(queued.size,1);const [id,cb]=queued.entries().next().value;queued.delete(id);cb();}
 return {scheduler,queued,history,cancelled,fire};
}

test('synchronous scheduler callbacks are rejected without evaluating payloads and cancel the exact returned handle',()=>{
 let checked=0;
 for(const kind of ['cartesian','radial'])for(const handle of [0,-7,0xffffffff])for(const lazy of [false,true]){
  const f=fixture(kind),h=host(handle),u=createFrameUpdater(f.chart,h.scheduler),frame=f.chart.getFrame(),scene=f.chart.getScene();let evaluated=0;
  try{
   h.scheduler.onRequest=cb=>cb();
   const schedule=()=>lazy?u.scheduleLazy(()=>{evaluated++;return f.spec(2);}):u.schedule(f.spec(2));
   assert.throws(schedule,{name:'TypeError',message:'Frame scheduler must defer callbacks'});
   assert.deepEqual(h.cancelled,[handle]);assert.equal(h.queued.size,0);assert.equal(h.history.length,1);
   h.history[0].cb();u.flush();assert.equal(evaluated,0);verify(f,1,1,0);
   assert.equal(f.chart.getFrame(),frame);assert.deepEqual(f.chart.getScene(),scene);
   h.scheduler.onRequest=undefined;u.scheduleLazy(()=>{evaluated++;return f.spec(3);});
   h.history[0].cb();verify(f,1,1,0);assert.equal(evaluated,0);
   h.fire();verify(f,3,2,1);assert.equal(evaluated,1);assert.equal(h.queued.size,0);
   assert.deepEqual(f.rendered,[f.source(1),f.source(3)]);checked++;
  }finally{u.destroy();f.chart.destroy();}
  assert.equal(f.disposed,1);
 }
 assert.equal(checked,12);
});

test('cancelling or flushing during request cancels the returned handle without losing a replacement request',()=>{
 let checked=0;
 for(const kind of ['cartesian','radial'])for(const action of ['cancel','flush'])for(const replace of [false,true])for(const first of [0,-7]){
  const f=fixture(kind),h=host(first),u=createFrameUpdater(f.chart,h.scheduler);let initialCalls=0,nextCalls=0;
  try{
   h.scheduler.onRequest=()=>{
    h.scheduler.onRequest=undefined;
    u[action]();
    if(replace)u.scheduleLazy(()=>{nextCalls++;return f.spec(4);});
   };
   u.scheduleLazy(()=>{initialCalls++;return f.spec(2);});
   const flushed=action==='flush',committed=flushed?2:1,rendered=flushed?2:1,updates=flushed?1:0;
   assert.equal(initialCalls,flushed?1:0);assert.equal(nextCalls,0);
   assert.deepEqual(h.cancelled,[first]);assert.equal(h.queued.size,replace?1:0);
   assert.equal(h.history.length,replace?2:1);assert.ok(!h.queued.has(first));
   h.history[0].cb();verify(f,committed,rendered,updates);assert.equal(nextCalls,0);
   if(replace){h.fire();verify(f,4,rendered+1,updates+1);assert.equal(nextCalls,1);}
   else{u.flush();verify(f,committed,rendered,updates);}
   assert.equal(h.queued.size,0);checked++;
  }finally{u.destroy();f.chart.destroy();}
  assert.equal(f.disposed,1);
 }
 assert.equal(checked,16);
});

test('producer, validation, renderer and committed observer failures preserve later scheduled work',()=>{
 let checked=0;
 for(const kind of ['cartesian','radial'])for(const action of ['frame','flush'])for(const failure of ['factory','validation','renderer','observer']){
  const f=fixture(kind),h=host(),u=createFrameUpdater(f.chart,h.scheduler),error=new Error('injected '+failure),before=f.chart.getFrame(),scene=f.chart.getScene();
  let firstCalls=0,laterCalls=0,unsubscribe;
  const later=()=>{laterCalls++;return f.spec(4);};
  try{
   if(failure==='observer')unsubscribe=f.chart.on('update',()=>{u.scheduleLazy(later);throw error;});
   if(failure==='renderer')f.fail(error);
   u.scheduleLazy(()=>{
    firstCalls++;
    if(failure!=='observer')u.scheduleLazy(later);
    if(failure==='factory')throw error;
    return f.spec(failure==='validation'?(kind==='radial'?-1:99):2);
   });
   const run=()=>action==='frame'?h.fire():u.flush();
   if(failure==='observer')assert.throws(run,e=>e instanceof ChartEventError&&e.eventType==='update'&&e.errors.length===1&&e.errors[0]===error);
   else if(failure==='validation')assert.throws(run,{name:'RangeError',message:kind==='radial'?'Radial value must be finite and nonnegative':/Value outside fixed domain/});
   else assert.throws(run,e=>e===error);
   assert.equal(firstCalls,1);assert.equal(laterCalls,0);assert.equal(h.history.length,2);
   assert.deepEqual(h.cancelled,action==='flush'?[0]:[]);assert.deepEqual([...h.queued.keys()],[1]);
   const committed=failure==='observer',renders=failure==='renderer'||committed?2:1,updates=committed?1:0,value=committed?2:1;
   verify(f,value,renders,updates);
   if(committed)assert.notEqual(f.chart.getFrame(),before);else{assert.equal(f.chart.getFrame(),before);assert.deepEqual(f.chart.getScene(),scene);}
   h.history[0].cb();verify(f,value,renders,updates);assert.equal(laterCalls,0);
   unsubscribe?.();f.fail(undefined);h.fire();verify(f,4,renders+1,updates+1);
   assert.equal(laterCalls,1);assert.equal(h.queued.size,0);h.history[0].cb();h.history[1].cb();u.flush();verify(f,4,renders+1,updates+1);
   assert.equal(firstCalls,1);assert.equal(laterCalls,1);checked++;
  }finally{unsubscribe?.();u.destroy();f.chart.destroy();}
  assert.equal(f.disposed,1);
 }
 assert.equal(checked,16);
});
