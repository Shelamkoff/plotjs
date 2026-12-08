import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {columnarSummary,visitRuns} from '../dist/data.js';
const base='513fae63012199b50df2ea20cae701a58b9b96a7',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-segment-runs-'));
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
 const priorData=await import(pathToFileURL(join(temp,'dist/data.js')).href);
 for(const capacity of [100000,1000000])for(const mode of ['short','mixed']){
  const row=i=>({x:i,y:mode==='mixed'&&i%1009<256?Math.sin(i*.019)*100:i%7<4?null:i%31});
  const initial={x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>row(i).y??NaN)};
  function make(api){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:'segmented'});
   ring.appendMany(new api.ColumnarData(initial));ring.snapshot();
   ring.appendMany(Array.from({length:1763},(_,i)=>row(capacity+i)));
   return ring.snapshot();
  }
  const a=make(prior),b=make(current);
  assert.equal(priorData.columnarSummary(a).runs,undefined);assert.equal(columnarSummary(b).runs,undefined);
  for(const ascending of [false,true]){
   const ranges=(visit,data)=>{const result=[];visit(data,ascending,(start,end,order)=>result.push([start,end,order]));return result;};
   assert.deepEqual(ranges(priorData.visitRuns,a),ranges(visitRuns,b));
  }
  function checksum(visit,data,ascending){
   let count=0,sum=0;
   visit(data,ascending,(start,end)=>{count++;sum+=start+end;});
   return [count,sum];
  }
  const variants=[
   ['runs',()=>checksum(priorData.visitRuns,a,false),()=>checksum(visitRuns,b,false)],
   ['ascending-runs',()=>checksum(priorData.visitRuns,a,true),()=>checksum(visitRuns,b,true)],
   ...['min-max','lttb'].map(algorithm=>{const o={algorithm,maxPointsPerSegment:8};return [algorithm,()=>prior.sampleIndices(a,o),()=>current.sampleIndices(b,o)];})
  ];
  for(const [operation,before,after] of variants){
   const p=[],q=[],ratios=[];assert.deepEqual(before(),after());
   for(let i=0;i<12;i++){
    let x,y;if(i%2){y=time(after);x=time(before);}else{x=time(before);y=time(after);}
    assert.deepEqual(x.value,y.value);
    if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
   }
   console.log('PLOTJS_SEGMENT_RUNS '+JSON.stringify({node:process.version,baseline:base,capacity,mode,operation,samples:p.length,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,exact:true}));
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
