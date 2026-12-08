import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';

assert.equal(typeof global.gc,'function','Run with node --expose-gc');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='ee66dcb65f4ea98eff921428bc970b1e436962bf';
const temp=mkdtempSync(join(tmpdir(),'plotjs-sampling-cached-reference-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
 const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
 assert.ok(files.length>=40,'Pinned source unavailable');
 for(const path of [...files,'tsconfig.json']){
  const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
 }
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist','index.js')).href);
 const {columnarSummary:priorSummary}=await import(pathToFileURL(join(temp,'dist','data.js')).href);
 const results=[],n=1_000_000;
 for(const kind of ['ring-runs','ring-sampled','sparse','all-missing','fragmented','cold']){
  const x=Float64Array.from({length:n},(_,i)=>i);
  const y=Float64Array.from(x,i=>kind==='fragmented'?(i%2===0?NaN:1):kind==='sparse'?(i%100000===0?i:NaN):kind==='all-missing'?NaN:kind==='ring-sampled'?(i%200<10?NaN:Math.sin(i)):(i%1000<5?NaN:1));
  function prepare(api,summarize){
   const columns=new api.ColumnarData({x,y});
   if(kind.startsWith('ring-')){
    const ring=new api.RingBuffer(n);
    ring.appendMany(columns);
    ring.appendMany([{x:n,y:null},{x:n+1,y:1}]);
    return ring.snapshot();
   }
   if(kind!=='cold')summarize(columns);
   return columns;
  }
  const beforeData=prepare(prior,priorSummary),afterData=prepare(current,columnarSummary);
  const options={algorithm:'lttb',maxPointsPerSegment:kind==='ring-sampled'?32:1000};
  const before=()=>prior.sampleIndices(beforeData,options),after=()=>current.sampleIndices(afterData,options);
  let a=before(),b=after();assert.deepEqual(a,b);assert.equal(b.buffer.byteLength,b.byteLength);const length=b.length;a=b=null;
  function run(f){
   global.gc();const pre=process.memoryUsage(),start=performance.now(),result=f(),ms=performance.now()-start,post=process.memoryUsage();
   assert.equal(result.length,length);return {ms,heap:post.heapUsed-pre.heapUsed,buffers:post.arrayBuffers-pre.arrayBuffers};
  }
  const samples=[];
  for(let t=0;t<9;t++){
   let a,b;if(t%2===0){a=run(before);b=run(after);}else{b=run(after);a=run(before);}
   if(t>=2)samples.push({a,b});
  }
  results.push({kind,n,length,exactParity:true,previousMs:median(samples.map(r=>r.a.ms)),currentMs:median(samples.map(r=>r.b.ms)),pairedRatio:median(samples.map(r=>r.b.ms/r.a.ms)),previousHeapDelta:median(samples.map(r=>r.a.heap)),currentHeapDelta:median(samples.map(r=>r.b.heap)),previousBufferDelta:median(samples.map(r=>r.a.buffers)),currentBufferDelta:median(samples.map(r=>r.b.buffers))});
 }
 console.log('PLOTJS_SAMPLING_CACHED_RUNS_BENCH '+JSON.stringify({node:process.version,base,warmup:2,samples:7,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
