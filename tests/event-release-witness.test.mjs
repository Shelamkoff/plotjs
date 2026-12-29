import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createChartEngine} from '../dist/index.js';
import {attachInteractions} from '../dist/interaction.js';

// A real chart and binding, with only the external DOM listener port
// replaced. Removal can report failure after deleting a registration.
function scenario(orientation,failing){
 const config={width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,hitTesting:true,
  xAxis:{domain:[0,8],viewport:[0,8]},yAxis:{domain:[0,8],viewport:[0,8]},series:[{id:'a',kind:'scatter',data:[{x:2,y:4}],style:{radius:2}}]};
 const trace=[],removed=[],listeners=new Map(),hostError=new Error('remove failed'),leaveError=new Error('leave failed'),destroyError=new Error('destroy failed');
 const target={addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type,fn){removed.push([type,listeners.get(type)===fn]);listeners.delete(type);if(failing&&type==='pointermove')throw hostError;}};
 const chart=createChartEngine(config,{render(){},destroy(){}}),frame=chart.getFrame();
 const binding=attachInteractions(chart,target,{tolerance:0,mapPointer(p){trace.push('map');return p;}});
 const stale=[...listeners.values()],off=[],observed=[];
 try{
  // Subscribe to multiple distinct buckets before clearing them from
  // inside the first move listener. The second move must not run even
  // when destroy reports failures in host removal and its observers.
  off.push(binding.on('leave',e=>{trace.push('leave');observed.push(e);if(failing)throw leaveError;}));
  off.push(binding.on('destroy',e=>{trace.push('destroy');observed.push(e);if(failing)throw destroyError;}));
  off.push(binding.on('move',e=>{trace.push('first move');observed.push(e);binding.destroy();}));
  off.push(binding.on('move',()=>trace.push('late move')));
  off.push(binding.on('select',()=>trace.push('select')));
  const [x,y]=orientation==='horizontal'?[96,64]:[64,96],pointer={clientX:x,clientY:y,isPrimary:true,button:0};
  const dispatch=()=>stale[0](pointer);
  if(failing)assert.throws(dispatch,error=>{
   assert.ok(error instanceof AggregateError);assert.equal(error.message,'Pointer move listeners failed');assert.equal(error.errors.length,1);
   const cleanup=error.errors[0];assert.ok(cleanup instanceof AggregateError);assert.equal(cleanup.message,'Interaction cleanup failed');
   assert.equal(cleanup.errors.length,3);for(const [i,e] of [hostError,leaveError,destroyError].entries())assert.equal(cleanup.errors[i],e);
   return true;
  });else dispatch();
  assert.deepEqual(trace,['map','first move','leave','destroy']);
  assert.deepEqual(removed,['pointermove','pointerleave','pointercancel','click','pointerdown','pointerup'].map(type=>[type,true]));assert.equal(listeners.size,0);
  assert.deepEqual(observed,[{type:'move',position:{x,y},frame,hit:{source:{kind:'cartesian',seriesId:'a',pointIndex:0,point:{x:2,y:4}},geometry:{kind:'circle',x,y,radius:2},distance:0}}, {type:'leave',reason:'destroy'},{type:'destroy'}]);
  for(const fn of stale)fn(pointer);for(const unsubscribe of off){unsubscribe();unsubscribe();}
  binding.destroy();chart.update({...config,width:256});assert.equal(chart.getFrame().width,256);
  assert.deepEqual(trace,['map','first move','leave','destroy']);assert.equal(removed.length,6);
  assert.throws(()=>binding.on('move',()=>{}),{name:'Error',message:'Interaction has been destroyed'});
 }finally{binding.destroy();chart.destroy();}
}
test('destroying a binding during move delivery clears every remaining listener even if cleanup fails',()=>{
 for(const orientation of ['vertical','horizontal'])for(const failing of [false,true])scenario(orientation,failing);
});

// Use a fresh process for GC and retain actual unsubscribe handles, not
// just their count. A live subscription is the positive control for
// each collection phase. All expected identities are independently named.
async function probe(){
 const assert=(await import('node:assert/strict')).default;
 const {EventHub}=await import('./dist/events.js');
 const root={handles:[],hub:new EventHub()},refs=new Map(),trace=[],failure=new Error('clear and re-register');
 globalThis.plotjsEventRoots=root;
 const track=(name,value)=>{refs.set(name,new WeakRef(value));return value;};
 track('hub',root.hub);
 function register(type,name,action){
  const payload=track(name+' payload',new Float64Array([name.length]));
  const listener=track(name+' listener',event=>{trace.push([name,event,payload[0]]);action?.();});
  const off=root.hub.on(type,listener);root.handles.push(off);return off;
 }
 function setup(){
  const off=register('move','removed');
  register('leave','left');
  register('move','clearer',()=>{root.hub.clear();register('move','new');throw failure;});
  register('move','skipped');register('destroy','terminal');
  off();off();
 }
 async function collect(names){
  for(let i=0;i<16;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc();}
  await new Promise(resolve=>setImmediate(resolve));
  const actual=[...refs].filter(([,ref])=>ref.deref()!==undefined).map(([name])=>name).sort();
  const expected=['hub',...names.flatMap(name=>[name+' listener',name+' payload'])];
  assert.deepEqual(actual,root.hub?expected.sort():expected.slice(1).sort());
 }
 setup();assert.equal(root.handles.length,5);
 await collect(['left','clearer','skipped','terminal']);
 assert.equal(globalThis.plotjsEventRoots,root);
 const errors=root.hub.emit('move',1);assert.equal(errors.length,1);assert.equal(errors[0],failure);
 assert.deepEqual(trace,[['clearer',1,7]]);assert.equal(root.handles.length,6);
 // Retain every old handle, and prove that its stale removal cannot
 // remove the replacement bucket created in the same emission.
 await collect(['new']);
 for(const off of root.handles.slice(0,5)){off();off();}
 assert.deepEqual(root.hub.emit('leave',2),[]);assert.deepEqual(root.hub.emit('destroy',2),[]);assert.deepEqual(root.hub.emit('move',2),[]);
 assert.deepEqual(trace,[['clearer',1,7],['new',2,3]]);
 root.hub.clear();await collect([]);
 delete root.hub;await collect([]);
 assert.equal(globalThis.plotjsEventRoots,root);assert.equal(root.handles.length,6);for(const off of root.handles)off();
 process.stdout.write(JSON.stringify({tracked:refs.size,retainedHandles:root.handles.length,phases:4,delivered:trace.length}));
}
test('clear during emission releases every old listener while a replacement subscription remains alive',()=>{
 const child=spawnSync(process.execPath,['--expose-gc','--input-type=module','-e','await ('+probe.toString()+')()'],{cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',timeout:30000});
 assert.ifError(child.error);assert.equal(child.signal,null);assert.equal(child.status,0,child.stderr);
 assert.deepEqual(JSON.parse(child.stdout),{tracked:13,retainedHandles:6,phases:4,delivered:2});
});
