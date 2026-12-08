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
const base='d79c985dd34f4a952eb9635787800eaeaf47b70f';
const temp=mkdtempSync(join(tmpdir(),'plotjs-radial-kernel-reference-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
  const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
  assert.ok(files.length>=40,'Pinned alpha.109 source unavailable');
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
function runKernel(factory,data,origin){
  const next=factory(data,origin,tau);
  let checksum=0;for(const row of data)if(row.visible)checksum+=next(row.value);
  return checksum;
}
function verifyKernel(oldFactory,newFactory,data,origin){
  const old=oldFactory(data,origin,tau),next=newFactory(data,origin,tau);
  for(const row of data)if(row.visible)assert.equal(next(row.value),old(row.value));
}
const tau=2*Math.PI,results=[];
try{
  compileBaseline();
  const prior=await import(pathToFileURL(join(temp,'dist','index.js')).href);
  const {createExactRadialBoundaries:oldKernel}=await import(pathToFileURL(join(temp,'dist','affine-fallback.js')).href);
  for(const n of [512,8192,32768]){
    const ordinary={kind:'donut',width:1024,height:1024,startAngle:.37,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1+i%13}))};
    const skewed={...ordinary,data:ordinary.data.map((row,i)=>({...row,value:i%3===1?2**-52:row.value}))};
    const wide={...ordinary,startAngle:Number.MIN_VALUE,data:ordinary.data.map((row,i)=>({...row,value:2**((i*71)%2098-1074)}))};
    const repeat=n<=512?16:n<=8192?3:1;
    const checkScene=spec=>{assert.deepEqual(buildRadialScene(spec),prior.buildRadialScene(spec));};
    const sceneRun=(build,spec)=>{const s=build(spec);return [s.marks.length,s.slices.at(-1)?.startAngle,s.slices.at(-1)?.sweep];};
    const kernel=(spec)=>{
      const data=spec.data.map(row=>({...row,visible:true}));
      verifyKernel(oldKernel,createExactRadialBoundaries,data,spec.startAngle);
      return {...measure(()=>runKernel(oldKernel,data,spec.startAngle),()=>runKernel(createExactRadialBoundaries,data,spec.startAngle),repeat),bitwiseParity:true};
    };
    for(const spec of [ordinary,skewed,wide])checkScene(spec);
    results.push({rows:n,ordinaryScene:{...measure(()=>sceneRun(prior.buildRadialScene,ordinary),()=>sceneRun(buildRadialScene,ordinary),repeat),exactParity:true},
      skewedScene:{...measure(()=>sceneRun(prior.buildRadialScene,skewed),()=>sceneRun(buildRadialScene,skewed),repeat),exactParity:true},
      wideScene:{...measure(()=>sceneRun(prior.buildRadialScene,wide),()=>sceneRun(buildRadialScene,wide),repeat),exactParity:true},
      ordinaryKernel:kernel(ordinary),skewedKernel:kernel(skewed),wideKernel:kernel(wide)});
  }
  console.log('PLOTJS_RADIAL_KERNEL_BENCH '+JSON.stringify({node:process.version,base,warmup:2,samples:4,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
