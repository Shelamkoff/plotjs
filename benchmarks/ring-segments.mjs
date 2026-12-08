import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
const base='ded1dc4930de2e8e1e18d8d9103c3b1c4204221d',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-segments-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
 const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
 assert.ok(files.length>=40,'Pinned baseline unavailable');
 for(const path of [...files,'tsconfig.json']){
  const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
 }
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
function stats(v){const a=v.toSorted((x,y)=>x-y);return {p50:a[a.length>>1],p95:a[Math.ceil(a.length*.95)-1]};}
function equalRows(a,b){
 assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++){
  assert.ok(Object.is(a.xAt(i),b.xAt(i)));assert.ok(Object.is(a.yAt(i),b.yAt(i)));assert.ok(Object.is(a.sizeAt(i),b.sizeAt(i)));
 }
}
function allocation(fn){
 const original=globalThis.Float64Array;
 let bytes=0,arrays=0,value;
 try{
  globalThis.Float64Array=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);bytes+=a.byteLength;arrays++;return a;}});
  value=fn();
 }finally{globalThis.Float64Array=original;}
 return {value,bytes,arrays};
}
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist/index.js')).href);
 const {columnarSummary:priorSummary,countNonNull:priorCount}=await import(pathToFileURL(join(temp,'dist/data.js')).href);
 // Historical builds predate visibleCount; compare the common contract
 // and independently verify the new scalar against the original count.
 function equalSummary(a,b){
  const {visibleCount,...metadata}=b.summary(b.snapshot);
  assert.deepEqual(metadata,a.summary(a.snapshot));
  assert.equal(visibleCount,priorCount(a.snapshot));
 }
 for(const capacity of [100000,1000000])for(const mode of ['continuous','gaps','fragmented']){
  const row=i=>({x:(i%1009)/1009,y:mode==='fragmented'&&i%2===0||mode==='gaps'&&i%997===0?null:(i*17%1013)/1013,size:i%13===0?undefined:i%31});
  const raw={x:Float64Array.from({length:capacity},(_,i)=>row(i).x),y:Float64Array.from({length:capacity},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:capacity},(_,i)=>row(i).size??NaN)};
  const cfg=data=>({width:800,height:400,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:false,series:[{id:'a',kind:'scatter',data}]});
  function make(name,api,summary,options){
   const ring=new api.RingBuffer(capacity,options);ring.appendMany(new api.ColumnarData(raw));
   const t=performance.now(),snapshot=ring.snapshot(),coldMs=performance.now()-t;
   const entry={name,api,summary,ring,snapshot,coldMs,scene:undefined,publish:[],model:[],total:[],sequential:[],random:[],rebuild:[]};
   entry.chart=api.createChartEngine(cfg(snapshot),{render(scene){entry.scene=scene;},destroy(){entry.scene=undefined;}});
   return entry;
  }
  const entries=[make('parent',prior,priorSummary),make('contiguous',current,columnarSummary,{snapshotStorage:'contiguous'}),make('segmented',current,columnarSummary,{snapshotStorage:'segmented'})];
  const batch=100;
  for(let trial=0;trial<15;trial++){
   const rows=Array.from({length:batch},(_,i)=>row(capacity+trial*batch+i));
   const order=entries.map((_,i)=>entries[(i+trial)%entries.length]);
   for(const e of order){
    e.ring.appendMany(rows);
    const t=performance.now(),snapshot=e.ring.snapshot(),u=performance.now();
    e.chart.update(cfg(snapshot));const v=performance.now();
    e.snapshot=snapshot;
    if(trial>=5){e.publish.push(u-t);e.model.push(v-u);e.total.push(v-t);}
   }
   for(const e of entries.slice(1))equalSummary(entries[0],e);
  }
  // Instrument actual column allocations outside the timing loop.
  const next=Array.from({length:batch},(_,i)=>row(capacity+1500+i));
  for(const e of entries){
   e.ring.appendMany(next);const {value,bytes,arrays}=allocation(()=>e.ring.snapshot());
   e.snapshot=value;e.allocatedBytes=bytes;e.allocatedArrays=arrays;
   e.chart.update(cfg(value));
  }
  for(const e of entries.slice(1)){
   equalRows(entries[0].snapshot,e.snapshot);
   assert.deepEqual(entries[0].scene.marks,e.scene.marks);assert.deepEqual(entries[0].scene.navigation,e.scene.navigation);
  }
  const sampleCount=Math.min(capacity,100000),indices=Uint32Array.from({length:sampleCount},(_,i)=>(Math.imul(i,2654435761)>>>0)%capacity);
  function scan(data,random){let sum=0;for(let i=0;i<sampleCount;i++){const j=random?indices[i]:i;sum+=data.xAt(j)+(data.yAt(j)??0)+(data.sizeAt(j)??0);}return sum;}
  for(let trial=0;trial<9;trial++){
   for(const e of entries.map((_,i)=>entries[(i+trial)%entries.length])){
    let t=performance.now(),sum=scan(e.snapshot,false),u=performance.now(),random=scan(e.snapshot,true),v=performance.now();
    const scene=e.api.buildScene(cfg(e.snapshot)),w=performance.now();
    assert.equal(sum,scan(entries[0].snapshot,false));assert.equal(random,scan(entries[0].snapshot,true));assert.deepEqual(scene.marks,e.scene.marks);
    if(trial>=3){e.sequential.push(u-t);e.random.push(v-u);e.rebuild.push(w-v);}
   }
  }
  for(const e of entries){
   console.log('PLOTJS_SEGMENTED '+JSON.stringify({node:process.version,baseline:base,name:e.name,capacity,mode,batch,allocatedBytes:e.allocatedBytes,allocatedArrays:e.allocatedArrays,coldMs:e.coldMs,publicationMs:stats(e.publish),modelMs:stats(e.model),totalMs:stats(e.total),scalarReads:sampleCount*3,sequentialMs:stats(e.sequential),randomMs:stats(e.random),fullRebuildMs:stats(e.rebuild),exact:true}));
   e.chart.destroy();
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
