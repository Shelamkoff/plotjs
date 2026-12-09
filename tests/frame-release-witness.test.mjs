import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Run in a fresh V8 process with explicit GC. The live updater and every
// dispatched callback are strong roots throughout the first two checks.
// A pending factory is the positive control for the WeakRef observations.
async function probe(mode){
 const assert=(await import('node:assert/strict')).default;
 const {createChartEngine,createFrameUpdater}=await import('./dist/index.js');
 const refs=new Map(),evaluations=[],renders=[];
 const track=(name,value)=>{refs.set(name,new WeakRef(value));return value;};
 const spec=y=>({width:192,height:192,xAxis:{domain:[0,8]},yAxis:{domain:[0,8]},hitTesting:true,series:[{id:'a',kind:'scatter',data:[{x:4,y}]}]});
 const root={callbacks:[],cancelled:[]};
 // Keep actual handles reachable, not merely their count or WeakRefs.
 globalThis.plotjsReleaseRoots=root;
 const requestError=new Error('request failed after saving callback');
 function factory(name,y){
  const payload=track(name+' payload',new Float64Array([y]));
  return track(name+' factory',()=>{evaluations.push(name);return spec(payload[0]);});
 }
 function setup(){
  const renderer=track('renderer',{render(scene){renders.push(scene.hitTargets[0].source.point.y);},destroy(){}});
  const chart=track('chart',createChartEngine(spec(1),renderer));
  let fail=mode==='request-failure';
  const scheduler=track('scheduler',{
   request(callback){root.callbacks.push(callback);if(fail){fail=false;throw requestError;}return root.callbacks.length-1;},
   cancel(handle){root.cancelled.push(handle);}
  });
  const updater=track('updater',createFrameUpdater(chart,scheduler));
  root.chart=chart;root.updater=updater;
  if(mode==='request-failure')assert.throws(()=>updater.scheduleLazy(factory('discarded',2)),e=>e===requestError);
  else updater.scheduleLazy(factory('discarded',2));
  updater.scheduleLazy(factory('pending',3));
 }
 async function collect(expected){
  for(let i=0;i<16;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc();}
  await new Promise(resolve=>setImmediate(resolve));
  const actual=[...refs].filter(([,ref])=>ref.deref()!==undefined).map(([name])=>name).sort();
  assert.deepEqual(actual,expected.slice().sort(),mode+' live identities');
 }
 const ownerNames=['chart','renderer','scheduler','updater'];
 setup();
 assert.equal(root.callbacks.length,mode==='request-failure'?2:1);
 assert.deepEqual(evaluations,[]);assert.deepEqual(renders,[1]);
 await collect([...ownerNames,'pending factory','pending payload']);
 assert.equal(globalThis.plotjsReleaseRoots,root);
 if(mode==='request-failure'){
  // The host really retained the failed callback. It must remain inert
  // even while another request is active and its supplier is reachable.
  root.callbacks[0]();assert.deepEqual(evaluations,[]);assert.deepEqual(renders,[1]);
 }
 root.callbacks.at(-1)();
 assert.deepEqual(evaluations,['pending']);assert.deepEqual(renders,[1,3]);
 assert.deepEqual(root.chart.getHitTargetAt(0).source.point,{x:4,y:3});
 await collect(ownerNames);
 // Executed and failed callbacks remain live; neither may hold the old
 // suppliers. Retain the destroyed updater too, then release the chart.
 root.updater.destroy();root.chart.destroy();delete root.chart;
 await collect(['updater']);
 assert.equal(globalThis.plotjsReleaseRoots,root);
 for(const callback of root.callbacks)callback();
 assert.throws(()=>root.updater.flush(),{name:'Error',message:'Frame updater has been destroyed'});
 assert.deepEqual(evaluations,['pending']);assert.deepEqual(renders,[1,3]);assert.deepEqual(root.cancelled,[]);
 process.stdout.write(JSON.stringify({mode,tracked:refs.size,callbacks:root.callbacks.length,phases:3,commits:1}));
}
function run(mode,callbacks){
 const child=spawnSync(process.execPath,['--expose-gc','--input-type=module','-e','await ('+probe.toString()+')('+JSON.stringify(mode)+')'],{cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',timeout:30000});
 assert.ifError(child.error);assert.equal(child.signal,null);assert.equal(child.status,0,child.stderr);
 assert.deepEqual(JSON.parse(child.stdout),{mode,tracked:8,callbacks,phases:3,commits:1});
}
test('superseded lazy payloads are released while the latest request and its owner remain live',()=>run('superseded',1));
test('a retained callback from a failed request releases its lazy payload without pinning a later frame',()=>run('request-failure',2));
