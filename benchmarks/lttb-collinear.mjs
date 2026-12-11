import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {sampleIndices,ColumnarData} from '../dist/index.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='30840ddb62b6a2e80509a4fb638e50716ee0e56e';
const temp=mkdtempSync(join(tmpdir(),'plotjs-lttb-collinear-reference-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
  const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
  assert.ok(files.length>=40,'Pinned alpha.112 source unavailable');
  for(const path of [...files,'tsconfig.json']){
    const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
  }
  writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
  execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
const median=values=>{const a=[...values].sort((a,b)=>a-b);return(a[a.length/2-1]+a[a.length/2])/2;};
function measure(before,after,repeat){
  const run=fn=>{
    let result;const start=performance.now();
    for(let i=0;i<repeat;i++)result=fn();
    return {ms:performance.now()-start,result};
  };
  const rows=[];
  for(let i=0;i<6;i++){
    let a,b;
    if(i%2===0){a=run(before);b=run(after);}else{b=run(after);a=run(before);}
    assert.deepEqual(a.result,b.result);
    if(i>=2)rows.push({before:a.ms,after:b.ms,ratio:b.ms/a.ms});
  }
  return {repeat,previousMs:median(rows.map(r=>r.before)),currentMs:median(rows.map(r=>r.after)),pairedRatio:median(rows.map(r=>r.ratio))};
}
const results=[];
try{
  compileBaseline();
  const prior=await import(pathToFileURL(join(temp,'dist','index.js')).href);
  for(const n of [100_000,1_000_000]){
    const x=Float64Array.from({length:n},(_,i)=>i);
    for(const kind of ['signal','collinear','fractional','near-collinear','constant','extreme']){
      const y=Float64Array.from(x,i=>kind==='signal'?Math.sin(i/50)+(i%7919===0?10:0):kind==='collinear'?2*i+1:kind==='fractional'?.125*i+.5:kind==='near-collinear'?.125*i+.5+(i===n-2?2**-30:0):kind==='constant'?1:i===0?-Number.MAX_VALUE:i===n-1?Number.MAX_VALUE:(i%11)*Number.MIN_VALUE);
      const beforeData=new prior.ColumnarData({x,y}),afterData=new ColumnarData({x,y}),options={algorithm:'lttb',maxPointsPerSegment:1000};
      const before=prior.sampleIndices(beforeData,options),after=sampleIndices(afterData,options);
      assert.equal(after[0],0);assert.equal(after.at(-1),n-1);assert.equal(after.length,1000);
      assert.deepEqual(after,before,'exact selection parity with alpha.112');
      if(kind==='collinear'||kind==='fractional'||kind==='constant'){
        for(let i=1;i<999;i++)assert.equal(after[i],1+Math.floor((i-1)*(n-2)/998));
      }
      results.push({rows:n,kind,exactParity:true,...measure(()=>prior.sampleIndices(beforeData,options),()=>sampleIndices(afterData,options),1)});
    }
  }
  console.log('PLOTJS_LTTB_COLLINEAR_BENCH '+JSON.stringify({node:process.version,base,warmup:2,samples:4,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
