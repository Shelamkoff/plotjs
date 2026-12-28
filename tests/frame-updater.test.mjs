import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createChartEngine,createFrameUpdater,ChartEventError} from '../dist/index.js';

const spec=y=>({width:320,height:240,xAxis:{domain:[0,1]},yAxis:{domain:[0,10]},hitTesting:true,series:[{id:'a',kind:'line',data:[{x:0,y}]}]});
function fixture(){
 const renderer={calls:0,fail:false,render(){this.calls++;if(this.fail)throw Error('render failed');},destroy(){}};
 const chart=createChartEngine(spec(1),renderer);
 let id=0;const queued=new Map(),history=new Map();
 const scheduler={requests:0,cancels:0,failRequest:false,failCancel:false,request(cb){this.requests++;if(this.failRequest)throw Error('request failed');const key=id++;queued.set(key,cb);history.set(key,cb);return key;},cancel(key){this.cancels++;if(this.failCancel)throw Error('cancel failed');queued.delete(key);}};
 const fire=()=>{const [key,cb]=queued.entries().next().value;queued.delete(key);cb();};
 return {chart,renderer,scheduler,queued,history,fire};
}
const value=c=>c.getScene().hitTargets[0].source.point.y;

test('frame updater coalesces complete specs, commits once and stays synchronous on flush',()=>{
 const {chart,renderer,scheduler,queued,history,fire}=fixture(),u=createFrameUpdater(chart,scheduler);let updates=0;
 chart.on('update',()=>updates++);
 u.schedule(spec(2));u.schedule(spec(3));u.schedule(spec(4));
 assert.equal(scheduler.requests,1);assert.equal(queued.size,1);assert.equal(value(chart),1);assert.equal(updates,0);
 fire();assert.equal(value(chart),4);assert.equal(renderer.calls,2);assert.equal(updates,1);
 u.schedule(spec(5));u.flush();assert.equal(value(chart),5);assert.equal(queued.size,0);assert.equal(updates,2);
 history.get(1)();u.flush();assert.equal(updates,2);chart.destroy();
});
test('cancel and destroy discard pending specs, including callbacks already dispatched',()=>{
 const {chart,scheduler,history,queued}=fixture(),u=createFrameUpdater(chart,scheduler);
 u.schedule(spec(2));u.cancel();u.cancel();history.get(0)();assert.equal(value(chart),1);
 u.schedule(spec(3));chart.destroy();assert.equal(queued.size,0);history.get(1)();
 assert.throws(()=>u.schedule(spec(4)),/destroyed/);assert.throws(()=>u.flush(),/destroyed/);u.cancel();u.destroy();
});
test('explicit updater destruction does not destroy its chart',()=>{
 const {chart,scheduler,queued,history}=fixture(),u=createFrameUpdater(chart,scheduler);
 u.schedule(spec(2));u.destroy();u.destroy();assert.equal(queued.size,0);history.get(0)();assert.equal(value(chart),1);
 chart.update(spec(3));assert.equal(value(chart),3);chart.destroy();
});
test('updates scheduled by observers survive the current commit; no immediate nested update',()=>{
 const {chart,scheduler,queued,fire}=fixture(),u=createFrameUpdater(chart,scheduler);
 let first=true;chart.on('update',()=>{if(first){first=false;u.schedule(spec(8));}});
 u.schedule(spec(2));fire();assert.equal(value(chart),2);assert.equal(queued.size,1);fire();assert.equal(value(chart),8);chart.destroy();
});
test('build/render failures and committed listener failures are distinct; later frames recover',()=>{
 const {chart,scheduler,renderer,fire}=fixture(),u=createFrameUpdater(chart,scheduler);
 u.schedule(spec(99));assert.throws(fire,/outside fixed domain/);assert.equal(value(chart),1);
 renderer.fail=true;u.schedule(spec(2));assert.throws(()=>u.flush(),/render failed/);assert.equal(value(chart),1);renderer.fail=false;
 const off=chart.on('update',()=>{throw Error('listener');});u.schedule(spec(3));assert.throws(fire,ChartEventError);assert.equal(value(chart),3);off();
 u.schedule(spec(4));fire();assert.equal(value(chart),4);chart.destroy();
});
test('request and cancel failures invalidate stale tickets; cleanup is idempotent',()=>{
 const {chart,scheduler,history,fire}=fixture(),u=createFrameUpdater(chart,scheduler);
 scheduler.failRequest=true;assert.throws(()=>u.schedule(spec(2)),/request failed/);scheduler.failRequest=false;
 u.schedule(spec(3));scheduler.failCancel=true;assert.throws(()=>u.flush(),/cancel failed/);history.get(0)();assert.equal(value(chart),1);
 scheduler.failCancel=false;u.schedule(spec(4));history.get(1)();assert.equal(value(chart),4);u.schedule(spec(5));scheduler.failCancel=true;
 assert.throws(()=>u.destroy(),/cancel failed/);history.get(2)();assert.equal(value(chart),4);u.destroy();chart.destroy();
});
test('scheduler must defer callbacks and support cancellation; use a supplied scheduler outside browsers',()=>{
 const {chart}=fixture();assert.throws(()=>createFrameUpdater(chart,{request(){}}),/scheduler/);
 const u=createFrameUpdater(chart,{request(cb){cb();return 0;},cancel(){}});
 assert.throws(()=>u.schedule(spec(2)),/defer/);assert.equal(value(chart),1);u.destroy();
 const originals=['requestAnimationFrame','cancelAnimationFrame'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]);
 try{
  for(const [name] of originals)Object.defineProperty(globalThis,name,{configurable:true,value:undefined});
  assert.throws(()=>createFrameUpdater(chart),/requestAnimationFrame/);
 }finally{
  for(const [name,descriptor] of originals)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];
  chart.destroy();
 }
});
test('direct update does not cancel a queued complete spec',()=>{
 const {chart,scheduler,fire}=fixture(),u=createFrameUpdater(chart,scheduler);
 u.schedule(spec(2));chart.update(spec(3));fire();assert.equal(value(chart),2);chart.destroy();
});
test('native default scheduler binds request/cancel to the host receiver',()=>{
 const originalRequest=Object.getOwnPropertyDescriptor(globalThis,'requestAnimationFrame'),originalCancel=Object.getOwnPropertyDescriptor(globalThis,'cancelAnimationFrame');
 const {chart,scheduler,fire,queued}=fixture();
 try{
  Object.defineProperty(globalThis,'requestAnimationFrame',{configurable:true,value:function(cb){assert.equal(this,globalThis);return scheduler.request(cb);}});
  Object.defineProperty(globalThis,'cancelAnimationFrame',{configurable:true,value:function(id){assert.equal(this,globalThis);scheduler.cancel(id);}});
  const u=createFrameUpdater(chart);u.schedule(spec(7));fire();assert.equal(value(chart),7);
  u.schedule(spec(9));chart.destroy();assert.equal(queued.size,0);
 }finally{
  if(originalRequest)Object.defineProperty(globalThis,'requestAnimationFrame',originalRequest);else delete globalThis.requestAnimationFrame;
  if(originalCancel)Object.defineProperty(globalThis,'cancelAnimationFrame',originalCancel);else delete globalThis.cancelAnimationFrame;
 }
});
test('core entry import neither accesses the DOM nor schedules work',()=>{
 // Static imports in this file run before its tests; they cannot test
 // import-time host access. Use a fresh process with hostile host getters.
 const cwd=fileURLToPath(new URL('../',import.meta.url));
 const script=`
  const reads=[];
  for(const name of ['window','document','requestAnimationFrame','cancelAnimationFrame']){
   Object.defineProperty(globalThis,name,{configurable:true,get(){reads.push(name);throw Error('Unexpected host access: '+name);}});
  }
  const api=await import('./dist/index.js');
  if(typeof api.createFrameUpdater!=='function')throw Error('Core entry did not expose createFrameUpdater');
  if(reads.length)throw Error('Swallowed import-time host access: '+reads.join(','));
  process.stdout.write('import-complete');
 `;
 const result=spawnSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',timeout:10000});
 assert.ifError(result.error);assert.equal(result.signal,null);assert.equal(result.status,0,result.stderr);
 assert.equal(result.stdout,'import-complete');
});
test('queued specifications are borrowed until commit, not deep copied or interpreted as deltas',()=>{
 const {chart,scheduler,fire}=fixture(),u=createFrameUpdater(chart,scheduler),next=spec(2);
 u.schedule(next);next.series[0].data[0].y=5;fire();assert.equal(value(chart),5);chart.destroy();
});

test('lazy factories resolve only the latest payload at frame or flush time',()=>{
 const {chart,scheduler,fire,queued}=fixture(),u=createFrameUpdater(chart,scheduler);let calls=0,y=3;
 u.scheduleLazy(()=>{throw Error('superseded factory');});u.scheduleLazy(()=>{calls++;return spec(y);});
 assert.equal(calls,0);assert.equal(scheduler.requests,1);y=5;fire();assert.equal(calls,1);assert.equal(value(chart),5);
 u.scheduleLazy(()=>{throw Error('superseded factory');});u.schedule(spec(6));fire();assert.equal(value(chart),6);
 u.schedule(spec(7));u.scheduleLazy(()=>{calls++;return spec(8);});u.flush();assert.equal(calls,2);assert.equal(queued.size,0);assert.equal(value(chart),8);chart.destroy();
});
test('lazy cancellation and destruction do not evaluate pending factories',()=>{
 const {chart,scheduler,history,renderer,queued}=fixture(),u=createFrameUpdater(chart,scheduler);
 let evaluations=0;const never=()=>{evaluations++;throw Error('must not evaluate');};
 u.scheduleLazy(never);u.cancel();history.get(0)();
 assert.equal(evaluations,0);assert.equal(value(chart),1);assert.equal(renderer.calls,1);
 u.scheduleLazy(never);chart.destroy();history.get(1)();
 assert.throws(()=>u.scheduleLazy(never),/destroyed/);u.cancel();
 assert.equal(evaluations,0);assert.equal(renderer.calls,1);assert.equal(queued.size,0);
});
test('lazy factory errors leave the chart unchanged and later frames recover',()=>{
 const {chart,scheduler,fire}=fixture(),u=createFrameUpdater(chart,scheduler);
 assert.throws(()=>u.scheduleLazy(null),TypeError);
 u.scheduleLazy(()=>{throw Error('factory failed');});assert.throws(fire,/factory failed/);assert.equal(value(chart),1);
 u.scheduleLazy(()=>spec(99));assert.throws(()=>u.flush(),/outside fixed domain/);assert.equal(value(chart),1);
 u.scheduleLazy(()=>spec(4));fire();assert.equal(value(chart),4);chart.destroy();
});
test('lazy factories can queue a later frame but not flush recursively',()=>{
 const {chart,scheduler,fire,queued}=fixture(),u=createFrameUpdater(chart,scheduler);
 u.scheduleLazy(()=>{u.scheduleLazy(()=>spec(8));assert.throws(()=>u.flush(),/busy/);return spec(2);});
 fire();assert.equal(value(chart),2);assert.equal(queued.size,1);fire();assert.equal(value(chart),8);chart.destroy();
});
test('destroying the updater or chart inside a lazy factory discards the result',()=>{
 for(const destroyChart of [false,true]){
  const {chart,renderer,scheduler,fire,queued}=fixture(),u=createFrameUpdater(chart,scheduler);
  u.scheduleLazy(()=>{u.schedule(spec(9));if(destroyChart)chart.destroy();else u.destroy();return spec(2);});
  fire();assert.equal(renderer.calls,1);assert.equal(queued.size,0);if(!destroyChart){assert.equal(value(chart),1);chart.destroy();}
 }
});

test('lazy flush with cancellation failure does not execute the factory',()=>{
 const {chart,scheduler,history,fire}=fixture(),u=createFrameUpdater(chart,scheduler);let called=0;
 u.scheduleLazy(()=>{called++;return spec(2);});scheduler.failCancel=true;
 assert.throws(()=>u.flush(),/cancel failed/);history.get(0)();assert.equal(called,0);assert.equal(value(chart),1);
 scheduler.failCancel=false;u.scheduleLazy(()=>{called++;return spec(4);});history.get(1)();assert.equal(called,1);assert.equal(value(chart),4);chart.destroy();
});

test('scheduler callback detached before a failing cancellation cannot reach a later ticket',()=>{
 const {chart,scheduler,history}=fixture(),u=createFrameUpdater(chart,scheduler);
 u.schedule(spec(2));scheduler.failCancel=true;assert.throws(()=>u.cancel(),/cancel failed/);
 scheduler.failCancel=false;u.schedule(spec(3));history.get(0)();assert.equal(value(chart),1);
 history.get(1)();assert.equal(value(chart),3);history.get(1)();assert.equal(value(chart),3);
 u.destroy();chart.destroy();
});
test('reentrant destruction during request cancels the returned handle and makes the callback stale',()=>{
 const {chart}=fixture();let u,stale,cancels=0;
 const scheduler={request(cb){stale=cb;u.destroy();return 7;},cancel(handle){assert.equal(handle,7);cancels++;}};
 u=createFrameUpdater(chart,scheduler);u.schedule(spec(2));assert.equal(cancels,1);
 stale();assert.equal(value(chart),1);assert.throws(()=>u.flush(),/destroyed/);chart.destroy();
});

test('a newer frame committed during scheduler cancellation supersedes the outer flush',()=>{
 for(const mode of ['flush','dispatch']){
  const {chart,scheduler,queued,history,fire}=fixture();
  const cancel=scheduler.cancel.bind(scheduler);
  let u,evaluations=0;
  scheduler.cancel=handle=>{
   cancel(handle);
   if(handle===0){
    u.schedule(spec(7));
    if(mode==='flush')u.flush();else fire();
   }
  };
  u=createFrameUpdater(chart,scheduler);
  u.scheduleLazy(()=>{evaluations++;return spec(2);});
  u.flush();
  assert.equal(value(chart),7,mode);
  assert.equal(evaluations,0);
  assert.equal(queued.size,0);
  history.get(0)();history.get(1)();
  assert.equal(value(chart),7);
  u.schedule(spec(9));fire();assert.equal(value(chart),9);
  chart.destroy();
 }
});
