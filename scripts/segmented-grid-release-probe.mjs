import assert from 'node:assert/strict';
import {RingBuffer,createChartEngine} from '../dist/index.js';
import {snapshotPosition} from '../dist/ring-buffer.js';
import {writeHeapSnapshot} from 'node:v8';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertRetention,collectCheckpoint,RetentionMismatch} from './retention-checkpoint.mjs';

if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const nativeSet=WeakMap.prototype.set;
let observe;
WeakMap.prototype.set=function(key,value){
 const result=nativeSet.call(this,key,value);
 if(observe&&Array.isArray(key)&&value?.plot&&(value.stream||value.seed))observe(this,value);
 return result;
};
async function collect(){
 // WeakRef.deref pins its target for the current job. Never inspect a
 // reference while collecting; leave each synchronous inspection first.
 for(let i=0;i<8;i++){await new Promise(r=>setImmediate(r));globalThis.gc();}
 await new Promise(r=>setImmediate(r));
}
const memory=()=>{
 const {heapUsed,arrayBuffers,rss}=process.memoryUsage();
 return {heapMiB:heapUsed/2**20,arrayBufferMiB:arrayBuffers/2**20,rssMiB:rss/2**20};
};
const groups=['sources','frames','marks','coordinates','entries','streams','seeds','indices','ranges','masks','tables','buckets','buffers','directories','duplicates','contourShapes','caches'];
function tracker(){
 const sets=Object.fromEntries(groups.map(name=>[name,{seen:new WeakSet(),refs:[]}]));
 function add(name,value){
  if(value===undefined||value===null)return;
  const g=sets[name];
  if(!g.seen.has(value)){g.seen.add(value);g.refs.push(new WeakRef(value));}
 }
 function live(name){return sets[name].refs.flatMap(ref=>{const value=ref.deref();return value===undefined?[]:[value];});}
 function assertOnly(name,expected,label){
  assertRetention(label,name,live(name),expected);
 }
 function labelRetention(){
  for(const name of ['sources','frames','ranges','entries','streams','indices','caches']){
   for(const [i,ref] of sets[name].refs.entries()){
    const target=ref.deref();
    if(target===undefined)continue;
    const position=name==='sources'?snapshotPosition(target):undefined;
    // Flatten the label; V8 otherwise exposes long concatenated strings
    // under the generic "(concatenated string)" heap node name.
    ref.plotjsRetentionLabel=Buffer.from(name+':'+i+(position?':end='+position.end:''),'utf8').toString('utf8');
   }
  }
 }
 return {add,live,assertOnly,labelRetention,has:(name,value)=>sets[name].seen.has(value),counts:()=>Object.fromEntries(groups.map(name=>[name,live(name).length])),
  tracked:()=>Object.fromEntries(groups.map(name=>[name,sets[name].refs.length]))};
}
function gridObjects(value){
 const g=value?.stream??value?.seed;
 if(!g)return {entries:[],streams:[],seeds:[],indices:[],ranges:[],masks:[],tables:[],buckets:[],buffers:[],directories:[],duplicates:[],contourShapes:[]};
 const buckets=[...g.bins.filter(Boolean),g.spill],directories=g.directory?[g.directory]:[];
 return {entries:[value],streams:value.stream?[value.stream]:[],seeds:value.seed?[value.seed]:[],indices:value.index?[value.index]:[],
  ranges:g.targets?[g.targets]:[],masks:g.targets?.mask?[g.targets.mask]:[],tables:[g.bins],buckets,
  buffers:[...buckets,...directories].map(array=>array.buffer),directories,duplicates:[g.duplicates,g.duplicates.ranges],contourShapes:[g.contourShapes??g.shapes].filter(Boolean)};
}
function frameObjects(scene,all=false){
 // Sample distinct first and last marks even for highly fragmented lines.
 const marks=scene?[...new Set(all?scene.marks:[scene.marks[0],scene.marks.at(-1)].filter(Boolean))]:[];
 return {frames:scene?[scene]:[],marks,coordinates:marks.map(mark=>mark.coordinates).filter(Boolean)};
}
const cases=[
 {name:'scatter-large',kind:'scatter',capacity:80003,detached:true},
 {name:'bar-large',kind:'bar',capacity:80003,detached:true},
 {name:'bubble-large',kind:'bubble',capacity:80003,detached:true},
 {name:'bubble-sparse-small',kind:'bubble',capacity:20003,sparse:true,detached:false},
 {name:'line-bounded-large',kind:'line',capacity:80003,bounded:true,detached:true},
 {name:'line-fragmented-large',kind:'line',capacity:80003,detached:true}
];
function start(config){
 const {kind,capacity,sparse,bounded}=config;
 const ring=new RingBuffer(capacity,{snapshotStorage:'segmented'}),track=tracker();
 const row=i=>({x:(i*17%997)/10,y:i%(bounded?997:17)===16?null:(i*31%991)/10,
  size:sparse?(i%97===0?30:0):1+i%30});
 ring.appendMany(Array.from({length:capacity},(_,i)=>row(i)));
 let rendered,fail=false,cleanupFail=false,ordinal=capacity,latest,cacheRef;
 function recordFrame(scene){
  for(const [name,values] of Object.entries(frameObjects(scene)))for(const value of values)track.add(name,value);
 }
 const renderer={
  render(scene){recordFrame(scene);if(fail)throw Error('device');rendered=scene;},
  destroy(){rendered=undefined;if(cleanupFail)throw Error('cleanup');}
 };
 function spec(){
  const data=ring.snapshot();track.add('sources',data);
  return {width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,
   series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{radius:3,barWidth:4}}]};
 }
 const chart=createChartEngine(spec(),renderer);
 const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.64,100];
 function operation(fn){
  let seen;
  observe=(cache,value)=>{
   cacheRef=new WeakRef(cache);track.add('caches',cache);
   for(const [name,values] of Object.entries(gridObjects(value)))for(const object of values)track.add(name,object);
   if(value.stream?.source)track.add('sources',value.stream.source);
   seen=new WeakRef(value);
  };
  try{const result=fn();if(seen)latest=seen;return result;}
  finally{observe=undefined;}
 }
 function warm(){
  const first=operation(()=>chart.hitTest(...q));
  assert.ok(first,'Expected a hit');
  assert.deepEqual(chart.hitTest(...q),first);
  assert.ok(latest?.deref()?.stream,'Expected a real streaming index');
 }
 function advance(batch,reject=false){
  ring.appendMany(Array.from({length:batch},(_,i)=>row(ordinal+i)));ordinal+=batch;
  const candidate=spec();
  if(reject){
   const before=chart.hitTest(...q),frame=rendered;
   fail=true;
   try{assert.throws(()=>operation(()=>chart.update(candidate)),/device/);}
   finally{fail=false;}
   assert.equal(rendered,frame);assert.deepEqual(chart.hitTest(...q),before);
  }
  operation(()=>chart.update(candidate));
 }
 function check(label,unqueried=false){
  const cached=latest?.deref();
  assert.ok(cached,label+' missing cache entry');
  if(unqueried&&config.detached){
   assert.ok(cached.seed,label+' expected detached seed');
   assert.equal(cached.index,undefined);
  }else assert.ok(cached.stream,label+' expected live grid');
  const current=ring.snapshot(),expectedSources=[current];
  if(unqueried&&cached.stream)expectedSources.push(cached.stream.source);
  try{track.assertOnly('sources',expectedSources,label);}
  catch(error){
   // Emit only detached scalar diagnostics, never the source objects.
   // A failed collection must not be reclassified as a passing case.
   function position(source){
    const p=snapshotPosition(source);
    return p?{end:p.end,length:p.length}:undefined;
   }
   console.error('PLOTJS_SEGMENT_GRID_RETENTION '+JSON.stringify({node:process.version,case:config.name,label,
    expectedSources:expectedSources.map(position),liveSources:track.live('sources').map(position),
    live:track.counts(),tracked:track.tracked(),detached:Boolean(cached.seed)}));
   throw error;
  }
  // Only current memberships (including intentionally shared buckets)
  // may survive. No chain of previous grid/cache objects is allowed.
  for(const [name,values] of Object.entries(gridObjects(cached)))track.assertOnly(name,values,label);
  track.assertOnly('caches',[cacheRef?.deref()],label);
  // A small live seed may retain one indexed frame's geometry until a
  // query. Detached seeds and warmed frames must retain only current marks.
  if(!unqueried||config.detached){
   // Previously sampled boundary marks may now be shared interior marks.
   for(const [name,values] of Object.entries(frameObjects(rendered,true)))track.assertOnly(name,values.filter(value=>track.has(name,value)),label);
  }
  return {counts:track.counts(),memory:memory(),detached:Boolean(cached.seed)};
 }
 function release(){
  cleanupFail=sparse===true;
  if(cleanupFail)assert.throws(()=>chart.destroy(),/cleanup/);else chart.destroy();
  chart.destroy();ring.clear();
  assert.throws(()=>chart.getFrame(),/destroyed/);
 }
 function checkReleased(){
  for(const name of groups)track.assertOnly(name,[],'destroyed '+config.name);
  return {counts:track.counts(),memory:memory(),tracked:track.tracked()};
 }
 return {chart,ring,warm,advance,check,release,checkReleased,labelRetention:track.labelRetention};
}
async function diagnoseRetention(state){
 // Label weak handles only after the original assertion has failed.
 // Unwind that check and leave the deref job before taking a snapshot.
 // Snapshot generation may itself collect the object; report that fact.
 state.labelRetention();
 await new Promise(resolve=>setImmediate(resolve));
 const dir=mkdtempSync(join(tmpdir(),'plotjs-retention-'));
 try{
  const path=writeHeapSnapshot(join(dir,'retained.heapsnapshot'));
  const child=spawnSync(process.execPath,[fileURLToPath(new URL('./heap-retention-report.mjs',import.meta.url)),path],
   {encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
  if(child.stdout)process.stdout.write(child.stdout);
  if(child.stderr)process.stderr.write(child.stderr);
  if(child.error||child.status!==0)console.error('PLOTJS_RETENTION_DIAGNOSTIC_FAILED '+String(child.error??child.status));
 }finally{rmSync(dir,{recursive:true,force:true});}
}
async function checkpoint(state,label,unqueried=false,released=false){
 try{
  const {value,attempts}=await collectCheckpoint(collect,
   ()=>released?state.checkReleased():state.check(label,unqueried),
   (error,attempt)=>console.log('PLOTJS_RETENTION_RETRY '+JSON.stringify({label,error:error.message,group:error.group,expected:error.expected,actual:error.actual,attempt})));
  if(attempts>1)console.log('PLOTJS_RETENTION_RECOVERED '+JSON.stringify({label,attempts}));
  return value;
 }catch(error){
  if(error instanceof RetentionMismatch&&process.env.PLOTJS_RETENTION_PATHS==='1'){
   try{await diagnoseRetention(state);}catch(diagnostic){console.error('PLOTJS_RETENTION_DIAGNOSTIC_FAILED '+String(diagnostic));}
  }
  throw error;
 }
}
async function phase(config){
 const state=start(config);
 state.warm();
 const initial=await checkpoint(state,'initial');
 let unqueried;
 for(let step=1;step<=12;step++){
  // The rejected candidate must not replace the last committed index.
  // Warm before the failure so the comparison does not accidentally
  // measure a new index built outside the recording hook.
  if(step===6)state.warm();
  state.advance([1,17,257,1031][(step-1)%4],step===6);
  if(step===1||step===4||step===7||step===10){
   unqueried=await checkpoint(state,'unqueried '+step,true);
  }
  if(step%3===0)state.warm();
 }
 const active=await checkpoint(state,'final warm');
 state.release();
 const released=await checkpoint(state,'destroyed',false,true);
 console.log('PLOTJS_SEGMENT_GRID_RELEASE '+JSON.stringify({node:process.version,...config,steps:12,initial,unqueried,active,released,allCollected:true}));
}
const requested=process.argv.slice(2);
for(const name of requested)if(!cases.some(config=>config.name===name))throw Error('Unknown ownership case '+name);
try{for(const config of cases)if(!requested.length||requested.includes(config.name))await phase(config);}
finally{WeakMap.prototype.set=nativeSet;observe=undefined;}
