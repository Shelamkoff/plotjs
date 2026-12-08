import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildRadialScene} from '../dist/index.js';
import {createExactRadialBoundaries} from '../dist/affine-fallback.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='4e22453497b4c0f06ab324297e27ce4aa6e93aea';
const temp=mkdtempSync(join(tmpdir(),'plotjs-radial-boundaries-reference-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
  const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
  assert.ok(files.length>=40,'Pinned alpha.108 source unavailable');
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
    if(i>=2)rows.push({before:a.ms,after:b.ms,ratio:b.ms/a.ms});
  }
  return {repeat,previousMs:median(rows.map(r=>r.before)),currentMs:median(rows.map(r=>r.after)),pairedRatio:median(rows.map(r=>r.ratio))};
}
function ordinaryKernel(data,origin){
  let max=0;for(const row of data)max=Math.max(max,row.value);
  function accumulator(){let sum=0,error=0;return value=>{const a=value-error,n=sum+a;error=(n-sum)-a;return sum=n;};}
  const sum=accumulator();let total=0;for(const row of data)total=sum(row.value/max);
  const prefix=accumulator();let checksum=0;
  for(const row of data)checksum+=origin+(prefix(row.value/max)/total)*tau;
  return checksum;
}
function exactKernel(data,origin){
  const next=createExactRadialBoundaries(data,origin,tau);
  let checksum=0;for(const row of data)checksum+=next(row.value);
  return checksum;
}
const tau=2*Math.PI,results=[];
try{
  compileBaseline();
  const prior=await import(pathToFileURL(join(temp,'dist','index.js')).href);
  for(const n of [512,8192,32768]){
    const ordinary={kind:'donut',width:1024,height:1024,startAngle:.37,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1+i%13}))};
    const skewed={...ordinary,data:ordinary.data.map((row,i)=>({...row,value:i%3===1?2**-52:row.value}))};
    const before=prior.buildRadialScene(ordinary),after=buildRadialScene(ordinary);
    assert.deepEqual(before,after,'ordinary scene geometry must remain identical');
    const oldSkew=prior.buildRadialScene(skewed),newSkew=buildRadialScene(skewed);
    assert.deepEqual(oldSkew.legend,newSkew.legend);
    const rows=ordinary.data.map(d=>({...d,visible:true})),repeat=n<=512?16:n<=8192?3:1;
    results.push({rows:n,ordinary:{...measure(()=>prior.buildRadialScene(ordinary),()=>buildRadialScene(ordinary),repeat),exactParity:true},
      skewed:{...measure(()=>prior.buildRadialScene(skewed),()=>buildRadialScene(skewed),repeat),previousMarks:oldSkew.marks.length,currentMarks:newSkew.marks.length},
      boundaryKernel:measure(()=>ordinaryKernel(rows,.37),()=>exactKernel(rows,.37),repeat)});
  }
  console.log('PLOTJS_RADIAL_BOUNDARIES_BENCH '+JSON.stringify({node:process.version,base,warmup:2,samples:4,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
