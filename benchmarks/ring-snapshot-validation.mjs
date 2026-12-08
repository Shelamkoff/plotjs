import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
const base='f23bb3764924737de60ef75119521a1105dae933',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-snapshot-'));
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
  assert.ok(Object.is(a.xAt(i),b.xAt(i)),'x '+i);
  assert.ok(Object.is(a.yAt(i),b.yAt(i)),'y '+i);
  assert.ok(Object.is(a.sizeAt(i),b.sizeAt(i)),'size '+i);
 }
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
  const row=i=>({x:i%1009===0?-0:(i%1009)/1009,y:mode==='fragmented'&&i%2===0||mode==='gaps'&&i%997===0?null:(i*17%1013)/1013,size:i%13===0?undefined:i%31});
  const raw={x:Float64Array.from({length:capacity},(_,i)=>row(i).x),y:Float64Array.from({length:capacity},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:capacity},(_,i)=>row(i).size??NaN)};
  function make(api,summary){
   const ring=new api.RingBuffer(capacity);ring.appendMany(new api.ColumnarData(raw));
   return {api,summary,ring,scene:undefined,snapshot:undefined,publish:[],model:[]};
  }
  const a=make(prior,priorSummary),b=make(current,columnarSummary);
  const batch=100;
  const cfg=data=>({width:800,height:400,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:false,series:[{id:'a',kind:'scatter',data}]});
  function cold(entry){
   const t=performance.now();entry.snapshot=entry.ring.snapshot();const elapsed=performance.now()-t;
   entry.chart=entry.api.createChartEngine(cfg(entry.snapshot),{render(scene){entry.scene=scene;},destroy(){entry.scene=undefined;}});
   return elapsed;
  }
  const coldA=cold(a),coldB=cold(b);
  equalRows(a.snapshot,b.snapshot);equalSummary(a,b);
  const ratios=[],totalsA=[],totalsB=[];
  for(let trial=0;trial<12;trial++){
   const rows=Array.from({length:batch},(_,i)=>row(capacity+trial*batch+i));
   const order=trial%2?[b,a]:[a,b];
   const sample=new Map();
   for(const entry of order){
    entry.ring.appendMany(rows);
    const t=performance.now();const snapshot=entry.ring.snapshot(),u=performance.now();
    entry.chart.update(cfg(snapshot));const v=performance.now();
    entry.snapshot=snapshot;assert.equal(entry.ring.snapshot(),snapshot);
    if(trial>=3){entry.publish.push(u-t);entry.model.push(v-u);sample.set(entry,{publish:u-t,total:v-t});}
   }
   equalSummary(a,b);
   if(trial>=3){ratios.push(sample.get(b).publish/sample.get(a).publish);totalsA.push(sample.get(a).total);totalsB.push(sample.get(b).total);}
  }
  equalRows(a.snapshot,b.snapshot);
  assert.deepEqual(a.scene.marks,b.scene.marks);
  assert.deepEqual(a.scene.navigation,b.scene.navigation);
  console.log('PLOTJS_RING_SNAPSHOT '+JSON.stringify({node:process.version,baseline:base,capacity,mode,batch,samples:a.publish.length,coldSingleMs:{before:coldA,after:coldB},publicationMs:{before:stats(a.publish),after:stats(b.publish)},headlessModelMs:{before:stats(a.model),after:stats(b.model)},publicationAndModelMs:{before:stats(totalsA),after:stats(totalsB)},pairedPublicationRatio:stats(ratios).p50,exact:true}));
  a.chart.destroy();b.chart.destroy();
 }
}finally{rmSync(temp,{recursive:true,force:true});}
