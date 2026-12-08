import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {indexStream} from '../dist/hit.js';
const base='32e6dfc4f0cce506c4daa533bff84c50d9a590e4',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-hit-expiry-'));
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
function stats(values){const a=values.toSorted((x,y)=>x-y);return {p50:a[a.length>>1],p95:a[Math.ceil(a.length*.95)-1]};}
function time(fn){const start=performance.now(),value=fn();return {ms:performance.now()-start,value};}
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist/index.js')).href);
 const priorScene=await import(pathToFileURL(join(temp,'dist/scene.js')).href);
 const priorHit=await import(pathToFileURL(join(temp,'dist/hit.js')).href);
 for(const capacity of [10000,100000])for(const kind of ['scatter','bar','line'])for(const batch of [16,Math.floor(capacity/8)]){
  const row=i=>({x:(i*17%997)/10,y:i%19===0||kind==='line'&&i%11<3?null:(i*31%991)/10});
  const cfg=data=>({width:800,height:450,xAxis:{domain:[0,100],viewport:[15,85]},yAxis:{domain:[0,100],viewport:[15,85]},hitTesting:true,series:[{id:'a',kind,data,style:{radius:3,barWidth:12}}]});
  function setup(api,build,index){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:'segmented'}),registry=api.createRegistry();
   ring.appendMany(Array.from({length:capacity},(_,i)=>row(i)));
   const source=ring.snapshot(),before=build(cfg(source),registry),old=index(kind==='line'?'line':'scatter',source,before.hits,before.scene.plot);
   assert.ok(old.stream);
   ring.appendMany(Array.from({length:batch},(_,i)=>row(capacity+i)));
   const data=ring.snapshot(),next=build(cfg(data),registry,before);
   return ()=>index(kind==='line'?'line':'scatter',data,next.hits,next.scene.plot,old.stream);
  }
  const before=setup(prior,priorScene.buildCachedScene,priorHit.indexStream),after=setup(current,buildCachedScene,indexStream);
  const a=before(),b=after();
  assert.ok(a.stream&&b.stream&&a.stream.base>0&&b.stream.base>0);
  assert.equal(a.stream.n,b.stream.n);assert.equal(a.stream.base,b.stream.base);assert.equal(a.stream.memberships,b.stream.memberships);
  assert.deepEqual(a.stream.bins,b.stream.bins);assert.deepEqual(a.stream.spill,b.stream.spill);
  const p=[],q=[],ratios=[];
  for(let i=0;i<12;i++){
   let x,y;if(i%2){y=time(after);x=time(before);}else{x=time(before);y=time(after);}
   assert.equal(x.value.stream.memberships,y.value.stream.memberships);
   if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
  }
  console.log('PLOTJS_STREAM_EXPIRY '+JSON.stringify({node:process.version,baseline:base,capacity,kind,batch,cells:b.stream.n**2,expired:b.stream.base,samples:p.length,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,exact:true}));
 }
}finally{rmSync(temp,{recursive:true,force:true});}
