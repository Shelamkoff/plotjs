import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
const base='9873511f1bbb781117395c28be182897d55b697a',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-segment-access-'));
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
 for(const capacity of [100000,1000000])for(const mode of ['continuous','fragmented']){
  const row=i=>({x:i,y:mode==='fragmented'&&i%2===0?null:i%101,size:i%31});
  const initial={x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:capacity},(_,i)=>row(i).size)};
  const tail=Array.from({length:1763},(_,i)=>row(capacity+i));
  const sampleCount=Math.min(capacity,100000),indices=Uint32Array.from({length:sampleCount},(_,i)=>(Math.imul(i,2654435761)>>>0)%capacity);
  // One independent scan closure per implementation/storage mode avoids
  // conflating polymorphic receivers in the scalar microbenchmark.
  function makeScan(data,random){return ()=>{let sum=0;for(let i=0;i<sampleCount;i++){const j=random?indices[i]:i;sum+=data.xAt(j)+(data.yAt(j)??0)+(data.sizeAt(j)??0);}return sum;};}
  function make(api,storage){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:storage});
   ring.appendMany(new api.ColumnarData(initial));ring.snapshot();ring.appendMany(tail);
   const data=ring.snapshot();
   return {api,data,seq:makeScan(data,false),random:makeScan(data,true)};
  }
  for(const storage of ['contiguous','segmented']){
   const a=make(prior,storage),b=make(current,storage);
   for(let i=0;i<capacity;i++){
    assert.ok(Object.is(a.data.xAt(i),b.data.xAt(i)));assert.ok(Object.is(a.data.yAt(i),b.data.yAt(i)));assert.ok(Object.is(a.data.sizeAt(i),b.data.sizeAt(i)));
   }
   function compare(label,before,after,verify,samples=9){
    const p=[],q=[],ratios=[];
    const expected=before();verify(expected,after());
    for(let i=0;i<samples+3;i++){
     let x,y;
     if(i%2){y=time(after);x=time(before);}else{x=time(before);y=time(after);}
     if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
     // Do not retain both large scene objects over subsequent iterations.
     if(i===samples+2)verify(x.value,y.value);
    }
    console.log('PLOTJS_SEGMENT_ACCESS '+JSON.stringify({node:process.version,baseline:base,storage,capacity,mode,label,samples,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,exact:true}));
   }
   compare('sequential',a.seq,b.seq,assert.equal,11);
   compare('random',a.random,b.random,assert.equal,11);
   for(const kind of mode==='continuous'?['scatter','bubble','bar','line','area']:['scatter','bubble','bar']){
    const cfg=data=>({width:800,height:400,xAxis:{domain:[0,capacity+2000]},yAxis:{domain:[0,100]},hitTesting:false,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{})}]});
    const verify=(x,y)=>{assert.deepEqual(x.marks,y.marks);assert.deepEqual(x.navigation,y.navigation);};
    compare(kind,()=>a.api.buildScene(cfg(a.data)),()=>b.api.buildScene(cfg(b.data)),verify,5);
   }
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
