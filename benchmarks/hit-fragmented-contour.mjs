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
const base=process.argv[2]??'7b3439c6a3d27a9e4d0576a7afcb843785723086',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-fragmented-contour-'));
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
 for(const capacity of [84004,168004]){
  const row=i=>({x:50,y:i%12===2||i%12===4?null:50,size:i});
  const cfg=data=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'line',data,style:{radius:3}}]});
  function setup(api,build,index){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:'segmented'}),registry=api.createRegistry();
   ring.appendMany(Array.from({length:capacity},(_,i)=>row(i)));
   const source=ring.snapshot(),before=build(cfg(source),registry),cold=()=>index('line',source,before.hits,before.scene.plot);
   const old=cold();assert.ok(old.stream);
   ring.appendMany(Array.from({length:257},(_,i)=>row(capacity+i)));
   const data=ring.snapshot(),next=build(cfg(data),registry,before);
   return {cold,advance:()=>index('line',data,next.hits,next.scene.plot,old.stream)};
  }
  const a=setup(prior,priorScene.buildCachedScene,priorHit.indexStream),b=setup(current,buildCachedScene,indexStream);
  for(const phase of ['cold','advance']){
   const p=[],q=[],ratios=[];
   function verify(x,y){
    assert.ok(x.stream&&y.stream);assert.equal(x.stream.base,y.stream.base);
    assert.equal(x.stream.n,y.stream.n);assert.equal(x.stream.memberships,y.stream.memberships);
    assert.deepEqual(x.stream.bins,y.stream.bins);assert.deepEqual(x.stream.spill,y.stream.spill);
    assert.equal(y.stream.contourShapes.byteLength,Math.ceil(y.stream.targets.length/32)*4);
   }
   verify(a[phase](),b[phase]());
   for(let i=0;i<12;i++){
    let x,y;if(i%2){y=time(b[phase]);x=time(a[phase]);}else{x=time(a[phase]);y=time(b[phase]);}
    if(i===11)verify(x.value,y.value);
    if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
   }
   const g=b[phase]().stream;
   console.log('PLOTJS_FRAGMENTED_CONTOUR '+JSON.stringify({node:process.version,baseline:base,capacity,phase,shapeBytes:g.contourShapes.byteLength,targets:g.targets.length,samples:p.length,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,exact:true}));
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
