import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
const base='5e482d74f4dcdc3b89c9de11c87184683e1959bc',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-segment-sampling-'));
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
 for(const capacity of [100000,1000000])for(const mode of ['continuous','gaps'])for(const storage of ['contiguous','segmented']){
  const row=i=>({x:i,y:mode==='gaps'&&i%10009<3?null:Math.sin(i*.019)*100+Math.cos(i*.139)*11});
  const initial={x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>row(i).y??NaN)};
  function make(api){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:storage});
   ring.appendMany(new api.ColumnarData(initial));ring.snapshot();
   ring.appendMany(Array.from({length:1763},(_,i)=>row(capacity+i)));
   return ring.snapshot();
  }
  const a=make(prior),b=make(current);
  for(const algorithm of ['min-max','lttb'])for(const budget of [64,1024]){
   const options={algorithm,maxPointsPerSegment:budget},before=()=>prior.sampleIndices(a,options),after=()=>current.sampleIndices(b,options);
   const p=[],q=[],ratios=[];assert.deepEqual(before(),after());
   for(let i=0;i<12;i++){
    let x,y;if(i%2){y=time(after);x=time(before);}else{x=time(before);y=time(after);}
    if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
    assert.deepEqual(x.value,y.value);
   }
   console.log('PLOTJS_SEGMENT_SAMPLING '+JSON.stringify({node:process.version,baseline:base,storage,capacity,mode,algorithm,budget,samples:p.length,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,selected:after().length,exact:true}));
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}
