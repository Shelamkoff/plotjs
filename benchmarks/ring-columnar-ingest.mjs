import assert from 'node:assert/strict';
import {assertRepeatedIngestion} from '../scripts/ring-ingest-evidence.mjs';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
const base='36cfba4f9a8d1f7aa273298e7fdee6a23d7d79b4',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-ring-ingest-'));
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
const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)];
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist/index.js')).href);
 for(const [capacity,batch] of [[1000000,100],[1000000,10000],[1000000,1000000],[1024,1000000],[1024,100]]){
  const x=Float64Array.from({length:batch},(_,i)=>i===0?-0:i),
   y=Float64Array.from({length:batch},(_,i)=>i%17===0?NaN:i%101-50),
   size=Float64Array.from({length:batch},(_,i)=>i%13===0?NaN:i%31);
  for(const storage of batch===100?['columns','no-size','rows']:['columns','no-size']){
   const raw={x,y,...(storage==='no-size'?{}:{size})};
   const make=api=>storage==='rows'?Array.from({length:batch},(_,i)=>({x:x[i],y:Number.isNaN(y[i])?null:y[i],...(Number.isNaN(size[i])?{}:{size:size[i]})})):new api.ColumnarData(raw);
   const a=new prior.RingBuffer(capacity),b=new current.RingBuffer(capacity),inputA=make(prior),inputB=make(current);
   for(const ring of [a,b])ring.append({x:-1,y:-1,size:123});
   const repeat=Math.max(1,Math.min(2000,Math.floor(1000000/batch))),before=[],after=[],ratios=[];
   function run(ring,input){
    const t=performance.now();
    for(let i=0;i<repeat;i++)ring.appendMany(input);
    return (performance.now()-t)/repeat;
   }
   for(let i=0;i<9;i++){
    let p,q;
    if(i%2){q=run(b,inputB);p=run(a,inputA);}else{p=run(a,inputA);q=run(b,inputB);}
    if(i>=3){before.push(p);after.push(q);ratios.push(q/p);}
   }
   // Validate each implementation against the generated virtual FIFO,
   // not merely against the other implementation's final snapshot.
   // Keep all verification outside the timed ingestion loop.
   const expectedAt=i=>({x:i===0?-0:i,y:i%17===0?null:i%101-50,
    ...(storage==='no-size'||i%13===0?{}:{size:i%31})});
   const evidence={capacity,initial:{x:-1,y:-1,size:123},batchLength:batch,repetitions:9*repeat,expectedAt};
   assertRepeatedIngestion(a,evidence);
   assertRepeatedIngestion(b,evidence);
   console.log('PLOTJS_RING_INGEST '+JSON.stringify({node:process.version,baseline:base,capacity,batch,storage,repeat,samples:before.length,beforeMs:median(before),afterMs:median(after),pairedRatio:median(ratios),exact:true}));
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
