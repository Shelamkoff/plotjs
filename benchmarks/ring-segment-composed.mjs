import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
const base='454dc2374d0c800bd065fee6cf2bca71a9b68e6b',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-segment-composed-'));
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
function time(fn){const t=performance.now(),value=fn();return {ms:performance.now()-t,value};}
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist/index.js')).href);
 for(const capacity of [100000,500000])for(const storage of ['contiguous','segmented']){
  const row=(i,member=0)=>({x:i,y:(i+member)%997===0?null:((i*17+member)%101)-50,size:i%13===0?undefined:i%31});
  function make(api,member){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:storage});
   const initial={x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>row(i,member).y??NaN),size:Float64Array.from({length:capacity},(_,i)=>row(i,member).size??NaN)};
   ring.appendMany(new api.ColumnarData(initial));ring.snapshot();
   ring.appendMany(Array.from({length:1763},(_,i)=>row(capacity+i,member)));
   return ring.snapshot();
  }
  const a=[make(prior,0),make(prior,1)],b=[make(current,0),make(current,1)];
  const indices=Uint32Array.from({length:100000},(_,i)=>(Math.imul(i,2654435761)>>>0)%capacity);
  function scan(data){let sum=0;for(const i of indices){const p=data.at(i);sum+=p.x+(p.y??0)+(p.size??0);}return sum;}
  function compare(label,before,after,verify,samples=7){
   const p=[],q=[],ratios=[];verify(before(),after());
   for(let i=0;i<samples+3;i++){
    let x,y;if(i%2){y=time(after);x=time(before);}else{x=time(before);y=time(after);}
    if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
    if(i===samples+2)verify(x.value,y.value);
   }
   console.log('PLOTJS_SEGMENT_COMPOSED '+JSON.stringify({node:process.version,baseline:base,storage,capacity,label,samples,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,exact:true}));
  }
  compare('random-row',()=>scan(a[0]),()=>scan(b[0]),assert.equal,11);
  const verify=(x,y)=>{assert.deepEqual(x.marks,y.marks);assert.deepEqual(x.navigation,y.navigation);};
  for(const step of ['before','after','middle']){
   const cfg=data=>({width:800,height:400,xAxis:{domain:[0,capacity+2000]},yAxis:{domain:[-100,100]},hitTesting:false,series:[{id:'a',kind:'step-line',step,data:data[0]}]});
   compare('step-'+step,()=>prior.buildScene(cfg(a)),()=>current.buildScene(cfg(b)),verify,5);
  }
  for(const barLayout of ['grouped','stacked']){
   const cfg=members=>({width:800,height:400,barLayout,xAxis:{domain:[0,capacity+2000]},yAxis:{domain:[-200,200]},hitTesting:false,series:members.map((data,i)=>({id:String(i),kind:'bar',data,style:{barWidth:2}}))});
   // Repeat with new snapshot identities for fresh composition metadata.
   compare(barLayout,()=>prior.buildScene(cfg(a)),()=>current.buildScene(cfg(b)),verify,5);
   const cold=api=>api.buildScene(cfg([make(api,0),make(api,1)]));
   compare(barLayout+'-cold-publication',()=>cold(prior),()=>cold(current),verify,3);
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
