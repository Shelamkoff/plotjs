import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {sampleIndices,ColumnarData} from '../dist/index.js';

assert.equal(typeof global.gc,'function','Run with node --expose-gc');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='217f5a9f09acdd3b80289288a9d74664ed3cb1c3';
const temp=mkdtempSync(join(tmpdir(),'plotjs-sampling-output-reference-'));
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
 const n=1_000_000,results=[];
 for(const kind of ['identity','constant','minmax','gaps','fractional']){
  const x=Float64Array.from({length:n},(_,i)=>i);
  const y=Float64Array.from(x,i=>kind==='gaps'&&i%1000===0?NaN:kind==='identity'||kind==='minmax'?Math.sin(i/50):kind==='fractional'?i/8+.5:1);
  const beforeData=new prior.ColumnarData({x,y}),afterData=new ColumnarData({x,y});
  const options={algorithm:kind==='minmax'?'min-max':'lttb',maxPointsPerSegment:kind==='identity'?n:kind==='gaps'?1000:kind==='fractional'?1000:500_000};
  const before=()=>prior.sampleIndices(beforeData,options),after=()=>sampleIndices(afterData,options);
  let a=before(),b=after();assert.deepEqual(a,b);assert.equal(b.byteLength,b.buffer.byteLength);
  const length=b.length;a=b=null;
  function run(f){
   global.gc();const pre=process.memoryUsage(),start=performance.now(),result=f(),ms=performance.now()-start,post=process.memoryUsage();
   assert.equal(result.length,length);
   return {ms,heap:post.heapUsed-pre.heapUsed,buffers:post.arrayBuffers-pre.arrayBuffers};
  }
  const rows=[];
  for(let i=0;i<7;i++){
   let a,b;
   if(i%2===0){a=run(before);b=run(after);}else{b=run(after);a=run(before);}
   if(i>=2)rows.push({a,b});
  }
  results.push({kind,n,length,exactParity:true,previousMs:median(rows.map(r=>r.a.ms)),currentMs:median(rows.map(r=>r.b.ms)),pairedRatio:median(rows.map(r=>r.b.ms/r.a.ms)),
   previousHeapDelta:median(rows.map(r=>r.a.heap)),currentHeapDelta:median(rows.map(r=>r.b.heap)),
   previousBufferDelta:median(rows.map(r=>r.a.buffers)),currentBufferDelta:median(rows.map(r=>r.b.buffers))});
 }
 console.log('PLOTJS_SAMPLING_OUTPUT_BENCH '+JSON.stringify({node:process.version,base,warmup:2,samples:5,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
